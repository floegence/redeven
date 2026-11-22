package ai

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/config"
)

func TestScratchWorkingDirectoryExecutionRestartAndFork(t *testing.T) {
	t.Run("cleared", func(t *testing.T) { testWorkingDirectoryExecutionRestartAndFork(t, false) })
	t.Run("selected", func(t *testing.T) { testWorkingDirectoryExecutionRestartAndFork(t, true) })
}

func testWorkingDirectoryExecutionRestartAndFork(t *testing.T, selected bool) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	if err := os.Mkdir(home, 0700); err != nil {
		t.Fatal(err)
	}
	home, _ = filepath.EvalSymlinks(home)
	var calls atomic.Int32
	var expectedCwd atomic.Value
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body struct {
			Input json.RawMessage   `json:"input"`
			Tools []json.RawMessage `json:"tools"`
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flush := w.(http.Flusher)
		if len(body.Tools) == 0 {
			writeAskUserIntegrationTextResponse(w, flush, "title", "Scratch test")
			return
		}
		if calls.Add(1) == 1 {
			if !strings.Contains(string(body.Input), "Working directory: "+expectedCwd.Load().(string)) || !strings.Contains(string(body.Input), "FLOWER_SCRATCH_DIR") {
				t.Error("provider did not receive effective working directory and scratch")
			}
			command := `test "$PWD" = "$FLOWER_SCRATCH_DIR" && test -z "${FLOWER_STAGING_DIR+x}" && printf scratch-cwd-confirmed > relative.txt && cat relative.txt`
			if selected {
				command = `test "$PWD" != "$FLOWER_SCRATCH_DIR" && printf intermediate > "$FLOWER_SCRATCH_DIR/notes.txt" && printf scratch-cwd-confirmed > relative.txt && cat relative.txt`
			}
			args, _ := json.Marshal(map[string]any{"command": command, "description": "Verify scratch working directory", "yield_ms": 5000})
			item := map[string]any{"type": "function_call", "id": "scratch-shell", "call_id": "scratch-shell", "name": "terminal_exec", "arguments": string(args)}
			writeOpenAISSEJSON(w, flush, map[string]any{"type": "response.output_item.added", "output_index": 0, "item": item})
			writeOpenAISSEJSON(w, flush, map[string]any{"type": "response.output_item.done", "output_index": 0, "item": item})
			writeAskUserIntegrationCompletedResponse(w, flush, "scratch-shell")
			return
		}
		if !strings.Contains(string(body.Input), `\"output\":\"scratch-cwd-confirmed`) && !strings.Contains(string(body.Input), `\\\"output\\\":\\\"scratch-cwd-confirmed`) {
			t.Error("confirmed terminal output did not reach provider")
		}
		writeAskUserIntegrationTextResponse(w, flush, "done", "Scratch execution confirmed.")
	}))
	defer provider.Close()
	open := func() *Service {
		svc, err := NewService(Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: filepath.Join(root, "state"), AgentHomeDir: home, Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{ID: "openai", Type: "openai", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}}}}}, ResolveProviderAPIKey: func(string) (string, bool, error) { return "sk-test", true, nil }})
		if err != nil {
			t.Fatal(err)
		}
		svc.skillManager.userHome = home
		return svc
	}
	svc := open()
	defer func() { _ = svc.Close() }()
	meta := testSendTurnMeta()
	revision := int64(0)
	if _, err := svc.PatchConversationPreferences(t.Context(), meta, ConversationPreferencePatch{ExpectedRevision: &revision, WorkingDir: &home}); err != nil {
		t.Fatal(err)
	}
	inherited, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "inherit-project"})
	if err != nil || inherited.ProjectDir != home || inherited.WorkingDir != home {
		t.Fatalf("omitted directory did not inherit: %+v %v", inherited, err)
	}
	choice := ""
	if selected {
		choice = home
	}
	thread, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "scratch-thread", WorkingDir: &choice, PermissionType: config.AIPermissionFullAccess})
	if err != nil || thread.WorkingDir == "" || thread.ProjectDir != choice || selected && thread.WorkingDir != choice {
		t.Fatalf("incorrect directory selection: %+v %v", thread, err)
	}
	expectedCwd.Store(thread.WorkingDir)
	terminal, err := runTypedTurnForTest(t, t.Context(), svc, meta, "scratch-execute", RunStartRequest{ThreadID: thread.ThreadID, Model: thread.ModelID, Input: RunInput{Text: "Verify the working directory and write a relative file."}, Options: RunOptions{PermissionType: config.AIPermissionFullAccess}})
	if err != nil || terminal.Failure != nil || calls.Load() != 2 {
		t.Fatalf("execution: %+v %v calls=%d", terminal, err, calls.Load())
	}
	path := filepath.Join(thread.WorkingDir, "relative.txt")
	if content, err := os.ReadFile(path); err != nil || string(content) != "scratch-cwd-confirmed" {
		t.Fatalf("relative write: %s %v", content, err)
	}
	expectedEntries := 0
	if selected {
		expectedEntries = 1
	}
	if entries, err := os.ReadDir(home); err != nil || len(entries) != expectedEntries {
		t.Fatalf("unexpected project contents: %v %v", entries, err)
	}
	revision = 1
	if _, err := svc.PatchConversationPreferences(t.Context(), meta, ConversationPreferencePatch{ExpectedRevision: &revision, WorkingDir: new("")}); err != nil {
		t.Fatal(err)
	}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	svc = open()
	preferences, err := svc.GetConversationPreferences(t.Context(), meta)
	if err != nil || preferences.WorkingDir != "" {
		t.Fatalf("clear lost on restart: %+v %v", preferences, err)
	}
	view, err := svc.GetFlowerThreadDetail(t.Context(), meta, thread.ThreadID)
	if err != nil || view.Thread.WorkingDir != thread.WorkingDir || view.Thread.WorkingDir == "" || !strings.Contains(ollamaTaskText(view.Current), "Scratch execution confirmed.") {
		t.Fatalf("restart view: %+v %v", view, err)
	}
	fork, err := svc.ForkThread(t.Context(), meta, thread.ThreadID, "Scratch fork")
	if err != nil || fork.WorkingDir == "" || (fork.WorkingDir == thread.WorkingDir) != selected {
		t.Fatalf("fork: %+v %v", fork, err)
	}
	copied := filepath.Join(fork.WorkingDir, "relative.txt")
	expectedContent := "scratch-cwd-confirmed"
	if selected {
		forkScratch, err := svc.threadWorkspacePath(fork.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		copied = filepath.Join(forkScratch, "notes.txt")
		expectedContent = "intermediate"
	}
	if content, err := os.ReadFile(copied); err != nil || string(content) != expectedContent {
		t.Fatalf("fork content: %s %v", content, err)
	}
	if err := svc.CleanTaskFiles(t.Context(), meta, fork.ThreadID); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("fork cleanup affected source: %v", err)
	}
	if _, err := os.Stat(copied); !os.IsNotExist(err) {
		t.Fatalf("fork cleanup retained relative file: %v", err)
	}
}
