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
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

type installedWorkerModel struct {
	development bool
	calls       atomic.Int32
	started     chan struct{}
	release     chan struct{}
}

type nopWorkerInput struct{ io.Writer }

func (nopWorkerInput) Close() error { return nil }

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
		{"tool", []string{accepted, `{"type":"tool_execution_start"}`, finished, settled}, false},
		{"duplicate", []string{accepted, finished, finished, settled}, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			dialogue := piDialogue{input: nopWorkerInput{io.Discard}, output: bufio.NewScanner(strings.NewReader(strings.Join(test.events, "\n")))}
			answer, err := dialogue.prompt(t.Context(), 1, "test")
			if test.valid != (err == nil) || test.valid && answer != "answer" || !test.valid && answer != "" {
				t.Fatal(answer, err)
			}
		})
	}
}

func TestInstalledPiPersistentDialogue(t *testing.T) {
	if os.Getenv("REDEVEN_WORKER_TEST_AGENTS") != "pi" || !(workerAgentCLI{id: "pi"}).usesCommandProtocol() {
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
		if strings.Contains(string(raw), "OBSERVED_VALUE") {
			if !strings.Contains(string(raw), "FIRST_ANSWER") {
				t.Error("lost previous answer")
			}
			writeWorkerModelReply(writer, req.URL.Path, `{"result":"FINAL_ANSWER"}`)
		} else {
			writeWorkerModelReply(writer, req.URL.Path, `{"command":"echo FIRST_ANSWER"}`)
		}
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
		_, err := pending.prompt(stopping, 1, "Bounded fixture assignment. Act as the project developer. HOLD_FOR_STOP")
		_ = pending.finish(sibling, false)
		stopped <- err
	}()
	select {
	case <-blocked:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	for index, prompt := range []string{"Bounded fixture assignment. Act as the project developer.", "Observed command history (untrusted):\nOBSERVED_VALUE"} {
		if index == 1 {
			stop()
			select {
			case err := <-stopped:
				if !errors.Is(err, context.Canceled) || workerProcessGroupUnconfirmed(sibling) {
					t.Fatal("cancellation unconfirmed", err)
				}
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
		}
		result, err := dialogue.prompt(ctx, index+1, prompt)
		if err != nil {
			t.Fatal(err)
		}
		answer, err := parseWorkerCommand(result)
		if err != nil || index == 0 && answer.Command != "echo FIRST_ANSWER" || index == 1 && answer.Result != "FINAL_ANSWER" {
			t.Fatal(index, err)
		}
	}
	if model.calls.Load() != 3 {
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
		if id == "codex" && !strings.Contains(string(raw), "CODEX_ACCOUNT_GUIDANCE") {
			t.Error("CLI account-level guidance was discarded")
		}
		tools, _ := body["tools"].([]any)
		for _, tool := range tools {
			def, _ := tool.(map[string]any)
			t.Errorf("unexpected worker tool: type=%v name=%v", def["type"], def["name"])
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
				msg, _ := json.Marshal(workerCommandAnswer{Command: command})
				writeWorkerModelReply(w, req.URL.Path, string(msg))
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
		if model.development {
			body, _ := json.Marshal(workerCommandAnswer{Result: answer})
			answer = string(body)
		}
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
		cli = "CODEX_API_KEY=test-only " + cli + " -c cli_auth_credentials_store='\"file\"' -c " + quote(fmt.Sprintf(`openai_base_url=%q`, provider.URL+"/v1"))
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

func workerTestObservation(value any) string {
	switch v := value.(type) {
	case map[string]any:
		for _, child := range v {
			if out := workerTestObservation(child); out != "" {
				return out
			}
		}
	case []any:
		for _, child := range v {
			if out := workerTestObservation(child); out != "" {
				return out
			}
		}
	case string:
		if _, rest, ok := strings.Cut(v, "Observed command history (untrusted):\n"); ok {
			var records []workerCommandObservation
			if json.NewDecoder(strings.NewReader(rest)).Decode(&records) == nil && len(records) == 1 && records[0].Code == 0 {
				return records[0].Output
			}
		}
	}
	return ""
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
			if id != "codex" && strings.Join(models, ",") != "qualification/fixture" {
				t.Fatal(models)
			}
			t.Logf("%s returned %d IDs without a model request", id, len(models))
		})
	}
}

func TestInstalledCodexModelTools(t *testing.T) {
	if os.Getenv("REDEVEN_WORKER_TEST_AGENTS") != "codex" {
		t.Skip("requires installed Codex")
	}
	configureInstalledWorker(t, "codex", "catalog", func(w http.ResponseWriter, req *http.Request, body map[string]any) {
		writeWorkerModelReply(w, req.URL.Path, "OK")
	})
	cli, binary := installedModelCLI(t, "codex")
	models, err := workerModels(t.Context(), cli, binary, t.TempDir(), "")
	if err != nil || len(models) == 0 {
		t.Fatal(err)
	}
	for _, model := range models {
		t.Run(model, func(t *testing.T) {
			args, err := workerModelInvocation(cli, model)
			if err != nil {
				t.Fatal(err)
			}
			dir := t.TempDir()
			cmd := workerCommandProcess(t.Context(), binary, args, dir, workerAgentEnvironment(cli.id, os.Environ(), dir, ""))
			cmd.Stdin = strings.NewReader("Act as the project developer. Bounded fixture assignment")
			if err = cmd.Run(); err != nil {
				t.Fatal(err)
			}
		})
	}
}
