package terminal

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
)

func TestInstalledClaudeSavedTitle(t *testing.T) {
	project, python := os.Getenv("REDEVEN_TEST_TITLE_PROJECT"), os.Getenv("REDEVEN_CLAUDE_SDK_PYTHON")
	if project == "" || !filepath.IsAbs(python) {
		t.Skip("requires an isolated Claude CLI and Python Agent SDK")
	}
	manager := NewManager("/bin/bash", project, filepath.Join(t.TempDir(), "shell-init"), nil)
	defer manager.Cleanup()
	_, group, err := manager.createGroup("Claude", project, "claude", true, false, true)
	if err != nil {
		t.Fatal(err)
	}
	session, err := manager.createGroupTerminal(group.ID, "Claude", project, true)
	if err != nil {
		t.Fatal(err)
	}
	if err := manager.term.ActivateSession(session.ID, 110, 32); err != nil {
		t.Fatal(err)
	}
	awaitPi(t, "Claude ready", func() bool { return manager.agentConversation(session.ID).Phase == "idle" })
	sendPi(t, session, "Review the copper counter")
	awaitPi(t, "Claude responded", func() bool { _, err := os.Stat(filepath.Join(project, "claude-response")); return err == nil })
	awaitPi(t, "Claude idle", func() bool { return manager.agentConversation(session.ID).Phase == "idle" })
	manager.mu.Lock()
	identity := manager.agentSessions[session.ID].identity
	manager.mu.Unlock()
	edit := func(title string) {
		t.Helper()
		_, err := manager.setSessionTitle(&sessionTitleRequest{SessionID: session.ID, Title: &title, ConversationRevision: manager.agentConversation(session.ID).Revision})
		if err != nil {
			t.Fatal(err)
		}
	}
	const saved = `Budget; $(literal) review`
	edit(saved)
	awaitPi(t, "Claude saved the Redeven title", func() bool {
		out, err := exec.Command(python, "-IB", "-c", "import sys; from claude_agent_sdk import get_session_info; print(get_session_info(sys.argv[1], directory=sys.argv[2]).custom_title)", identity, project).CombinedOutput()
		return err == nil && strings.TrimSpace(string(out)) == saved
	})
	edit("")
	sendPi(t, session, "/rename Still interactive")
	awaitPi(t, "Claude still processes native commands", func() bool { return manager.agentConversation(session.ID).Title == "Still interactive" })
	t.Logf("Verified saved Claude session %s and subsequent PTY interaction", identity)
}

func TestInstalledGroupAgentTitle(t *testing.T) {
	project, agent := os.Getenv("REDEVEN_TEST_TITLE_PROJECT"), os.Getenv("REDEVEN_TEST_TITLE_LAUNCHER")
	if project == "" || agent != "opencode" && agent != "codex" {
		t.Skip("requires a bound agent with task-owned CLI settings and loopback model")
	}
	manager := NewManager("/bin/bash", project, filepath.Join(t.TempDir(), "shell-init"), nil)
	defer manager.Cleanup()
	_, group, err := manager.createGroup(agent, project, agent, true, false, true)
	if err != nil {
		t.Fatal(err)
	}
	session, err := manager.createGroupTerminal(group.ID, agent, project, true)
	if err != nil {
		t.Fatal(err)
	}
	defer manager.DeleteSession(session.ID)
	if err := manager.term.ActivateSession(session.ID, 110, 32); err != nil {
		t.Fatal(err)
	}
	match := func(title, window string) {
		t.Helper()
		awaitPi(t, agent+" title: "+window, func() bool {
			value := manager.agentConversation(session.ID)
			return value != nil && value.Title == title && value.WindowTitle == window
		})
		t.Logf("%s native=%q window=%q", agent, title, window)
	}
	if agent == "codex" {
		time.Sleep(2 * time.Second)
		sendPi(t, session, "Review the copper counter")
		match("", "Copper fixture title")
		return
	}
	for _, title := range []string{"Copper route A", "Amber | route B", "home"} {
		if err := os.WriteFile(filepath.Join(project, "route-request"), []byte(title), 0600); err != nil {
			t.Fatal(err)
		}
		if title == "home" {
			match("", "OpenCode")
		} else {
			match(title, "OC | "+title)
		}
	}
	if marker, err := os.ReadFile(filepath.Join(project, "user-plugin-active")); err != nil || string(marker) != "enabled" {
		t.Fatal("existing CLI plugin did not receive its original option", err)
	}
}

func TestInstalledAgentWindowTitles(t *testing.T) {
	project := os.Getenv("REDEVEN_TEST_TITLE_PROJECT")
	if project == "" {
		t.Skip("requires task-owned CLI homes, route driver and loopback model")
	}
	for _, agent := range []string{"codex", "claude", "opencode"} {
		t.Run(agent, func(t *testing.T) {
			manager := NewManager("/bin/bash", project, filepath.Join(t.TempDir(), "shell-init"), nil)
			session, err := manager.createObservedShell("Shell", project, "", false)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = manager.DeleteSession(session.ID) })
			if err := manager.term.ActivateSession(session.ID, 110, 32); err != nil {
				t.Fatal(err)
			}
			awaitPi(t, "shell ready", func() bool { return session.ToSessionInfo().ForegroundCommand.Phase == termgo.ForegroundCommandIdle })
			command := agent
			if agent == "opencode" {
				command += " --standalone"
			}
			sendPi(t, session, command)
			match := func(expected string) {
				t.Helper()
				awaitPi(t, agent+" window: "+expected, func() bool {
					info := session.ToSessionInfo()
					value := manager.agentConversation(session.ID)
					if value == nil || value.Agent != agent || value.ContextRevision != info.ExecutionContext.Revision || !strings.Contains(value.WindowTitle, expected) || value.WindowTitle != info.ForegroundWindowTitle {
						return false
					}
					t.Logf("%s: window=%q native=%q", agent, value.WindowTitle, value.Title)
					return true
				})
			}
			awaitPi(t, "agent foreground", func() bool { return session.ToSessionInfo().ExecutionContext.Application.Identity == agent })
			time.Sleep(2 * time.Second)
			switch agent {
			case "codex":
				sendPi(t, session, "Review the copper counter")
				match("Copper fixture title")
			case "claude":
				sendPi(t, session, "Review the amber counter")
				awaitPi(t, "model response", func() bool { _, err := os.Stat(filepath.Join(project, "claude-response")); return err == nil })
				sendPi(t, session, "/rename Amber verified title")
				match("Amber verified title")
			case "opencode":
				for _, title := range []string{"Copper route A", "Amber route B", "home"} {
					if err := os.WriteFile(filepath.Join(project, "route-request"), []byte(title), 0600); err != nil {
						t.Fatal(err)
					}
					if title == "home" {
						match("OpenCode")
					} else {
						match(title)
					}
				}
			}
		})
	}
}
