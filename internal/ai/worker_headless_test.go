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
	t.Setenv("PATH", filepath.Dir(bin))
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
		ids, err := workerModels(t.Context(), workerAgentCLI{id: "antigravity", shell: "/bin/sh"}, t.TempDir(), "")
		if (err == nil) != (tc.want != nil) || !slices.Equal(ids, tc.want) {
			t.Fatalf("ids=%q err=%v", ids, err)
		}
	}
}

func TestWorkerActivityUnavailableBeforeDispatch(t *testing.T) {
	for _, id := range []string{"codex", "claude_code"} {
		t.Run(id, func(t *testing.T) {
			cli := workerAgentCLI{id: id, shell: "/bin/sh"}
			bin, repo := t.TempDir(), t.TempDir()
			t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
			script := `#!/bin/sh
set -eu
case "$*" in
 *--help) if read -r assignment; then exit 8; fi; echo '--unknown-flag'; exit 0;;
 '--print --output-format json'|'--no-daemon exec -') grep -q 'PRIVATE_ASSIGNMENT' || exit 9;;
 *) exit 7;;
esac
echo task >> launches
`
			if err := os.WriteFile(filepath.Join(bin, cli.command()), []byte(script), 0700); err != nil {
				t.Fatal(err)
			}
			req := workerAgentStartRequest{StateDir: t.TempDir(), WorkingDir: repo, Task: "PRIVATE_ASSIGNMENT", WorkerID: id}
			cmd, err := prepareWorker(t.Context(), cli, req, "", repo, &workerAgentOutputCapture{activity: &workerActivity{}})
			if err != nil {
				t.Fatal(err)
			}
			defer cleanupWorkerAnswer(cmd)
			if err := cmd.Run(); err != nil {
				t.Fatal(err)
			}
			if data, err := os.ReadFile(filepath.Join(repo, "launches")); err != nil || string(data) != "task\n" {
				t.Fatal("expected exactly one assignment", err)
			}
		})
	}
}

func TestWorkerConfiguredShellCatalog(t *testing.T) {
	home, bin := t.TempDir(), t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("PATH", bin+string(os.PathListSeparator)+"/usr/bin:/bin")
	if err := os.WriteFile(filepath.Join(bin, "agy"), []byte("#!/bin/sh\necho 'incorrect Standalone'\n"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, ".bashrc"), []byte(`echo 'startup noise'
agy() {
 case "$*" in
 --version) echo 'configured 1';;
 models) echo 'gateway/group/model-v3:fast My Model';;
 *) return 1;;
 esac
}
`), 0600); err != nil {
		t.Fatal(err)
	}
	state := filepath.Join(t.TempDir(), "linked-state")
	if err := os.Symlink(t.TempDir(), state); err != nil {
		t.Fatal(err)
	}
	svc := &Service{stateDir: state, shell: "/bin/bash", workerAgents: &workerAgentManager{}}
	models, err := svc.ProjectWorkerModels(t.Context(), "antigravity")
	if err != nil || !slices.Equal(models, []string{"gateway/group/model-v3:fast"}) {
		t.Fatalf("shell catalog: %v %v", models, err)
	}
	// An error in the user's configured command must never trigger the other executable.
	if err := os.WriteFile(filepath.Join(home, ".bashrc"), []byte(`agy() { echo private >&2; return 1; }`), 0600); err != nil {
		t.Fatal(err)
	}
	if models, err = svc.ProjectWorkerModels(t.Context(), "antigravity"); err != errWorkerModel || len(models) != 0 {
		t.Fatal("unexpected fallback or disclosure", models, err)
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
test "$*" = '--no-server --input-format stream-json --output-format stream-json --model gateway/group/model-v3:fast'
test -d .git
IFS= read -r line
case "$line" in *'"event":"user"'*'"message":{"content":'*'Bounded fixture assignment'*) ;; *) exit 8;; esac
if read -r extra; then exit 9; fi
echo 1 >> launches
echo '{"event":"step_update","step_update":{"step_index":0,"step_type":"tool","tool_name":"run_command","state":"ACTIVE","tool_info":{"parameters":{"CommandLine":"printf sample"},"output":"progress_only"}}}'
while [ ! -f release ]; do sleep 0.02; done
echo '{"event":"init","init":{"cwd":"private"}}'
echo '{"event":"step_update","step_update":{"step_index":0,"step_type":"tool","tool_name":"run_command","state":"DONE","tool_info":{"output":"sample"}}}'
echo '{"event":"result","result":{"status":"` + tc.result + `","response":"WORKER_FIXTURE_RESULT"}}'
`
			home := t.TempDir()
			t.Setenv("HOME", home)
			if err := os.WriteFile(filepath.Join(home, ".bashrc"), []byte(`agy() { fixture-worker "$@"; }`), 0600); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(bin, "fixture-worker"), []byte(script), 0700); err != nil {
				t.Fatal(err)
			}
			t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
			exerciseWorkerDelivery(t, "antigravity", tc.scenario, tc.status, nil)
		})
	}
}
