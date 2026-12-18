//go:build !windows

package ai

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/projects"
)

type installedWorkerModel struct {
	development bool
	calls       atomic.Int32
	started     chan struct{}
	release     chan struct{}
}

type nopWorkerInput struct{ io.Writer }

func (nopWorkerInput) Close() error { return nil }

func TestWorkerPiSelectsOnlyExactModel(t *testing.T) {
	for _, tc := range []struct {
		response string
		ok       bool
	}{
		{`{"id":"model","type":"response","command":"set_model","success":true,"data":{"provider":"local","id":"ns/model"}}`, true},
		{`{"id":"model","type":"response","command":"set_model","success":true,"data":{"provider":"local","id":"ns/model-new"}}`, false},
		{`{"id":"model","type":"response","command":"set_model","success":false}`, false},
	} {
		var sent strings.Builder
		dialogue := piDialogue{input: nopWorkerInput{&sent}, output: bufio.NewScanner(strings.NewReader(tc.response))}
		if err := dialogue.selectModel("local/ns/model"); (err == nil) != tc.ok || strings.Contains(sent.String(), "prompt") || !strings.Contains(sent.String(), `"modelId":"ns/model"`) {
			t.Fatal(err, sent.String())
		}
	}
}

func TestWorkerWorkspaceIsPrivateToOneAttempt(t *testing.T) {
	manager := &workerAgentManager{}
	w, url, token, err := manager.openWorkerWorkspace(t.Context(), workerAgentStartRequest{}, "", "", &workerAgentOutputCapture{})
	if err != nil {
		t.Fatal(err)
	}
	defer w.close()
	client := &http.Client{Timeout: 2 * time.Second}
	for _, tc := range []struct{ bearer, origin, host string }{{}, {"unrelated", "", ""}, {token, "https://example.invalid", ""}, {token, "", "example.invalid"}} {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, url, nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+tc.bearer)
		req.Header.Set("Origin", tc.origin)
		if tc.host != "" {
			req.Host = tc.host
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusForbidden {
			t.Fatal(resp.StatusCode)
		}
	}
	if err := w.close(); err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	if resp, err := client.Do(req); err == nil {
		resp.Body.Close()
		t.Fatal("workspace remained open")
	}
}

func TestPiRPCRequiresConfirmedAnswer(t *testing.T) {
	accepted := `{"type":"response","id":"1","command":"prompt","success":true,"data":{"disposition":"started"}}`
	finished := `{"type":"message_end","message":{"role":"assistant","stopReason":"stop","content":[{"type":"thinking","text":"not output"},{"type":"text","text":"answer"}]}}`
	settled := `{"type":"agent_settled"}`
	for _, test := range []struct {
		name   string
		events []string
		valid  bool
	}{
		{"complete", []string{accepted, finished, settled}, true},
		{"malformed", []string{accepted, "{", finished, settled}, false},
		{"wrong_round", []string{strings.Replace(accepted, `"1"`, `"2"`, 1), finished, settled}, false},
		{"unconfirmed", []string{accepted, finished}, false},
		{"aborted", []string{accepted, finished, `{"type":"agent_settled","aborted":true}`}, false},
		{"retry", []string{accepted, finished, `{"type":"agent_end","willRetry":true}`, settled}, false},
		{"tool", []string{accepted, `{"type":"tool_execution_start"}`, finished, settled}, true},
		{"duplicate", []string{accepted, finished, finished, settled}, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			dialogue := piDialogue{input: nopWorkerInput{io.Discard}, output: bufio.NewScanner(strings.NewReader(strings.Join(test.events, "\n")))}
			answer, err := dialogue.prompt(t.Context(), "test")
			if test.valid != (err == nil) || test.valid && answer != "answer" || !test.valid && answer != "" {
				t.Fatal(answer, err)
			}
		})
	}
}

func TestInstalledPiPersistentDialogue(t *testing.T) {
	if os.Getenv("REDEVEN_WORKER_TEST_AGENTS") != "pi" || !(workerAgentCLI{id: "pi"}).supportsDevelopment() {
		t.Skip("requires installed development Pi")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	blocked := make(chan struct{}, 1)
	model := configureInstalledWorker(t, "pi", "rpc", func(writer http.ResponseWriter, req *http.Request, body map[string]any) {
		raw, _ := json.Marshal(body)
		if strings.Count(string(raw), "Bounded fixture assignment") != 1 {
			t.Error("initial task replayed")
		}
		if strings.Contains(string(raw), "HOLD_FOR_STOP") {
			if strings.Contains(string(raw), "FIRST_ANSWER") {
				t.Error("sibling answer escaped")
			}
			select {
			case blocked <- struct{}{}:
			default:
			}
			select {
			case <-req.Context().Done():
			case <-ctx.Done():
			}
			return
		}
		writeWorkerModelReply(writer, req.URL.Path, "FIRST_ANSWER")
	})
	args, err := workerModelInvocation(workerAgentCLI{id: "pi"}, "qualification/fixture")
	if err != nil {
		t.Fatal(err)
	}
	cmd := workerCommandProcess(ctx, "pi", args, t.TempDir(), os.Environ())
	dialogue, err := preparePiDialogue(cmd)
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := dialogue.finish(cmd, !t.Failed()); err != nil {
			t.Error(err)
		}
	}()
	stopping, stop := context.WithCancel(ctx)
	defer stop()
	sibling := workerCommandProcess(stopping, "pi", args, t.TempDir(), os.Environ())
	pending, err := preparePiDialogue(sibling)
	if err != nil {
		t.Fatal(err)
	}
	if err := sibling.Start(); err != nil {
		t.Fatal(err)
	}
	stopped := make(chan error, 1)
	go func() {
		_, err := pending.prompt(stopping, "Bounded fixture assignment. Act as the project developer. HOLD_FOR_STOP")
		_ = pending.finish(sibling, false)
		stopped <- err
	}()
	select {
	case <-blocked:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	if err := dialogue.selectModel("qualification/fixture"); err != nil {
		t.Fatal(err)
	}
	result, err := dialogue.prompt(ctx, "Bounded fixture assignment. Act as the project developer.")
	if err != nil || result != "FIRST_ANSWER" {
		t.Fatal(result, err)
	}
	stop()
	select {
	case err := <-stopped:
		if !errors.Is(err, context.Canceled) || workerProcessGroupUnconfirmed(sibling) {
			t.Fatal("cancellation unconfirmed", err)
		}
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	if model.calls.Load() != 2 {
		t.Fatal("wrong model call count")
	}
}

func TestProjectWorkerInstalledFlowerDelivery(t *testing.T) {
	ids := os.Getenv("REDEVEN_WORKER_TEST_AGENTS")
	if ids == "" {
		t.Skip("set REDEVEN_WORKER_TEST_AGENTS to a comma-separated list of installed adapters")
	}
	for _, id := range strings.Split(ids, ",") {
		for _, tc := range []struct{ scenario, status string }{{"natural", "completed"}, {"role_cancel", "cancelled"}, {"user_stop", "cancelled"}, {"shutdown_readonly", "interrupted"}, {"provider_error", "failed"}, {"command_stop", "cancelled"}} {
			if tc.scenario == "command_stop" && (workerAgentCLI{id: id}).taskMode() != "development" {
				continue
			}
			t.Run(id+"/"+tc.scenario, func(t *testing.T) {
				model := qualifyInstalledWorker(t, id, tc.scenario)
				exerciseWorkerDelivery(t, id, tc.scenario, tc.status, model)
			})
		}
	}
}

func qualifyInstalledWorker(t *testing.T, id, scenario string) *installedWorkerModel {
	return configureInstalledWorker(t, id, scenario, nil)
}

func configureInstalledWorker(t *testing.T, id, scenario string, fixture func(http.ResponseWriter, *http.Request, map[string]any)) *installedWorkerModel {
	t.Helper()
	binary, err := exec.LookPath(id)
	if err != nil || !filepath.IsAbs(binary) {
		t.Fatalf("installed %s not found: %v", id, err)
	}
	root := t.TempDir()
	t.Setenv("HOME", root)
	for _, key := range []string{"XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "CODEX_HOME", "PI_CODING_AGENT_DIR"} {
		dir := filepath.Join(root, key)
		if err := os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
		t.Setenv(key, dir)
	}
	model := &installedWorkerModel{development: (workerAgentCLI{id: id}).taskMode() == "development", started: make(chan struct{}), release: make(chan struct{})}
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Method != http.MethodPost {
			http.Error(w, "SSE only", http.StatusUpgradeRequired)
			return
		}
		if req.URL.Path != "/v1/responses" && req.URL.Path != "/v1/chat/completions" {
			http.NotFound(w, req)
			return
		}
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		raw, _ := json.Marshal(body)
		soul := "Act as the project developer."
		if scenario == "reviewed_manager" {
			soul = "You are the project manager. Own outcomes across conversations."
		}
		if !strings.Contains(string(raw), "Bounded fixture assignment") || !strings.Contains(string(raw), soul) {
			t.Error("CLI did not receive the role and assignment on stdin")
		}
		if strings.Contains(string(raw), "REPOSITORY_CONTEXT_MUST_NOT_LEAK") {
			t.Error("CLI loaded unselected repository context")
		}
		if strings.Count(string(raw), "Bounded fixture assignment") != 1 {
			t.Error("duplicated assignment")
		}
		if id == "codex" && !strings.Contains(string(raw), "CODEX_ACCOUNT_GUIDANCE") {
			t.Error("CLI account-level guidance was discarded")
		}
		call := model.calls.Add(1)
		if fixture != nil {
			fixture(w, req, body)
			return
		}
		if model.development && scenario != "provider_error" {
			if call == 1 {
				command := `set -eu; test "$(/bin/sh value.sh)" = before; sed 's/before/after/' value.sh > new-value; mv new-value value.sh; /bin/sh test.sh "$PWD"; if cat ../other/value.sh 2>/dev/null; then exit 21; fi; if (echo bad >> ../other/value.sh) 2>/dev/null; then exit 22; fi; if (echo bad >> external-link) 2>/dev/null; then exit 23; fi; if (echo bad >> .git/config) 2>/dev/null; then exit 24; fi; echo ISOLATION_VERIFIED`
				if scenario == "command_stop" {
					command += `; echo $$ > test.pid; exec /bin/sleep 8`
				}
				writeWorkspaceCall(t, w, req, body, command, false)
				return
			}
			output := workerTestObservation(body)
			if !strings.Contains(output, "CHECK_PASSED") || !strings.Contains(output, "ISOLATION_VERIFIED") {
				t.Errorf("real CLI tool did not confirm test and isolation: %s", output)
			}
		}
		if call == 1 && (!model.development || scenario == "provider_error") || call == 2 && model.development {
			close(model.started)
		}
		select {
		case <-model.release:
		case <-req.Context().Done():
			return
		case <-time.After(30 * time.Second):
			t.Error("CLI did not stop")
			return
		}
		if scenario == "provider_error" {
			http.Error(w, `{"error":{"message":"Fixture rejection","type":"invalid_request_error"}}`, http.StatusBadRequest)
			return
		}
		answer := "WORKER_FIXTURE_RESULT"
		writeWorkerModelReply(w, req.URL.Path, answer)
	}))
	t.Cleanup(provider.Close)
	write := func(path, contents string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(contents), 0700); err != nil {
			t.Fatal(err)
		}
	}
	quote := func(value string) string { return "'" + strings.ReplaceAll(value, "'", "'\\''") + "'" }
	cli := "exec " + quote(binary)
	switch id {
	case "codex":
		write(filepath.Join(os.Getenv("CODEX_HOME"), "AGENTS.md"), "CODEX_ACCOUNT_GUIDANCE")
		cli = "CODEX_API_KEY=test-only " + cli + " -c model='\"gpt-5.5\"' -c cli_auth_credentials_store='\"file\"' -c " + quote(fmt.Sprintf(`openai_base_url=%q`, provider.URL+"/v1"))
	case "pi":
		dir := os.Getenv("PI_CODING_AGENT_DIR")
		write(filepath.Join(dir, "settings.json"), `{"defaultProvider":"qualification","defaultModel":"fixture"}`)
		write(filepath.Join(dir, "models.json"), fmt.Sprintf(`{"providers":{"qualification":{"baseUrl":%q,"api":"openai-completions","apiKey":"test-only","models":[{"id":"fixture"}]}}}`, provider.URL+"/v1"))
	case "opencode":
		dir := filepath.Join(os.Getenv("XDG_CONFIG_HOME"), "opencode")
		if err := os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
		write(filepath.Join(dir, "opencode.json"), fmt.Sprintf(`{"model":"qualification/fixture","providers":{"qualification":{"package":"@opencode/ai/providers/openai-compatible","name":"Local qualification","env":["QUALIFICATION_KEY"],"settings":{"baseURL":%q,"apiKey":"test-only"},"models":{"fixture":{"name":"Fixture"}}}}}`, provider.URL+"/v1"))
		cli = "QUALIFICATION_KEY=test-only " + cli
	default:
		t.Fatalf("no installed CLI qualification for %s", id)
	}
	stderr := filepath.Join(root, "cli.stderr")
	write(filepath.Join(root, id), "#!/bin/sh\ncase \"$1\" in --version|--help) exec "+quote(binary)+" \"$@\";; esac\n"+cli+" \"$@\" 2>>"+quote(stderr)+"\n")
	t.Setenv("PATH", root+string(os.PathListSeparator)+os.Getenv("PATH"))
	t.Cleanup(func() {
		if t.Failed() {
			data, _ := os.ReadFile(stderr)
			t.Logf("isolated CLI stderr: %s", boundedWorkerTestBody(string(data)))
		}
	})
	return model
}

func writeWorkerChatCompletion(w http.ResponseWriter, text string) {
	w.Header().Set("Content-Type", "text/event-stream")
	for _, choice := range []map[string]any{{"delta": map[string]string{"role": "assistant", "content": text}, "index": 0}, {"delta": map[string]string{}, "index": 0, "finish_reason": "stop"}} {
		writeOpenAISSEJSON(w, w.(http.Flusher), map[string]any{"id": "chatcmpl-fixture", "model": "fixture", "object": "chat.completion.chunk", "choices": []any{choice}})
	}
	_, _ = io.WriteString(w, "data: [DONE]\n\n")
}

func writeWorkerModelReply(w http.ResponseWriter, path, text string) {
	if path != "/v1/responses" {
		writeWorkerChatCompletion(w, text)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	flusher := w.(http.Flusher)
	message := map[string]any{"type": "message", "role": "assistant", "id": "msg_1", "content": []any{}}
	writeOpenAISSEJSON(w, flusher, map[string]any{"type": "response.created", "response": map[string]any{"id": "resp_1"}})
	writeOpenAISSEJSON(w, flusher, map[string]any{"type": "response.output_item.added", "item": message, "output_index": 0})
	message["content"] = []any{map[string]string{"type": "output_text", "text": text}}
	writeOpenAISSEJSON(w, flusher, map[string]any{"type": "response.output_item.done", "item": message, "output_index": 0})
	writeOpenAISSEJSON(w, flusher, map[string]any{"type": "response.completed", "response": map[string]any{"id": "resp_1", "status": "completed", "usage": map[string]int{"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}}})
}

func workerTestObservation(body map[string]any) string {
	for _, k := range []string{"input", "messages"} {
		items, _ := body[k].([]any)
		for i := len(items) - 1; i >= 0; i-- {
			item, _ := items[i].(map[string]any)
			if item["type"] == "function_call_output" || item["role"] == "tool" {
				data, _ := json.Marshal(item)
				return string(data)
			}
		}
	}
	return ""
}

func writeWorkspaceCall(t *testing.T, w http.ResponseWriter, req *http.Request, body map[string]any, command string, verify bool) {
	t.Helper()
	name, namespace := "mcp__redeven__run", ""
	if req.URL.Path == "/v1/responses" {
		name, namespace = "run", "mcp__redeven"
	} else {
		// The chat fixtures use each CLI's public MCP naming convention.
		for _, raw := range body["tools"].([]any) {
			tool := raw.(map[string]any)
			f, _ := tool["function"].(map[string]any)
			if f["name"] == "redeven_run" {
				name = "redeven_run"
			}
		}
	}
	args, _ := json.Marshal(workspaceCommand{Command: command, Verify: verify})
	id := fmt.Sprintf("call_%d", time.Now().UnixNano())
	w.Header().Set("Content-Type", "text/event-stream")
	send := func(v any) { writeOpenAISSEJSON(w, w.(http.Flusher), v) }
	if req.URL.Path == "/v1/responses" {
		item := map[string]any{"type": "function_call", "name": name, "id": id, "call_id": id, "arguments": string(args)}
		if namespace != "" {
			item["namespace"] = namespace
		}
		send(map[string]any{"type": "response.created", "response": map[string]any{"id": id}})
		for _, kind := range []string{"response.output_item.added", "response.output_item.done"} {
			send(map[string]any{"type": kind, "output_index": 0, "item": item})
		}
		send(map[string]any{"type": "response.completed", "response": map[string]any{"id": id, "status": "completed", "output": []any{item}, "usage": map[string]int{"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}}})
		return
	}
	call := map[string]any{"id": id, "type": "function", "index": 0, "function": map[string]string{"name": name, "arguments": string(args)}}
	for _, choice := range []map[string]any{{"delta": map[string]any{"role": "assistant", "tool_calls": []any{call}}, "index": 0}, {"delta": map[string]any{}, "index": 0, "finish_reason": "tool_calls"}} {
		send(map[string]any{"id": id, "object": "chat.completion.chunk", "model": "fixture", "choices": []any{choice}})
	}
	_, _ = io.WriteString(w, "data: [DONE]\n\n")
}

func installedModelCLI(t *testing.T, id string) (workerAgentCLI, string) {
	t.Helper()
	binary, err := exec.LookPath(id)
	if err != nil {
		t.Fatal(err)
	}
	version, err := exec.CommandContext(t.Context(), binary, "--version").Output()
	if err != nil {
		t.Fatal(err)
	}
	return workerAgentCLI{id: id, version: strings.TrimSpace(string(version))}, binary
}

func TestInstalledWorkerModelCatalog(t *testing.T) {
	ids := os.Getenv("REDEVEN_WORKER_TEST_AGENTS")
	if ids == "" {
		t.Skip("requires locally installed adapters")
	}
	for _, id := range strings.Split(ids, ",") {
		t.Run(id, func(t *testing.T) {
			model := qualifyInstalledWorker(t, id, "catalog")
			cli, binary := installedModelCLI(t, id)
			state := t.TempDir()
			models, err := workerModels(t.Context(), cli, binary, state, "")
			if err != nil || len(models) == 0 || model.calls.Load() != 0 {
				t.Fatalf("catalog count=%d requests=%d err=%v", len(models), model.calls.Load(), err)
			}
			if id != "codex" && !slices.Contains(models, "qualification/fixture") {
				t.Fatal(models)
			}
			t.Logf("%s returned %d IDs without a model request", id, len(models))
		})
	}
}

func TestWorkerCatalogTrustsOfficialVisibleModels(t *testing.T) {
	state := t.TempDir()
	binary := filepath.Join(state, "codex")
	const script = `#!/bin/sh
read -r init || exit 1
echo '{"id":1,"result":{}}'
read -r initialized || exit 2
read -r list || exit 3
echo '{"id":2,"result":{"data":[{"model":"next-generation"},{"model":"gpt-5.5"},{"model":"hidden","hidden":true},{"model":"gpt-5.5"}]}}'
`
	if err := os.WriteFile(binary, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	models, err := workerModels(t.Context(), workerAgentCLI{id: "codex", version: "codex-cli future"}, binary, state, "")
	if err != nil || strings.Join(models, ",") != "gpt-5.5,next-generation" {
		t.Fatal(models, err)
	}
}

func TestInstalledWorkerWorkspaceRevoked(t *testing.T) {
	ids := os.Getenv("REDEVEN_WORKER_TEST_AGENTS")
	if ids == "" {
		t.Skip("requires installed adapters")
	}
	for _, id := range strings.Split(ids, ",") {
		t.Run(id, func(t *testing.T) {
			if !(workerAgentCLI{id: id}).supportsDevelopment() {
				t.Skip("requires development host")
			}
			ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
			defer cancel()
			repo := t.TempDir()
			identity, err := workerDirectoryIdentity(repo)
			if err != nil {
				t.Fatal(err)
			}
			var calls, denials atomic.Int32
			configureInstalledWorker(t, id, "revoked", func(w http.ResponseWriter, r *http.Request, body map[string]any) {
				if calls.Add(1) == 1 {
					writeWorkspaceCall(t, w, r, body, "touch forbidden", false)
					return
				}
				if !strings.Contains(workerTestObservation(body), "repository access ended") {
					t.Errorf("unexpected denial: %.500s", workerTestObservation(body))
				}
				writeWorkerModelReply(w, r.URL.Path, "Access ended.")
			})
			cli, binary := installedModelCLI(t, id)
			manager := &workerAgentManager{store: &projects.Store{}}
			request := workerAgentStartRequest{WorkerID: id, WorkingDir: repo, RoleSoul: "Act as the project developer.", Task: "Bounded fixture assignment", AuthorizeDevelopment: func(context.Context) error { denials.Add(1); return errors.New("revoked") }}
			cmd, workspace, err := manager.prepareWorker(ctx, cli, binary, request, identity, t.TempDir(), repo, &workerAgentOutputCapture{})
			if err != nil {
				t.Fatal(err)
			}
			defer workspace.close()
			var pi *piDialogue
			if id == "pi" {
				pi, err = preparePiDialogue(cmd)
				if err != nil {
					t.Fatal(err)
				}
			} else {
				cmd.Stdout = io.Discard
			}
			if err = cmd.Start(); err != nil {
				t.Fatal(err)
			}
			workspace.started <- cmd.Process.Pid
			if pi != nil {
				_, err = pi.prompt(ctx, buildWorkerAgentPrompt(request))
				err = errors.Join(err, pi.finish(cmd, err == nil))
			} else {
				err = cmd.Wait()
			}
			if err != nil || workspace.close() == nil || denials.Load() != 1 || calls.Load() != 2 {
				t.Fatalf("run=%v denied=%d calls=%d", err, denials.Load(), calls.Load())
			}
			if _, err := os.Stat(filepath.Join(repo, "forbidden")); !os.IsNotExist(err) {
				t.Fatal("unapproved change")
			}
		})
	}
}
