//go:build !windows

package ai

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestWorkerAntigravityCatalog(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "agy")
	for _, tc := range []struct {
		lines string
		want  []string
	}{
		{`gemini-4-neon-xhigh           Gemini Neon (XHigh)
custom-v2                     Custom model
gemini-4-neon-xhigh           Gemini Neon (XHigh)`, []string{"custom-v2", "gemini-4-neon-xhigh"}},
		{"  gemini-3.8-flash-high    Gemini 3.8 Flash (High)\r\n\tgemini-pro-orchestrator-neon  Orchestrator (Neon)\r\n", []string{"gemini-3.8-flash-high", "gemini-pro-orchestrator-neon"}},
		{"--invalid  invalid", nil}, {"unknown", nil},
	} {
		script := "#!/bin/sh\ntest \"$*\" = models || exit 7\necho 'Fetching available models...' >&2\nprintf '%s\\n' '" + tc.lines + "'\n"
		if err := os.WriteFile(bin, []byte(script), 0700); err != nil {
			t.Fatal(err)
		}
		ids, err := workerModels(t.Context(), workerAgentCLI{id: "antigravity"}, bin, t.TempDir(), "")
		if (err == nil) != (tc.want != nil) || !slices.Equal(ids, tc.want) {
			t.Fatalf("ids=%q err=%v", ids, err)
		}
	}
}

func TestWorkerNativeReports(t *testing.T) {
	const success = `{"event":"result","result":{"status":"SUCCESS","response":"verified"}}` + "\n"
	for _, tc := range []struct{ worker, data, answer string }{
		{"antigravity", `{"event":"step_update","step_update":{"tool_info":"private"}}` + "\n" + success, "verified"},
		{"antigravity", success + success, ""},
		{"antigravity", strings.TrimSpace(success), ""},
		{"antigravity", `{"event":"result","result":{"status":"ERROR","response":"private"}}` + "\n", ""},
		{"antigravity", `{"event":"result","result":{"status":"TIMEOUT","response":"partial"}}` + "\n", ""},
		{"claude_code", `{"type":"result","subtype":"success","result":"verified","is_error":false}`, "verified"},
		{"claude_code", `{"type":"result","subtype":"success","result":"private","is_error":true}`, ""},
		{"claude_code", `{"type":"result","subtype":"error_max_turns","result":"partial","is_error":false}`, ""},
		{"claude_code", "unexpected\n", ""},
	} {
		var answer strings.Builder
		out := workerJSONOutput{answer: &answer, worker: tc.worker}
		for _, b := range []byte(tc.data) {
			_, _ = out.Write([]byte{b})
		}
		if out.completed() != (tc.answer != "") || answer.String() != tc.answer {
			t.Errorf("worker=%s data=%q answer=%q", tc.worker, tc.data, answer.String())
		}
	}
}

func TestProjectWorkerAntigravityDelivery(t *testing.T) {
	for _, tc := range []struct{ scenario, status, result string }{
		{"natural", "completed", "SUCCESS"}, {"user_stop", "cancelled", "SUCCESS"}, {"provider_error", "failed", "ERROR"},
	} {
		t.Run(tc.scenario, func(t *testing.T) {
			bin := t.TempDir()
			script := `#!/bin/sh
set -eu
if [ "$*" = --version ]; then echo fixture; exit; fi
test "$*" = '--no-server --input-format stream-json --output-format stream-json --model fixture-model'
test -d .git
IFS= read -r line
case "$line" in *'"event":"user"'*'"message":{"content":'*'Bounded fixture assignment'*) ;; *) exit 8;; esac
if read -r extra; then exit 9; fi
echo 1 >> launches
while [ ! -f release ]; do sleep 0.02; done
echo '{"event":"init","init":{"cwd":"private"}}'
echo '{"event":"result","result":{"status":"` + tc.result + `","response":"WORKER_FIXTURE_RESULT"}}'
`
			if err := os.WriteFile(filepath.Join(bin, "agy"), []byte(script), 0700); err != nil {
				t.Fatal(err)
			}
			t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
			exerciseWorkerDelivery(t, "antigravity", tc.scenario, tc.status, nil)
		})
	}
}
