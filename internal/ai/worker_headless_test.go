//go:build !windows

package ai

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/projects"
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

func TestWorkerAntigravityLauncher(t *testing.T) {
	agy, launcher, state := t.TempDir(), t.TempDir(), t.TempDir()
	write := func(path, script string) {
		t.Helper()
		if err := os.WriteFile(path, []byte("#!/bin/sh\nset -eu\n"+script), 0700); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(agy, "agy"), `case "$*" in
 --version) echo fixture;;
 models) echo 'native-model Native';;
 *) exit 2;; esac`)
	binary := filepath.Join(launcher, "magpie")
	write(binary, `case "$*" in
 'agy run --version') echo fixture;;
 'agy run models') echo 'gateway/group/model-v3:fast Third party';;
 *) exit 3;; esac`)
	t.Setenv("PATH", strings.Join([]string{agy, launcher}, string(os.PathListSeparator)))
	svc := &Service{stateDir: state, workerAgents: &workerAgentManager{}}
	for choice, want := range map[projects.AntigravityLauncher]string{"": "native-model", projects.Magpie: "gateway/group/model-v3:fast"} {
		ids, err := svc.ProjectWorkerModels(t.Context(), "antigravity", choice)
		if err != nil || !slices.Equal(ids, []string{want}) {
			t.Fatal(ids, err)
		}
		route := projects.ExecutionPolicy{AntigravityLauncher: choice}.Route("role", []string{"antigravity"})
		selected, _, err := svc.workerAgents.routeDevelopment(t.Context(), route, "", state, "")
		if err != nil || selected.ID != "antigravity" || strings.HasPrefix(selected.Version, projects.MagpieVersionPrefix) != (choice == projects.Magpie) {
			t.Fatal(selected, err)
		}
	}
	for _, repo := range []string{agy, launcher} {
		if _, _, err := findWorkerAgent("antigravity", repo, projects.Magpie); err == nil {
			t.Fatal("accepted a repository executable")
		}
	}
	write(binary, "exit 1")
	if _, err := svc.ProjectWorkerModels(t.Context(), "antigravity", projects.Magpie); err == nil {
		t.Fatal("retried with standalone agy")
	}
	if err := os.Remove(binary); err != nil {
		t.Fatal(err)
	}
	if _, _, err := resolveProjectWorker("antigravity", "", state, projects.Magpie); err == nil {
		t.Fatal("missing launcher switched to standalone agy")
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
			if tc.scenario == "natural" {
				t.Run("magpie", func(t *testing.T) {
					wrapped := strings.Replace(script, "set -eu", "set -eu\ntest \"$1 $2\" = 'agy run'\nshift 2", 1)
					wrapped = strings.Replace(wrapped, "fixture-model", "gateway/group/model-v3:fast", 1)
					if err := os.WriteFile(filepath.Join(bin, "magpie"), []byte(wrapped), 0700); err != nil {
						t.Fatal(err)
					}
					exerciseWorkerDeliveryWithLauncher(t, "antigravity", tc.scenario, tc.status, nil, projects.Magpie)
				})
			}
		})
	}
}
