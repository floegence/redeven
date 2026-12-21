package terminal

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
)

func installTestGroupAgents(t *testing.T, agents ...string) {
	t.Helper()
	bin := t.TempDir()
	for _, agent := range agents {
		if err := os.Symlink("/bin/sh", filepath.Join(bin, agent)); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func TestGroupAgentAvailability(t *testing.T) {
	home, bin := t.TempDir(), t.TempDir()
	t.Setenv("PATH", bin)
	manager := NewManager("/bin/sh", home, home, nil)
	t.Cleanup(manager.Cleanup)
	router := sessionrpc.NewRouter()
	registerTerminalGroupRPCs(manager, router, &session.Meta{CanWrite: true, CanExecute: true}, nil)
	list := func(agentChoices bool) map[string]json.RawMessage {
		t.Helper()
		var response struct {
			Inventory map[string]json.RawMessage `json:"shell_inventory"`
		}
		if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_LIST, map[string]bool{"shell_choices": true, "agent_choices": agentChoices}, &response); err != nil {
			t.Fatal(err)
		}
		return response.Inventory
	}
	installed := func(want ...string) {
		t.Helper()
		var got []string
		if data := list(true)["installed_agents"]; json.Unmarshal(data, &got) != nil || got == nil || !slices.Equal(got, want) {
			t.Fatalf("installed_agents = %s, want %v", data, want)
		}
	}
	if _, ok := list(false)["installed_agents"]; ok {
		t.Fatal("unexpected field for older client")
	}
	if err := os.WriteFile(filepath.Join(bin, "codex"), []byte("not executable"), 0600); err != nil {
		t.Fatal(err)
	}
	installed()
	if _, _, err := manager.createGroup("Missing", home, "pi", false, false, true); err == nil {
		t.Fatal("created group with missing agent")
	}
	pi := filepath.Join(bin, "pi")
	if err := os.Symlink("/bin/sh", pi); err != nil {
		t.Fatal(err)
	}
	installed("pi")
	_, group, err := manager.createGroup("Project", home, "pi", false, false, true)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(pi); err != nil {
		t.Fatal(err)
	}
	installed()
	name, saved, missing := "Renamed", "pi", "codex"
	if _, _, err := manager.updateGroup(group.ID, &name, nil, &saved, nil, nil, true); err != nil {
		t.Fatal(err)
	}
	if _, _, err := manager.updateGroup(group.ID, nil, nil, &missing, nil, nil, true); err == nil {
		t.Fatal("changed group to missing agent")
	}
}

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
	viewer := &session.Meta{CanRead: true, CanWrite: true, CanExecute: true}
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
			if got, writable, err := manager.SharedTerminal(t.Context(), viewer, "", session.ID); err != nil || got != session || !writable {
				t.Fatalf("registered agent sharing: writable=%v err=%v", writable, err)
			}
			if _, err := manager.SharedShell(t.Context(), viewer, "", session.ID); err == nil {
				t.Fatal("agent accepted as a writable shell")
			}
			awaitFile("handoff", fmt.Sprintln(pid))
			writer, err := session.ShareInput()
			if err != nil {
				t.Fatal(err)
			}
			defer writer.Release()
			if err = session.AttachSemanticView("user", "local", 1); err != nil {
				t.Fatal(err)
			}
			if err = session.Interact("user", "local", 1, 0, []byte("still ")); err != nil {
				t.Fatal(err)
			}
			frame, ok := session.LatestPresentation()
			if !ok {
				t.Fatal("missing screen")
			}
			if err = writer.Send(t.Context(), frame.Sequence, termgo.SemanticInput{Kind: "text", Text: "interactive"}, true); err != nil {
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
