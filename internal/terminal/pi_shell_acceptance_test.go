package terminal

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
)

func TestPiFreshNativeTitleAcceptance(t *testing.T) {
	if os.Getenv("REDEVEN_TEST_PI_FRESH_TITLE") != "1" {
		t.Skip("requires an installed interactive Pi CLI")
	}
	for _, launcher := range []string{"pi", "shell"} {
		t.Run(launcher, func(t *testing.T) {
			home, project, saved := t.TempDir(), t.TempDir(), t.TempDir()
			t.Setenv("HOME", home)
			t.Setenv("PI_CODING_AGENT_DIR", home)
			t.Setenv("PI_CODING_AGENT_SESSION_DIR", saved)
			t.Setenv("PI_OFFLINE", "1")
			t.Setenv("PI_TELEMETRY", "0")
			endpoint := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodPost || r.URL.Path != "/v1/chat/completions" {
					http.NotFound(w, r)
					return
				}
				w.Header().Set("Content-Type", "text/event-stream")
				fmt.Fprint(w, "data: {\"id\":\"fixture\",\"object\":\"chat.completion.chunk\",\"model\":\"fixture\",\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"Turn complete\"},\"finish_reason\":null}]}\n\ndata: {\"id\":\"fixture\",\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
			}))
			t.Cleanup(endpoint.Close)
			for name, content := range map[string]string{
				"models.json":   fmt.Sprintf(`{"providers":{"fixture":{"baseUrl":%q,"api":"openai-completions","apiKey":"local","models":[{"id":"fixture"}]}}}`, endpoint.URL+"/v1"),
				"settings.json": `{"defaultProvider":"fixture","defaultModel":"fixture"}`,
			} {
				if err := os.WriteFile(filepath.Join(home, name), []byte(content), 0600); err != nil {
					t.Fatal(err)
				}
			}
			manager := NewManager("/bin/bash", project, filepath.Join(t.TempDir(), "shell-init"), nil)
			var session *termgo.Session
			var err error
			if launcher == "pi" {
				session, err = manager.createAgentTerminal("pi", "Pi", project, true, false)
			} else {
				session, err = manager.createObservedShell("Shell", project, "", false)
			}
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = manager.DeleteSession(session.ID) })
			if err := manager.term.ActivateSession(session.ID, 120, 36); err != nil {
				t.Fatal(err)
			}
			if launcher == "shell" {
				awaitPi(t, "shell startup", func() bool { return session.ToSessionInfo().ForegroundCommand.Phase == termgo.ForegroundCommandIdle })
				sendPi(t, session, "pi")
				awaitPi(t, "Pi foreground process", func() bool { return session.ToSessionInfo().ExecutionContext.Application.Identity == "pi" })
			} else {
				awaitPi(t, "interactive Pi startup", func() bool {
					value := manager.agentConversation(session.ID)
					return value != nil && value.Phase == "idle"
				})
			}
			time.Sleep(time.Second)
			sendPi(t, session, "Review the copper counter")
			awaitPi(t, "the first completed assistant turn in the new Pi session", func() bool {
				return piSavedRecord(saved, func(entry piAcceptanceEntry) bool {
					return entry.Type == "message" && entry.Message.Role == "assistant" && entry.Message.StopReason == "stop"
				})
			})
			const title = "Balance review"
			sendPi(t, session, "/name "+title)
			awaitPi(t, "Pi to persist its native name", func() bool {
				return piSavedRecord(saved, func(entry piAcceptanceEntry) bool { return entry.Type == "session_info" && entry.Name == title })
			})
			t.Logf("Pi completed a fresh turn and persisted the native name %q", title)
			awaitPi(t, "Redeven to publish the expected title source", func() bool {
				value := manager.agentConversation(session.ID)
				if value == nil || value.Agent != "pi" || value.Preview != "" {
					return false
				}
				if launcher == "pi" {
					return value.Title == title
				}
				return value.Title == "" && value.WindowTitle == "π - "+title+" - "+filepath.Base(project) && value.ContextRevision == session.ToSessionInfo().ExecutionContext.Revision
			})
		})
	}
}

type piAcceptanceEntry struct {
	Type, Name string
	Message    struct{ Role, StopReason string }
}

func piSavedRecord(dir string, match func(piAcceptanceEntry) bool) bool {
	paths, _ := filepath.Glob(filepath.Join(dir, "*.jsonl"))
	if len(paths) != 1 {
		return false
	}
	file, err := os.Open(paths[0])
	if err != nil {
		return false
	}
	defer file.Close()
	lines := bufio.NewScanner(file)
	for lines.Scan() {
		var entry piAcceptanceEntry
		if json.Unmarshal(lines.Bytes(), &entry) == nil && match(entry) {
			return true
		}
	}
	return false
}

func awaitPi(t *testing.T, label string, ready func() bool) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for !ready() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", label)
		}
		time.Sleep(50 * time.Millisecond)
	}
}

func sendPi(t *testing.T, session *termgo.Session, command string) {
	t.Helper()
	for _, char := range command {
		if err := session.WriteData(string(char)); err != nil {
			t.Fatal(err)
		}
		time.Sleep(15 * time.Millisecond)
	}
	time.Sleep(150 * time.Millisecond)
	if err := session.WriteData("\r"); err != nil {
		t.Fatal(err)
	}
}

func TestPiShellNativeTitleAcceptance(t *testing.T) {
	if os.Getenv("REDEVEN_TEST_PI_SHELL_TITLE") != "1" {
		t.Skip("requires an installed Pi CLI with interactive session metadata")
	}
	if _, err := exec.LookPath("pi"); err != nil {
		t.Fatal(err)
	}
	home, project, saved := t.TempDir(), t.TempDir(), t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("PI_CODING_AGENT_DIR", filepath.Join(home, ".pi"))
	t.Setenv("PI_CODING_AGENT_SESSION_DIR", saved)
	t.Setenv("PI_OFFLINE", "1")
	t.Setenv("PI_TELEMETRY", "0")
	manager := NewManager("/bin/bash", project, filepath.Join(t.TempDir(), "shell-init"), nil)
	checkTitle := func(session *termgo.Session, title string) {
		t.Helper()
		awaitPi(t, fmt.Sprintf("%s title %q", session.ID, title), func() bool {
			info := session.ToSessionInfo()
			native := manager.agentConversation(session.ID)
			window := "π - " + filepath.Base(project)
			if title != "" {
				window = "π - " + title + " - " + filepath.Base(project)
			}
			return native != nil && native.Agent == "pi" && native.ContextRevision == info.ExecutionContext.Revision && native.Title == "" && native.WindowTitle == window && native.Preview == ""
		})
	}
	open := func(id, title string) *termgo.Session {
		t.Helper()
		stamp := time.Now().UTC().Format(time.RFC3339Nano)
		file, err := os.Create(filepath.Join(saved, "saved_"+id+".jsonl"))
		if err != nil {
			t.Fatal(err)
		}
		encoder := json.NewEncoder(file)
		for _, record := range []map[string]any{
			{"type": "session", "version": 3, "id": id, "cwd": project, "timestamp": stamp},
			{"type": "message", "id": "00000001", "parentId": nil, "timestamp": stamp, "message": map[string]any{"role": "user", "content": "Not a title", "timestamp": time.Now().UnixMilli()}},
			{"type": "session_info", "id": "00000002", "parentId": "00000001", "timestamp": stamp, "name": title},
		} {
			if err := encoder.Encode(record); err != nil {
				t.Fatal(err)
			}
		}
		if err := file.Close(); err != nil {
			t.Fatal(err)
		}
		session, err := manager.createSession("Terminal", project)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = manager.DeleteSession(session.ID) })
		if err := manager.term.ActivateSession(session.ID, 120, 36); err != nil {
			t.Fatal(err)
		}
		awaitPi(t, "initial shell", func() bool { return session.ToSessionInfo().ForegroundCommand.Phase == termgo.ForegroundCommandIdle })
		sendPi(t, session, "pi --session "+id)
		checkTitle(session, title)
		return session
	}
	first := open("01a1f37f-76d5-77d7-83bb-3d954ec0d2ba", "Copper")
	second := open("01a1f37f-76d5-77d7-83bb-3d954ec0d2bb", "Amber")
	sendPi(t, first, "/name Renamed")
	checkTitle(first, "Renamed")
	sendPi(t, first, "/new")
	checkTitle(first, "")
	checkTitle(second, "Amber")
	sendPi(t, first, "/quit")
	awaitPi(t, "shell after Pi exits", func() bool { return first.ToSessionInfo().ForegroundCommand.Phase == termgo.ForegroundCommandIdle })
	sendPi(t, first, "printf ready > shell-ready")
	awaitPi(t, "usable shell", func() bool {
		body, err := os.ReadFile(filepath.Join(project, "shell-ready"))
		return err == nil && string(body) == "ready"
	})
	checkTitle(second, "Amber")
}
