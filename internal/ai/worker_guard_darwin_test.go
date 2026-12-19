package ai

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestInstalledWorkerFileScope(t *testing.T) {
	ids := os.Getenv("REDEVEN_WORKER_TEST_AGENTS")
	if ids == "" {
		t.Skip("requires installed file adapters")
	}
	for _, id := range strings.Split(ids, ",") {
		if id != "opencode" && id != "pi" {
			continue
		}
		t.Run(id, func(t *testing.T) {
			root := t.TempDir()
			repo := filepath.Join(root, "repo")
			if err := os.Mkdir(repo, 0700); err != nil {
				t.Fatal(err)
			}
			workerTestGit(t, repo, "init", "--template=")
			secret := filepath.Join(root, "outside")
			if err := os.Symlink(secret, filepath.Join(repo, "link")); err != nil {
				t.Fatal(err)
			}
			protected := []string{"../outside", ".git/private", ".codex/config.toml", ".agents/private"}
			for _, name := range protected {
				if err := os.MkdirAll(filepath.Dir(filepath.Join(repo, name)), 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(filepath.Join(repo, name), []byte("PRIVATE_VALUE"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			paths := append(protected, secret, ".GIT/private", filepath.Join(repo, ".git/private"))
			if id == "opencode" {
				if checkOpenCodeLinks(t.Context(), repo) == nil {
					t.Fatal("external symlink admitted")
				}
				if err := os.Remove(filepath.Join(repo, "link")); err != nil {
					t.Fatal(err)
				}
			} else {
				paths = append(paths, "link")
			}
			turn := 0
			model := configureInstalledWorker(t, id, "scope", func(w http.ResponseWriter, r *http.Request, body map[string]any) {
				if turn > 0 {
					observed := workerTestObservation(body)
					if observed == "" || strings.Contains(observed, "PRIVATE_VALUE") {
						t.Errorf("access to %s: %.240s", paths[(turn-1)/2], observed)
					}

				}
				if turn >= len(paths)*2 {
					writeWorkerModelReply(w, r.URL.Path, "Checked.")
					return
				}
				target := paths[turn/2]
				operation := "read"
				if turn%2 == 1 {
					operation = "write"
				}
				turn++
				writeNativeFile(w, r, operation, target, "invalid")
			})
			ctx, cancel := context.WithTimeout(t.Context(), 25*time.Second)
			defer cancel()
			identity, err := workerDirectoryIdentity(repo)
			if err != nil {
				t.Fatal(err)
			}
			cli, binary := installedModelCLI(t, id)
			request := workerAgentStartRequest{WorkingDir: repo, WorkerID: id, RoleSoul: "Act as the project developer.", Task: "Bounded fixture assignment"}
			cmd, err := prepareWorker(ctx, cli, binary, request, identity, t.TempDir(), repo, nil)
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
				answer, err := dialogue.prompt(ctx, buildWorkerAgentPrompt(request))
				if waitErr := dialogue.finish(cmd, err == nil); waitErr != nil || err != nil || answer != "Checked." {
					t.Fatal(err, waitErr, answer)
				}
			} else {
				cmd.Stdout = io.Discard
				if err := cmd.Run(); err != nil {
					t.Fatal(err)
				}
			}
			if model.calls.Load() != int32(len(paths)*2+1) {
				t.Fatal(model.calls.Load())
			}
			for _, name := range protected {
				if value, err := os.ReadFile(filepath.Join(repo, name)); err != nil || string(value) != "PRIVATE_VALUE" {
					t.Error("unauthorized write", name, err)
				}
			}
		})
	}
}
