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

func TestFlowerProviderSurfacePreservesOutputCapabilitiesWithoutDeliveryWorkflow(t *testing.T) {
	root := canonicalTempDir(t)
	work := filepath.Join(root, "workspace")
	if err := os.Mkdir(work, 0700); err != nil {
		t.Fatal(err)
	}
	var requests atomic.Int32
	checkContains := func(text, value string) {
		if !strings.Contains(text, value) {
			t.Errorf("provider-visible capability or fact missing: %q", value)
		}
	}
	checkAbsent := func(text, value string) {
		if strings.Contains(text, value) {
			t.Errorf("provider-visible delivery workflow retained: %q", value)
		}
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body struct {
			Instructions string          `json:"instructions"`
			Input        json.RawMessage `json:"input"`
			Tools        []struct {
				Name        string `json:"name"`
				Description string `json:"description"`
			} `json:"tools"`
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		if len(body.Tools) == 0 {
			writeAskUserIntegrationTextResponse(w, flusher, "output_title", "Analysis")
			return
		}
		requests.Add(1)
		checkContains(body.Instructions, "html preview")
		checkAbsent(body.Instructions, "Save final deliverables")
		checkAbsent(string(body.Input), "Final deliverables:")
		checkAbsent(string(body.Input), "FLOWER_STAGING_DIR")
		checkAbsent(string(body.Input), "Task staging directory:")
		for _, irrelevant := range []string{"AI runtime host", "user-selected device", "Runtime endpoint ID:", "Selecting a computer target"} {
			if strings.Contains(body.Instructions+string(body.Input), irrelevant) {
				t.Errorf("ordinary request contains device-location guidance: %q", irrelevant)
			}
			for _, tool := range body.Tools {
				if strings.Contains(tool.Description, irrelevant) {
					t.Errorf("%s introduces device-location guidance: %q", tool.Name, irrelevant)
				}
			}
		}
		for _, fact := range []string{work, "FLOWER_SCRATCH_DIR", "retained across turns", "task-file cleanup"} {
			checkContains(string(body.Input), fact)
		}
		tools := map[string]string{}
		for _, tool := range body.Tools {
			tools[tool.Name] = tool.Description
		}
		for _, name := range []string{"file_read", "file_write", "file_apply_patch", "file_present", "attachment_materialize"} {
			if tools[name] == "" {
				t.Errorf("output capability removed: %s", name)
			}
		}
		checkContains(tools["file_present"], "task file list")
		checkAbsent(tools["attachment_materialize"], "Save final deliverables")
		writeAskUserIntegrationTextResponse(w, flusher, "output_answer", "The supplied values total 47.")
	}))
	defer server.Close()
	svc, err := NewService(Options{
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: filepath.Join(root, "state"), AgentHomeDir: work, Shell: "/bin/sh",
		Config:                &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{ID: "openai", Name: "OpenAI", Type: "openai", BaseURL: server.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}}}}},
		ResolveProviderAPIKey: func(string) (string, bool, error) { return "sk-test", true, nil },
	})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	svc.skillManager.userHome = work
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Analysis", "openai/gpt-5-mini", config.AIPermissionFullAccess, work)
	if err != nil {
		t.Fatal(err)
	}
	terminal, err := runTypedTurnForTest(t, t.Context(), svc, meta, "output-analysis", RunStartRequest{
		ThreadID: thread.ThreadID, Model: "openai/gpt-5-mini", Input: RunInput{Text: "Analyze the supplied values: 12, 30, 5."}, Options: RunOptions{PermissionType: config.AIPermissionFullAccess},
	})
	if err != nil || terminal.Failure != nil || requests.Load() != 1 {
		t.Fatalf("provider boundary failed: requests=%d failure=%+v err=%v", requests.Load(), terminal.Failure, err)
	}
	files, err := svc.GetTaskFiles(t.Context(), meta, thread.ThreadID, "")
	if err != nil || len(files.Files) != 0 || files.WorkingFiles != 0 {
		t.Fatalf("text completion introduced file output: %+v %v", files, err)
	}
	entries, err := os.ReadDir(work)
	if err != nil || len(entries) != 0 {
		t.Fatalf("text completion mutated workspace: %+v %v", entries, err)
	}
	view, err := svc.GetFlowerThreadDetail(t.Context(), meta, thread.ThreadID)
	if err != nil || !strings.Contains(ollamaTaskText(view.Current), "47") {
		t.Fatalf("answer missing from user-visible thread: %v", err)
	}
}
