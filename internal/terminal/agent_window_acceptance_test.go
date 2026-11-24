package terminal

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
)

func TestInstalledAgentWindowTitles(t *testing.T) {
	project := os.Getenv("REDEVEN_TEST_TITLE_PROJECT")
	if project == "" {
		t.Skip("requires task-owned CLI homes, route driver and loopback model")
	}
	for _, agent := range []string{"codex", "claude", "opencode"} {
		t.Run(agent, func(t *testing.T) {
			manager := NewManager("/bin/bash", project, filepath.Join(t.TempDir(), "shell-init"), nil)
			session, err := manager.createObservedShell("Shell", project)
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
