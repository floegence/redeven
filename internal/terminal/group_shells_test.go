package terminal

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestGroupAgentsHandOffDefaultShellPTY(t *testing.T) {
	root := t.TempDir()
	bin := filepath.Join(root, "bin")
	if err := os.Mkdir(bin, 0700); err != nil {
		t.Fatal(err)
	}
	shell := filepath.Join(bin, "sh")
	if err := os.WriteFile(shell, []byte("#!/bin/sh\nprintf '%s\\n' \"$$\" >> handoff\nexec /bin/sh \"$@\"\n"), 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	for _, agent := range []string{"pi", "codex", "claude", "opencode"} {
		t.Run(agent, func(t *testing.T) {
			cwd := t.TempDir()
			if err := os.WriteFile(filepath.Join(bin, agent), []byte("#!/bin/sh\nprintf '%s' \"$$\" > started\nread line\nprintf '%s' \"$line\" > reply\n"), 0700); err != nil {
				t.Fatal(err)
			}
			manager := NewManager(shell, cwd, filepath.Join(cwd, "integration"), nil)
			t.Cleanup(manager.Cleanup)
			_, group, err := manager.createGroup("services", cwd, agent, false, false, true)
			if err != nil {
				t.Fatal(err)
			}
			session, err := manager.createGroupTerminal(group.ID, "", "", true)
			if err != nil {
				t.Fatal(err)
			}
			if err := manager.term.ActivateSession(session.ID, 80, 24); err != nil {
				t.Fatal(err)
			}
			pid, _ := session.ProgramObservation()
			awaitFile := func(name, want string) {
				t.Helper()
				for deadline := time.Now().Add(4 * time.Second); time.Now().Before(deadline); {
					if data, err := os.ReadFile(filepath.Join(cwd, name)); err == nil && string(data) == want {
						return
					}
					time.Sleep(10 * time.Millisecond)
				}
				t.Fatalf("%s: missing expected %s", agent, name)
			}
			awaitFile("started", fmt.Sprint(pid))
			awaitFile("handoff", fmt.Sprintln(pid))
			if _, err := session.PTY.Write([]byte("still interactive\n")); err != nil {
				t.Fatal(err)
			}
			awaitFile("reply", "still interactive")
			for deadline := time.Now().Add(4 * time.Second); time.Now().Before(deadline); {
				if _, present := manager.term.GetSession(session.ID); !present {
					return
				}
				time.Sleep(10 * time.Millisecond)
			}
			t.Fatalf("%s left a terminal after exit", agent)
		})
	}
}
