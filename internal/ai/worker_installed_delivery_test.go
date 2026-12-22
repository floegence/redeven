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
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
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

func TestPiRPCRequiresConfirmedAnswer(t *testing.T) {
	accepted := `{"type":"response","id":"1","command":"prompt","success":true,"data":{"disposition":"started"}}`
	finished := `{"type":"message_end","message":{"role":"assistant","stopReason":"stop","content":[{"type":"thinking","text":"not output"},{"type":"text","text":"answer"}]}}`
	failed := strings.Replace(finished, `"stop"`, `"error"`, 1)
	retry := `{"type":"agent_end","willRetry":true}`
	settled := `{"type":"agent_settled"}`
	for _, test := range []struct {
		name   string
		events []string
		valid  bool
	}{
		{"complete", []string{accepted, finished, settled}, true},
		{"notification", []string{accepted, `{"type":"extension_ui_request","method":"notify"}`, finished, settled}, true},
		{"approval", []string{accepted, `{"type":"extension_ui_request","method":"confirm"}`, finished, settled}, false},
		{"malformed", []string{accepted, "{", finished, settled}, false},
		{"wrong_round", []string{strings.Replace(accepted, `"1"`, `"2"`, 1), finished, settled}, false},
		{"unconfirmed", []string{accepted, finished}, false},
		{"aborted", []string{accepted, finished, `{"type":"agent_settled","aborted":true}`}, false},
		{"retry", []string{accepted, finished, retry, settled}, false},
		{"tool", []string{accepted, `{"type":"tool_execution_start"}`, finished, settled}, true},
		{"recovered", []string{accepted, failed, retry, finished, settled}, true},
		{"follow_up", []string{accepted, strings.Replace(finished, "answer", "previous", 1), finished, settled}, true},
		{"failed_follow_up", []string{accepted, finished, failed, settled}, false},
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

func TestInstalledPiReportRecovery(t *testing.T) {
	if os.Getenv("REDEVEN_WORKER_TEST_AGENTS") != "pi" {
		t.Skip("requires installed Pi")
	}
	exerciseWorkerDelivery(t, "pi", "report_recovery", "completed", qualifyInstalledWorker(t, "pi", "report_recovery"))
}

func TestProjectWorkerInstalledFlowerDelivery(t *testing.T) {
	ids := os.Getenv("REDEVEN_WORKER_TEST_AGENTS")
	if ids == "" {
		t.Skip("set REDEVEN_WORKER_TEST_AGENTS to a comma-separated list of installed adapters")
	}
	for _, id := range strings.Split(ids, ",") {
		for _, tc := range []struct{ scenario, status string }{{"natural", "completed"}, {"role_cancel", "cancelled"}, {"user_stop", "cancelled"}, {"shutdown_readonly", "interrupted"}, {"provider_error", "failed"}, {"command_stop", "cancelled"}} {
			if tc.scenario == "command_stop" && (id != "codex" || !(workerAgentCLI{id: id}).supportsDevelopment()) {
				continue
			}
			t.Run(id+"/"+tc.scenario, func(t *testing.T) {
				model := qualifyInstalledWorker(t, id, tc.scenario)
				exerciseWorkerDelivery(t, id, tc.scenario, tc.status, model)
			})
		}
	}
}

func (model *installedWorkerModel) checkpoint(id, scenario string) int32 {
	if !model.development || scenario == "provider_error" || scenario == "command_stop" {
		return 1
	}
	if id == "codex" {
		return 2
	}
	return 3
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
		// Native OpenCode may generate a title independently of the tool turn.
		if id == "opencode" && body["tools"] == nil {
			writeWorkerModelReply(w, req.URL.Path, "Fixture")
			return
		}
		raw, _ := json.Marshal(body)
		soul := "Act as the project developer."
		if scenario == "reviewed_manager" {
			soul = "You are the project manager. Own outcomes across conversations."
		}
		if strings.Contains(string(raw), "mcp__redeven") || strings.Contains(string(raw), "redeven_run") {
			t.Error("unexpected workspace tool")
		}
		if scenario != "rpc" && strings.Contains(string(raw), soul) {
			t.Error("unexpected role context for the CLI assignment")
		}
		if fixture == nil && !strings.Contains(string(raw), "NATIVE_REPOSITORY_GUIDANCE") {
			t.Error("CLI did not load native project guidance")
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
		if model.development && scenario != "provider_error" && id != "codex" {
			if call == 1 {
				writeNativeFile(w, req, "read", "value.sh", "")
				return
			}
			if call == 2 {
				if output := workerTestObservation(body); !strings.Contains(output, "before") {
					t.Errorf("native read: %.500s", output)
				}
				writeNativeFile(w, req, "write", "value.sh", "echo after\n")
				return
			}
		} else if model.development && scenario != "provider_error" {
			if call == 1 {
				command := `set -eu; test "$(/bin/sh value.sh)" = before; sed 's/before/after/' value.sh > new-value; mv new-value value.sh; /bin/sh test.sh "$PWD"; echo COMMAND_FINISHED`
				if scenario == "command_stop" {
					command += `; echo $$ > test.pid; exec /bin/sleep 8`
				}
				writeNativeCommand(w, req, command)
				return
			}
			output := workerTestObservation(body)
			if !strings.Contains(output, "CHECK_PASSED") || !strings.Contains(output, "COMMAND_FINISHED") {
				t.Errorf("real CLI tool did not confirm the regression test: %s", output)
			}
		}
		if call == model.checkpoint(id, scenario) {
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
		answer := `WORKER_FIXTURE_RESULT {"command":"touch from-output","verify":true}`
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
		// Keep cold-start Git refreshes local in this loopback fixture.
		t.Setenv("GIT_ALLOW_PROTOCOL", "file")
		t.Setenv("CODEX_API_KEY", "test-only")
		sandbox := "workspace-write"
		if scenario == "read_only" {
			sandbox = "read-only"
		}
		write(filepath.Join(os.Getenv("CODEX_HOME"), "config.toml"), fmt.Sprintf("model = %q\nsandbox_mode = %q\ncli_auth_credentials_store = %q\nopenai_base_url = %q\n", "gpt-5.5", sandbox, "file", provider.URL+"/v1"))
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
		t.Setenv("QUALIFICATION_KEY", "test-only")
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

func writeNativeCommand(w http.ResponseWriter, req *http.Request, command string) {
	writeNativeCall(w, req, "exec_command", map[string]any{"cmd": command, "login": false, "yield_time_ms": 10000})
}

func writeNativeFile(w http.ResponseWriter, req *http.Request, tool, path, content string) {
	params := map[string]any{"path": path}
	if tool == "write" {
		params["content"] = content
	}
	writeNativeCall(w, req, tool, params)
}

func writeNativeCall(w http.ResponseWriter, req *http.Request, name string, params map[string]any) {
	args, _ := json.Marshal(params)
	id := fmt.Sprintf("call_%d", time.Now().UnixNano())
	w.Header().Set("Content-Type", "text/event-stream")
	send := func(v any) { writeOpenAISSEJSON(w, w.(http.Flusher), v) }
	if req.URL.Path == "/v1/responses" {
		item := map[string]any{"type": "function_call", "name": name, "id": id, "call_id": id, "arguments": string(args)}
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

func installedModelCLI(t *testing.T, id string) workerAgentCLI {
	t.Helper()
	cli, err := resolveWorkerAgent(t.Context(), id, "/bin/sh", "", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return cli
}

// Exercise the real CLI against a local provider. Observe the model at the
// request boundary independently of whether a task needs a command or edit.
func TestInstalledCodexRoleModelIsolation(t *testing.T) {
	if os.Getenv("REDEVEN_WORKER_TEST_AGENTS") != "codex" {
		t.Skip("requires an installed Codex CLI")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	seen := make(chan string, 2)
	configureInstalledWorker(t, "codex", "read_only", func(w http.ResponseWriter, req *http.Request, body map[string]any) {
		select {
		case seen <- fmt.Sprint(body["model"]):
		default:
			t.Error("unexpected model request")
		}
		writeWorkerModelReply(w, req.URL.Path, "Role model verified")
	})
	store, err := projects.Open(filepath.Join(t.TempDir(), "roles.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "one"}
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	cli := installedModelCLI(t, "codex")
	catalog, err := workerModels(ctx, cli, t.TempDir(), "")
	if err != nil || len(catalog) < 2 {
		t.Fatal("need two advertised models", err)
	}
	for i, model := range catalog[:2] {
		_, err = store.Apply(ctx, owner, project, "roles", "", projects.Change{Name: fmt.Sprintf("Role %d", i), Soul: "Review work.", RequestID: uuid.NewString(), Revision: int64(i + 1), WorkerAgents: []string{"codex"}, Models: &projects.RoleModels{Agent: "codex", Worker: model}})
		if err != nil {
			t.Fatal(err)
		}
	}
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil || len(ws.Roles) != 3 {
		t.Fatal(err)
	}
	for i, role := range ws.Roles[1:] {
		route, err := store.WorkerRoute(ctx, owner, project, role.ID, role.WorkerAgents)
		if err != nil || route.Agent != "codex" {
			t.Fatal(route, err)
		}
		args, err := workerModelInvocation(cli, route.Model)
		if err != nil {
			t.Fatal(err)
		}
		dir := t.TempDir()
		workerTestGit(t, dir, "init")
		cmd := workerCommandProcess(ctx, route.Agent, args, dir, os.Environ())
		cmd.Stdin = strings.NewReader("Bounded fixture assignment: report the result.")
		output, err := cmd.Output()
		if err != nil || !strings.Contains(string(output), "Role model verified") {
			t.Fatal("CLI response missing", err)
		}
		select {
		case got := <-seen:
			if got != catalog[i] {
				t.Fatalf("role %d sent %s, expected %s", i, got, catalog[i])
			}
		default:
			t.Fatal("missing provider request")
		}
	}
}

func TestInstalledWorkerModelCatalog(t *testing.T) {
	ids := os.Getenv("REDEVEN_WORKER_TEST_AGENTS")
	if ids == "" {
		t.Skip("requires locally installed adapters")
	}
	for _, id := range strings.Split(ids, ",") {
		t.Run(id, func(t *testing.T) {
			model := qualifyInstalledWorker(t, id, "catalog")
			cli := installedModelCLI(t, id)
			state := t.TempDir()
			models, err := workerModels(t.Context(), cli, state, "")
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
	t.Setenv("PATH", state)
	models, err := workerModels(t.Context(), workerAgentCLI{id: "codex", shell: "/bin/sh"}, state, "")
	if err != nil || strings.Join(models, ",") != "gpt-5.5,next-generation" {
		t.Fatal(models, err)
	}
}
