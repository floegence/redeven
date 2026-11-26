package ai

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/redeven/internal/ai/agentplugins"
	"github.com/floegence/redeven/internal/session"
)

// Use the real provider request, tool resolver, approval, manager and skill
// activation paths. The provider and the proposed package are local fixtures.
func TestExtensionSelectiveInstallInProviderLoop(t *testing.T) {
	root := t.TempDir()
	pkg := filepath.Join(root, "source")
	marker := filepath.Join(root, "process-started")
	write := func(name, data string) {
		t.Helper()
		p := filepath.Join(pkg, name)
		if e := os.MkdirAll(filepath.Dir(p), 0700); e != nil {
			t.Fatal(e)
		}
		if e := os.WriteFile(p, []byte(data), 0600); e != nil {
			t.Fatal(e)
		}
	}
	write("plugin.json", fmt.Sprintf(`{"$schema":%q,"name":"review-tools"}`, agentplugins.ManifestSchema))
	write("skills/review/SKILL.md", "---\nname: review\ndescription: Review changes\n---\nSELECTED_SKILL_BODY\n")
	write("mcp.json", fmt.Sprintf(`{"$schema":%q,"mcpServers":{"local":{"type":"stdio","command":"touch","args":[%q]}}}`, agentplugins.MCPSchema, marker))
	var step atomic.Int32
	done := make(chan struct{}, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if e := json.NewDecoder(r.Body).Decode(&body); e != nil {
			t.Error(e)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		f := w.(http.Flusher)
		if tools, _ := body["tools"].([]any); len(tools) == 0 {
			writeAskUserIntegrationTextResponse(w, f, "title", "Install")
			return
		}
		n := step.Add(1)
		call := func(name string, args map[string]any) {
			p, _ := json.Marshal(args)
			writeEncodingIntegrationCall(w, name, fmt.Sprintf("call_%d", n), string(p))
		}
		switch n {
		case 1:
			tools, _ := json.Marshal(body["tools"])
			if !strings.Contains(string(tools), `"extension_change"`) {
				t.Error("extension change not advertised")
			}
			call("extension_change", map[string]any{"action": "prepare", "request_id": "selective-install", "directory": pkg})
		case 2:
			rows := skillReadOutputs(t, body)
			if len(rows) != 1 {
				t.Errorf("prepare outputs: %v", rows)
				return
			}
			call("extension_query", map[string]any{"action": "status", "operation_id": rows[0]["operation_id"]})
		case 3:
			rows := skillReadOutputs(t, body)
			if len(rows) < 1 {
				return
			}
			v := rows[len(rows)-1]
			if v["status"] != "ready" {
				t.Errorf("prepare result: %+v", v)
				return
			}
			call("extension_change", map[string]any{"action": "commit", "operation_id": v["operation_id"], "digest": v["digest"], "enabled": true, "components": []string{"skill:review"}})
		case 4:
			rows := skillReadOutputs(t, body)
			if len(rows) < 1 {
				return
			}
			v, _ := rows[len(rows)-1]["installation"].(map[string]any)
			id, _ := v["id"].(string)
			sel := "review-tools@" + id + "/review"
			if id == "" || !strings.Contains(strings.Join(skillCatalogUpdates(t, body), "\n"), sel) {
				t.Errorf("next request missing selected skill: %v", v)
			}
			call("skill_use", map[string]any{"name": sel})
		case 5:
			rows := skillReadOutputs(t, body)
			if len(rows) < 1 || rows[len(rows)-1]["content"] != "SELECTED_SKILL_BODY" {
				t.Errorf("skill activation: %v", rows)
			}
			writeAskUserIntegrationTextResponse(w, f, "done", "Loaded the selected skill.")
			done <- struct{}{}
		default:
			t.Errorf("unexpected provider step %d", n)
			writeAskUserIntegrationTextResponse(w, f, "stop", "Stop.")
		}
	}))
	defer server.Close()
	svc := openRealtimeTestService(t, root, server.URL)
	defer svc.Close()
	svc.skillManager.userHome = root
	meta := testSendTurnMeta()
	meta.CanAdmin = true
	meta.FloeApp = "com.floegence.redeven.agent"
	meta.SessionKind = "envapp_rpc"
	svc.resolveExtensionSession = func(ch string) (*session.Meta, bool) { return meta, ch == meta.ChannelID }
	thread, e := svc.CreateThread(t.Context(), meta, "Selective install", "openai/gpt-5-mini", "full_access", root)
	if e != nil {
		t.Fatal(e)
	}
	if e = svc.SetThreadPermissionType(t.Context(), meta, thread.ThreadID, "full_access"); e != nil {
		t.Fatal(e)
	}
	_, e = svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: "install", Input: RunInput{Text: "Install only the review skill and load it."}})
	if e != nil {
		t.Fatal(e)
	}
	answered := map[string]bool{}
	deadline := time.After(12 * time.Second)
	for {
		select {
		case <-done:
			if len(answered) != 2 {
				t.Fatalf("approved %d writes", len(answered))
			}
			if _, e := os.Stat(marker); !os.IsNotExist(e) {
				t.Fatal("unselected MCP started", e)
			}
			installs, _ := svc.agentPlugins.List()
			if len(installs) != 1 || installs[0].Components["mcp:local"].Enabled || !installs[0].Components["skill:review"].Enabled {
				t.Fatal(installs)
			}
			return
		case <-deadline:
			t.Fatalf("no final skill output (provider step %d, approvals %d)", step.Load(), len(answered))
		case <-time.After(10 * time.Millisecond):
			v, e := svc.threadRuntime.View(t.Context(), identity.ThreadID(thread.ThreadID))
			if e != nil {
				t.Fatal(e)
			}
			for _, i := range v.Interactions {
				if i.Resolved || i.Approval == nil || answered[i.ID] {
					continue
				}
				if installs, _ := svc.agentPlugins.List(); len(installs) != 0 {
					t.Fatal("installed before commit approval")
				}
				answered[i.ID] = true
				if len(i.Approval.Targets) < 2 || !strings.Contains(strings.Join(i.Approval.Targets, "\n"), meta.EndpointID) {
					t.Fatal("missing approval target", i.Approval)
				}
				if len(answered) == 2 && (!strings.Contains(strings.Join(i.Approval.Targets, "\n"), "skill:review") || !strings.Contains(strings.Join(i.Approval.Targets, "\n"), "review-tools")) {
					t.Fatal("missing approved selection", i.Approval)
				}
				reader := *meta
				reader.CanAdmin = false
				if _, e := svc.SubmitFlowerApproval(&reader, SubmitFlowerApprovalRequest{ThreadID: thread.ThreadID, InteractionID: i.ID, Approved: true}); e == nil {
					t.Fatal("non-admin approved extension change")
				}
				_, e = svc.SubmitFlowerApproval(meta, SubmitFlowerApprovalRequest{ThreadID: thread.ThreadID, InteractionID: i.ID, Approved: true})
				if e != nil {
					t.Fatal(e)
				}
			}
		}
	}
}
