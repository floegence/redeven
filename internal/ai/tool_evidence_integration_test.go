package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

// Exercise the advertised tools through Service dispatch and the next provider
// request. Calling execThreadQueryTool directly would miss routing failures.
func TestToolEvidenceAtProviderBoundary(t *testing.T) {
	for _, mode := range []string{"retained_search", "retained_search_with_intent", "running_process"} {
		t.Run(mode, func(t *testing.T) {
			workspace := t.TempDir()
			const needle = "MIDDLE-EVIDENCE-世界"
			const commandIntent = "Read evidence fixture"
			const readIntent = "Check the match in source.txt"
			source := strings.Repeat("prefix ", 3000) + needle + strings.Repeat(" suffix", 3000)
			if err := os.WriteFile(filepath.Join(workspace, "source.txt"), []byte(source), 0600); err != nil {
				t.Fatal(err)
			}
			var requests atomic.Int32
			var verified atomic.Bool
			var providerMu sync.Mutex
			var outputRef, processID, lastCall string
			var collected strings.Builder
			provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				var body map[string]any
				if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
					t.Error(err)
					return
				}
				w.Header().Set("Content-Type", "text/event-stream")
				finish := func() { writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Evidence received.") }
				if defs, _ := body["tools"].([]any); len(defs) == 0 {
					finish() // Title generation is not part of the tool loop.
					return
				}
				providerMu.Lock()
				defer providerMu.Unlock()
				n := requests.Add(1)
				call := func(name string, args map[string]any) {
					lastCall = fmt.Sprintf("evidence-%d", n)
					raw, _ := json.Marshal(args)
					writeEncodingIntegrationCall(w, name, lastCall, string(raw))
				}
				if n == 1 {
					for _, name := range []string{"command_run", "command_read_output", "tool_output_search", "content_read"} {
						if !slices.Contains(extractOpenAIToolNames(body), name) {
							t.Errorf("tool is not advertised: %s", name)
						}
					}
					command, yield := "cat source.txt", 30000
					if mode == "running_process" {
						// Only the next model request releases the process, so its initial
						// running state is deterministic regardless of machine speed.
						command, yield = "while [ ! -f release ]; do sleep 0.01; done; printf 'OBSERVED-7319'", 100
					}
					call("command_run", map[string]any{"command": command, "cwd": workspace, "description": commandIntent, "yield_ms": yield})
					return
				}
				payload := localFeedbackWireResult(t, body, lastCall)
				if payload["status"] != "success" {
					t.Errorf("advertised tool failed at provider boundary: %#v", payload)
					finish()
					return
				}
				data, _ := payload["data"].(map[string]any)
				if mode == "running_process" {
					if n == 2 {
						processID, _ = data["process_id"].(string)
						if processID == "" || data["status"] != "running" || data["completed"] != false || !strings.Contains(anyToString(payload["details"]), "still running") {
							t.Errorf("running process has misleading invocation result: %#v", payload)
						}
						if err := os.WriteFile(filepath.Join(workspace, "release"), nil, 0600); err != nil {
							t.Error(err)
						}
					}
					collected.WriteString(anyToString(data["output"]))
					if data["completed"] == true {
						if data["status"] != "success" || data["exit_code"] != float64(0) || collected.String() != "OBSERVED-7319" || !strings.Contains(anyToString(payload["details"]), "exited") {
							t.Errorf("completion or incremental evidence lost: %#v output=%q", payload, collected.String())
						}
						verified.Store(true)
						finish()
						return
					}
					if n > 12 {
						t.Error("terminal did not settle")
						finish()
						return
					}
					call("command_read_output", map[string]any{"process_id": processID, "after_seq": data["last_seq"]})
					return
				}
				switch n {
				case 2:
					outputRef, _ = data["output_ref"].(string)
					if !strings.HasPrefix(outputRef, "output:v1:") || data["completed"] != true || data["preview_omitted"] != true || strings.Contains(anyToString(data["output"]), needle) {
						t.Errorf("fixture did not retain unseen middle: %#v", data)
					}
					call("tool_output_search", map[string]any{"ref": outputRef, "literal": needle})
				case 3:
					matches, _ := data["matches"].([]any)
					if len(matches) != 1 {
						t.Errorf("retained search did not find the evidence: %#v", data)
						finish()
						return
					}
					match := matches[0].(map[string]any)
					read := match["read"].(map[string]any)
					if mode == "retained_search_with_intent" {
						read["description"] = readIntent
					}
					call("content_read", read)
				case 4:
					if !strings.Contains(anyToString(data["text"]), needle) || data["next_read"] != nil {
						t.Errorf("source read differs from matched evidence: %#v", data)
					}
					verified.Store(true)
					finish()
				default:
					t.Errorf("unexpected provider request %d", n)
					finish()
				}
			}))
			defer provider.Close()
			opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
			svc, err := NewService(opts)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = svc.Close() }()
			ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
			defer cancel()
			meta := testSendTurnMeta()
			thread, err := svc.CreateThread(ctx, meta, "Tool evidence", "openai/gpt-5-mini", config.AIPermissionFullAccess, workspace)
			if err != nil {
				t.Fatal(err)
			}
			_, err = svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: "evidence", Input: RunInput{Text: "Read the requested evidence."}, Options: RunOptions{ToolAllowlist: []string{"command_run", "command_read_output", "tool_output_search", "content_read"}, PermissionType: config.AIPermissionFullAccess, MaxOutputTokens: 4096}})
			if err != nil {
				t.Fatal(err)
			}
			for {
				view, err := svc.threadRuntime.View(ctx, identity.ThreadID(thread.ThreadID))
				if err != nil {
					t.Fatal(err)
				}
				if view.Failure != nil {
					t.Fatalf("tool loop failed: %+v", view.Failure)
				}
				if view.Activity == flruntime.ThreadActivityIdle && view.LastOutcome != nil {
					if !verified.Load() || *view.LastOutcome != flruntime.TurnOutcomeCompleted {
						t.Fatal("tool loop ended without reading the evidence")
					}
					if mode == "running_process" {
						return
					}
					want := commandIntent
					if mode == "retained_search_with_intent" {
						want = readIntent
					}
					index := slices.IndexFunc(view.Items, func(item flruntime.ThreadItem) bool {
						return item.Activity != nil && item.Activity.ToolName == "content_read"
					})
					if index < 0 {
						t.Fatal("missing saved read Activity")
					}
					item := view.Items[index]
					activity := publicActivityItem(*item.Activity)
					public, err := json.Marshal(activity)
					if err != nil || activity.Presentation == nil || activity.Presentation.Label != want || !strings.Contains(string(public), "read_command_output") || strings.Contains(string(public), needle) || strings.Contains(string(public), "output:v1:") {
						t.Fatalf("unexpected saved read Activity: %s %v", public, err)
					}
					preview, err := svc.ReadFlowerToolPreview(ctx, meta, FlowerToolPreviewRequest{
						ThreadID: thread.ThreadID, TurnID: item.TurnID.String(), RunID: item.RunID.String(), ToolCallID: activity.ToolID,
					})
					if err != nil || len(preview.Inputs) != 1 || preview.Inputs[0].Title != "source_command" || preview.Inputs[0].Content != "cat source.txt" ||
						len(preview.Rows) != 1 || preview.Rows[0].Title != "" || !strings.Contains(preview.Rows[0].Content, needle) {
						t.Fatalf("missing source or saved page: %+v %v", preview, err)
					}
					return
				}
				select {
				case <-ctx.Done():
					t.Fatal(ctx.Err())
				case <-time.After(10 * time.Millisecond):
				}
			}
		})
	}
}
