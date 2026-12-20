//go:build darwin || linux

package ai

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/projects"
)

func TestWorkerShellLaunch(t *testing.T) {
	for _, shell := range []string{"bash", "zsh", "fish"} {
		t.Run(shell, func(t *testing.T) {
			path, err := exec.LookPath(shell)
			if err != nil {
				t.Skip(shell + " not installed")
			}
			home, bin := t.TempDir(), t.TempDir()
			repo := filepath.Join(t.TempDir(), "checkout ' $()")
			if err := os.Mkdir(repo, 0700); err != nil {
				t.Fatal(err)
			}
			identity, err := workerDirectoryIdentity(repo)
			if err != nil {
				t.Fatal(err)
			}
			t.Setenv("HOME", home)
			t.Setenv("ZDOTDIR", home)
			t.Setenv("XDG_CONFIG_HOME", home)
			t.Setenv("XDG_DATA_HOME", home)
			t.Setenv("XDG_CACHE_HOME", home)
			t.Setenv("PATH", bin+":/usr/bin:/bin")
			// Only the alias has a shadowed binary. All other names exist solely in the profile.
			if err := os.WriteFile(filepath.Join(bin, "agy"), []byte("#!/bin/sh\nexit 9\n"), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(bin, "fixture"), []byte(`#!/bin/sh
if [ "$2" = --version ]; then echo "$1 fixture"; exit; fi
printf '%s\n' "$PWD" "$@"
cat
`), 0700); err != nil {
				t.Fatal(err)
			}
			profile := filepath.Join(home, "."+shell+"rc")
			body := "echo 'startup message'\nread ignored || true\n"
			if shell == "fish" {
				profile = filepath.Join(home, "fish/config.fish")
				if err := os.Mkdir(filepath.Dir(profile), 0700); err != nil {
					t.Fatal(err)
				}
			}
			for _, id := range projects.CLIWorkers() {
				name := (workerAgentCLI{id: id}).command()
				switch {
				case name == "agy":
					body += "alias agy='fixture agy'\n"
				case shell == "fish":
					body += "function " + name + "\n fixture " + name + " $argv\nend\n"
				default:
					body += name + "() { fixture " + name + " \"$@\"; }\n"
				}
			}
			if err := os.WriteFile(profile, []byte(body), 0600); err != nil {
				t.Fatal(err)
			}
			svc := &Service{shell: path, stateDir: home, workerAgents: &workerAgentManager{}}
			catalog := svc.WorkerAgentCatalog(t.Context())
			if len(catalog.Items) != len(projects.DevelopmentWorkers()) {
				t.Fatal(catalog)
			}
			for i, item := range catalog.Items {
				if item.ID == projects.NativeWorker {
					if !item.Available || item.Version != "native" {
						t.Fatal(item)
					}
					continue
				}
				cli, err := workerCLI(item.ID, path, repo)
				if err != nil || !item.Available || item.ID != projects.DevelopmentWorkers()[i] || item.Version != cli.command()+" fixture" {
					t.Fatalf("unexpected probe: %+v %v", item, err)
				}
				const argument = "a b $HOME $(echo bad) ' * ;"
				cmd := cli.process(t.Context(), []string{"--model", argument}, repo, identity, repo)
				cmd.Stdin = strings.NewReader("assignment")
				out, err := cmd.Output()
				want := repo + "\n" + cli.command() + "\n--model\n" + argument + "\nassignment"
				if err != nil || string(out) != want {
					t.Fatalf("%s got %q with %v", item.ID, out, err)
				}
			}
		})
	}
}

func TestWorkerShellRejectsChangedDirectoryAndProfilePath(t *testing.T) {
	home, repo := t.TempDir(), t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("PATH", "/bin:/usr/bin")
	id, err := workerDirectoryIdentity(repo)
	if err != nil {
		t.Fatal(err)
	}
	cli, err := workerCLI("codex", "/bin/bash", repo)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, "codex"), []byte("#!/bin/sh\necho unsafe\n"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(repo, "codex"), filepath.Join(home, "codex")); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ profile, identity string }{
		{`export PATH="$HOME:$PATH"`, id},
		{`export PATH=".:$PATH"`, id},
		{`codex() { echo unsafe; }`, "wrong"},
	} {
		if err := os.WriteFile(filepath.Join(home, ".bashrc"), []byte(tc.profile), 0600); err != nil {
			t.Fatal(err)
		}
		cmd := cli.process(t.Context(), nil, repo, tc.identity, repo)
		if out, err := cmd.Output(); err == nil || cmd.ProcessState.ExitCode() != 125 || len(out) > 0 {
			t.Fatal("guard failed", err, string(out))
		}
	}
}
