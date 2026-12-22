//go:build darwin || linux

package ai

import (
	"context"
	"encoding/json"
	"fmt"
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
)

// Query the configured CLI without inference or disclosure of model IDs.
func TestInstalledAntigravityModelCatalog(t *testing.T) {
	if os.Getenv("REDEVEN_TEST_AGY_MODELS") != "1" {
		t.Skip("requires an explicitly configured local shell")
	}
	shell := os.Getenv("SHELL")
	if !filepath.IsAbs(shell) {
		t.Fatal("absolute system shell required")
	}
	service := &Service{stateDir: t.TempDir(), shell: shell, workerAgents: &workerAgentManager{}}
	cli, err := resolveWorkerAgent(t.Context(), "antigravity", shell, "", service.stateDir)
	if err != nil {
		t.Fatal(err)
	}
	models, err := service.ProjectWorkerModels(t.Context(), "antigravity")
	if err != nil || len(models) == 0 {
		t.Fatalf("no usable Antigravity catalog (%v)", err)
	}
	// Compare with the public command independently of the adapter parser.
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	referenceFile, err := os.CreateTemp(service.stateDir, "reference-")
	if err != nil {
		t.Fatal(err)
	}
	defer referenceFile.Close()
	cmd := exec.CommandContext(ctx, shell, "-ic", "agy models >&3")
	cmd.Dir = service.stateDir
	cmd.ExtraFiles = []*os.File{referenceFile}
	if err := cmd.Run(); err != nil {
		t.Fatalf("reference catalog unavailable: %v", err)
	}
	output, err := os.ReadFile(referenceFile.Name())
	if err != nil {
		t.Fatal(err)
	}
	var reference []string
	for line := range strings.SplitSeq(string(output), "\n") {
		if fields := strings.Fields(line); len(fields) > 0 {
			reference = append(reference, fields[0])
		}
	}
	slices.Sort(reference)
	reference = slices.Compact(reference)
	if !slices.Equal(models, reference) {
		t.Fatalf("catalog differs from the configured shell: received=%d expected=%d", len(models), len(reference))
	}
	qualified := 0
	for _, id := range models {
		if strings.Contains(id, "/") {
			qualified++
		}
	}
	t.Logf("%s %s returned %d models (%d qualified)", cli.name, cli.version, len(models), qualified)
}

// Query the embedded SDK with the actual CLI and no personal account.
func TestInstalledClaudeModelCatalog(t *testing.T) {
	if os.Getenv("REDEVEN_TEST_HEADLESS_WORKERS") != "1" {
		t.Skip("requires the built SDK and claude on PATH")
	}
	root := t.TempDir()
	var requests atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/messages" {
			requests.Add(1)
		}
		http.NotFound(w, r)
	}))
	defer provider.Close()
	for _, key := range []string{"HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "CLAUDE_CONFIG_DIR"} {
		t.Setenv(key, root)
	}
	t.Setenv("ANTHROPIC_BASE_URL", provider.URL)
	t.Setenv("ANTHROPIC_API_KEY", "sk-ant-test-only")
	t.Setenv("ANTHROPIC_AUTH_TOKEN", "")
	t.Setenv("CLAUDE_CODE_OAUTH_TOKEN", "")
	t.Setenv("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1")
	profile := `echo 'startup message'
claude() {
 echo called >> "$HOME/launches"
 command claude "$@"
}
`
	if err := os.WriteFile(filepath.Join(root, ".bashrc"), []byte(profile), 0600); err != nil {
		t.Fatal(err)
	}
	cli, err := resolveWorkerAgent(t.Context(), "claude_code", "/bin/bash", "", root)
	if err != nil {
		t.Fatal(err)
	}
	models, err := workerModels(t.Context(), cli, root, "")
	if err != nil || len(models) == 0 || requests.Load() != 0 {
		t.Fatalf("catalog=%d requests=%d error=%v", len(models), requests.Load(), err)
	}
	if calls, err := os.ReadFile(filepath.Join(root, "launches")); err != nil || string(calls) != "called\ncalled\n" {
		t.Fatal("expected the configured shell for both version and SDK discovery", err)
	}
	t.Logf("%s returned %d models without a model request", cli.version, len(models))
}

// Exercise the installed binaries with an empty home. The only model provider
// is a local Anthropic Messages fixture. Antigravity must reject unsigned use.
func TestInstalledHeadlessWorkers(t *testing.T) {
	if os.Getenv("REDEVEN_TEST_HEADLESS_WORKERS") != "1" {
		t.Skip("requires agy and claude on PATH")
	}
	for _, id := range []string{"antigravity", "claude_code"} {
		t.Run(id, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
			defer cancel()
			root, repo := t.TempDir(), t.TempDir()
			t.Setenv("HOME", root)
			t.Setenv("CLAUDE_CONFIG_DIR", filepath.Join(root, "claude"))
			t.Setenv("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1")
			cli, err := resolveWorkerAgent(t.Context(), id, "/bin/sh", repo, root)
			if err != nil {
				t.Fatal(err)
			}
			t.Log(cli.name, cli.version)
			identity, err := workerDirectoryIdentity(repo)
			if err != nil {
				t.Fatal(err)
			}
			req := workerAgentStartRequest{StateDir: root, WorkerID: id, WorkingDir: repo, Task: "TEST_ASSIGNMENT_ONLY"}
			env := []string{"HOME=" + root, "PATH=" + trustedWorkerPath(repo), "TMPDIR=" + root, "XDG_CONFIG_HOME=" + root, "XDG_DATA_HOME=" + root, "XDG_STATE_HOME=" + root, "XDG_CACHE_HOME=" + root}
			var requests atomic.Int32
			if id == "claude_code" {
				req.WorkerModel = "claude-sonnet-4-5-20250929"
				provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if r.URL.Path != "/v1/messages" {
						http.NotFound(w, r)
						return
					}
					var body struct {
						Model    string
						Messages json.RawMessage
					}
					if json.NewDecoder(r.Body).Decode(&body) != nil {
						t.Error("invalid request")
						w.WriteHeader(400)
						return
					}
					if strings.Contains(string(body.Messages), req.Task) {
						requests.Add(1)
						if body.Model != req.WorkerModel {
							t.Errorf("model=%q", body.Model)
						}
					}
					w.Header().Set("Content-Type", "text/event-stream")
					for _, frame := range []string{
						fmt.Sprintf(`{"type":"message_start","message":{"id":"msg_test","type":"message","role":"assistant","model":%q,"content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":8,"output_tokens":0}}}`, body.Model),
						`{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
						`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"WORKER_FIXTURE_RESULT"}}`,
						`{"type":"content_block_stop","index":0}`,
						`{"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":5}}`,
						`{"type":"message_stop"}`,
					} {
						var event struct{ Type string }
						if err := json.Unmarshal([]byte(frame), &event); err != nil {
							t.Error(err)
							return
						}
						fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event.Type, frame)
					}
				}))
				defer provider.Close()
				env = append(env, "ANTHROPIC_BASE_URL="+provider.URL, "ANTHROPIC_API_KEY=sk-ant-test-only", "CLAUDE_CONFIG_DIR="+filepath.Join(root, "claude"), "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1")
			}
			cmd, err := prepareWorker(ctx, cli, req, identity, repo, &workerAgentOutputCapture{activity: &workerActivity{}})
			if err != nil {
				t.Fatal(err)
			}
			cmd.Env = env
			var answer strings.Builder
			stream := cmd.Stdout.(*workerJSONOutput)
			stream.answer = &answer
			err = cmd.Run()
			if !settleWorkerGroup(ctx, cmd) || ctx.Err() != nil {
				t.Fatal("process did not settle", ctx.Err())
			}
			if id == "antigravity" {
				if stream.completed() || !stream.finished || !stream.failed || answer.Len() != 0 {
					t.Fatal("expected an unsigned ERROR result", err)
				}
			} else if !stream.stream || err != nil || !stream.completed() || answer.String() != "WORKER_FIXTURE_RESULT" || requests.Load() != 1 {
				t.Fatal("missing Claude completion", err, requests.Load(), stream.finished, stream.failed)
			}
		})
	}
}
