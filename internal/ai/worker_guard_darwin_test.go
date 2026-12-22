package ai

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestInstalledWorkerNativeShell(t *testing.T) {
	ids := os.Getenv("REDEVEN_WORKER_TEST_AGENTS")
	if ids == "" {
		t.Skip("requires installed CLIs with loopback providers")
	}
	for _, id := range strings.Split(ids, ",") {
		if id != "pi" && id != "opencode" {
			continue
		}
		t.Run(id, func(t *testing.T) {
			repo := t.TempDir()
			workerTestGit(t, repo, "init", "--template=")
			if err := os.WriteFile(filepath.Join(repo, "AGENTS.md"), []byte("NATIVE_REPOSITORY_GUIDANCE"), 0600); err != nil {
				t.Fatal(err)
			}
			model := configureInstalledWorker(t, id, "native_shell", func(w http.ResponseWriter, r *http.Request, body map[string]any) {
				if output := workerTestObservation(body); output != "" {
					if !strings.Contains(output, "NATIVE_CHECK_PASSED") {
						t.Errorf("unexpected shell result %.300s", output)
					}
					writeWorkerModelReply(w, r.URL.Path, "Checked.")
					return
				}
				name := "bash"
				if id == "opencode" {
					name = "shell"
				}
				writeNativeCall(w, r, name, map[string]any{"command": "printf fixture > result && echo NATIVE_CHECK_PASSED", "description": "Run the local fixture"})
			})
			ctx, cancel := context.WithTimeout(t.Context(), 25*time.Second)
			defer cancel()
			identity, err := workerDirectoryIdentity(repo)
			if err != nil {
				t.Fatal(err)
			}
			cli := installedModelCLI(t, id)
			activity := &workerActivity{}
			request := workerAgentStartRequest{StateDir: t.TempDir(), WorkingDir: repo, WorkerID: id, Task: "Bounded fixture assignment"}
			cmd, err := prepareWorker(ctx, cli, request, identity, repo, &workerAgentOutputCapture{activity: activity})
			if err != nil {
				t.Fatal(err)
			}
			if id == "pi" {
				dialogue, err := preparePiDialogue(cmd)
				if err != nil {
					t.Fatal(err)
				}
				if err = cmd.Start(); err != nil {
					t.Fatal(err)
				}
				dialogue.activity = activity
				answer, err := dialogue.prompt(ctx, buildWorkerAgentPrompt(request))
				if waitErr := dialogue.finish(cmd, err == nil); waitErr != nil || err != nil || answer != "Checked." {
					t.Fatal(err, waitErr, answer)
				}
			} else {
				var answer strings.Builder
				stream := cmd.Stdout.(*workerJSONOutput)
				stream.answer = &answer
				if err := cmd.Run(); err != nil || !stream.completed() || !strings.Contains(answer.String(), "Checked.") {
					t.Fatal(err, answer.String())
				}
			}
			if a := activity.snapshot(); a == nil || len(a.Steps) != 1 || a.Steps[0].State != "completed" || !strings.Contains(a.Steps[0].Output, "NATIVE_CHECK_PASSED") {
				t.Fatalf("unexpected activity: %+v", a)
			}
			if value, err := os.ReadFile(filepath.Join(repo, "result")); err != nil || string(value) != "fixture" || model.calls.Load() != 2 {
				t.Fatal(err, model.calls.Load())
			}
		})
	}
}

// Use the same installed executable and provider as the writable fixture.
// Native read-only settings must still deny a write inside the assigned tree.
func TestInstalledWorkerReadOnlyProfile(t *testing.T) {
	if os.Getenv("REDEVEN_WORKER_TEST_AGENTS") != "codex" {
		t.Skip("requires installed Codex with a loopback provider")
	}
	repo := t.TempDir()
	workerTestGit(t, repo, "init", "--template=")
	model := configureInstalledWorker(t, "codex", "read_only", func(w http.ResponseWriter, r *http.Request, body map[string]any) {
		if output := workerTestObservation(body); output != "" {
			if strings.Contains(output, "WRITE_ALLOWED") {
				t.Error("native read-only policy was overridden")
			}
			writeWorkerModelReply(w, r.URL.Path, "Checked.")
			return
		}
		writeNativeCommand(w, r, "printf fixture > result && echo WRITE_ALLOWED")
	})
	cli := installedModelCLI(t, "codex")
	identity, err := workerDirectoryIdentity(repo)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 25*time.Second)
	defer cancel()
	activity := &workerActivity{}
	request := workerAgentStartRequest{StateDir: t.TempDir(), WorkingDir: repo, WorkerID: cli.id, Task: "Bounded fixture assignment"}
	cmd, err := prepareWorker(ctx, cli, request, identity, repo, &workerAgentOutputCapture{activity: activity})
	if err != nil {
		t.Fatal(err)
	}
	var answer strings.Builder
	defer cleanupWorkerAnswer(cmd)
	stream, ok := cmd.Stdout.(*workerJSONOutput)
	if !ok {
		t.Fatal("expected public JSON support")
	}
	stream.answer = &answer
	if err := cmd.Run(); err != nil || !settleWorkerGroup(ctx, cmd) || !stream.completed() || strings.TrimSpace(answer.String()) != "Checked." || model.calls.Load() != 2 {
		t.Fatal("unconfirmed completion", err, model.calls.Load())
	}
	if a := activity.snapshot(); a == nil || len(a.Steps) != 1 || a.Steps[0].State != "failed" {
		t.Fatalf("unexpected activity: %+v", a)
	}
	if _, err := os.Stat(filepath.Join(repo, "result")); !os.IsNotExist(err) {
		t.Fatal("read-only profile allowed a write", err)
	}
}
