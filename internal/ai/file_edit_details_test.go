package ai

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"unicode/utf8"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

func TestFileEditDetailsSurviveRedactionHistoryAndRestart(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "settings.go")
	body := "token=x\n" + strings.Repeat("a", 9000) + "\n"
	patch := "*** Begin Patch\n*** Update File: " + path + "\n@@\n-" + strings.Repeat("a", 9000) + "\n+token=x\n+" + strings.Repeat("b", 9000) + "\n*** Add File: " + filepath.Join(root, "notes.txt") + "\n+confirmed\n*** End Patch"
	calls := []struct {
		name, id string
		args     map[string]any
	}{
		{"file_write", "write", map[string]any{"file_path": path, "content": body}},
		{"file_apply_patch", "patch", map[string]any{"input": patch}},
	}
	var requests atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var input map[string]any
		if err := json.NewDecoder(req.Body).Decode(&input); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if defs, _ := input["tools"].([]any); len(defs) > 0 {
			n := int(requests.Add(1))
			if n <= len(calls) {
				call := calls[n-1]
				args, _ := json.Marshal(call.args)
				writeEncodingIntegrationCall(w, call.name, call.id, string(args))
				return
			}
			result := localFeedbackWireResult(t, input, "patch")
			data, _ := result["data"].(map[string]any)
			if result["status"] != "success" || data["mutations"] != nil {
				t.Error("model confirmation lost its compact result contract")
			}
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Updated files.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, nil)
	opts.AgentHomeDir = root
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = svc.Close() }()
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Edit details", "openai/gpt-5-mini", config.AIPermissionFullAccess, root)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: "edit", Input: RunInput{Text: "Update the requested files."}}); err != nil {
		t.Fatal(err)
	}
	final := waitForAskUserIntegrationThread(t, svc, meta, thread.ThreadID, func(v *ThreadView) bool { return v.RunStatus == "success" || v.RunStatus == "failed" })
	if final.RunStatus != "success" {
		t.Fatalf("edit failed: %s", final.RunStatus)
	}
	fork, err := svc.ForkThreadWithOptions(t.Context(), meta, thread.ThreadID, ForkThreadRequest{ClientRequestID: "edit-fork", Title: "Edit history"})
	if err != nil {
		t.Fatal(err)
	}
	for _, restart := range []bool{false, true} {
		if restart {
			if err := svc.Close(); err != nil {
				t.Fatal(err)
			}
			svc, err = NewService(opts)
			if err != nil {
				t.Fatal(err)
			}
		}
		for _, threadID := range []string{thread.ThreadID, fork.ThreadID} {
			page, err := svc.GetFlowerHistoryPage(t.Context(), meta, threadID, flruntime.ThreadItemPageInput{Limit: 50})
			if err != nil {
				t.Fatal(err)
			}
			found := 0
			for _, item := range page.Items {
				if item.Activity == nil || item.Activity.ToolID != "write" && item.Activity.ToolID != "patch" {
					continue
				}
				found++
				if item.ActivitySummary == nil {
					t.Fatal("missing canonical edit summary")
				}
				paths := []string{"/payload"}
				if item.Activity.ToolID == "patch" {
					paths = []string{"/payload/mutations/0", "/payload/mutations/1"}
					hasMutations := false
					for _, field := range item.ActivitySummary.Fields {
						hasMutations = hasMutations || field.Path == "/payload/mutations" && field.Count == 2
					}
					if !hasMutations {
						t.Fatal("summary lost the editable files collection")
					}
				}
				for i, path := range paths {
					value, err := svc.GetFlowerActivityValue(t.Context(), meta, threadID, flruntime.ThreadActivityValueInput{ItemID: item.ID, Path: path, MaximumBytes: 192 << 10, MaximumNodes: 256})
					if err != nil {
						t.Fatal(err)
					}
					var detail struct {
						DisplayName string `json:"display_name"`
						Diff        string `json:"unified_diff"`
						Truncated   bool   `json:"truncated"`
					}
					if err := json.Unmarshal(value.Value, &detail); err != nil {
						t.Fatal(err)
					}
					wantName := []string{"settings.go", "notes.txt"}[i]
					if detail.DisplayName != wantName || detail.Diff == "" || utf8.RuneCountInString(detail.Diff) > 8000 || i == 0 && !detail.Truncated {
						t.Fatalf("edit details missing after restart=%v: name=%q bytes=%d truncated=%v", restart, detail.DisplayName, len(detail.Diff), detail.Truncated)
					}
					if item.Activity.ToolID == "write" && !strings.Contains(detail.Diff, "token=[REDACTED]") {
						t.Fatal("credential protection missing")
					}
				}
			}
			if found != 2 {
				t.Fatalf("edit records=%d", found)
			}
		}
	}
	if requests.Load() != 3 {
		t.Fatal("history or restart replayed a tool")
	}
}
