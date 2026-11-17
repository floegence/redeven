package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

func TestPluginFlowerModelSeesProfileAndOnlySelectedMethods(t *testing.T) {
	var requests atomic.Int32
	var sawResult atomic.Bool
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(200)
		flusher := w.(http.Flusher)
		names := extractOpenAIToolNames(body)
		if len(names) == 0 {
			writeDeepSeekIntegrationTextResponse(w, flusher, "title", "Plugin Agent")
			return
		}
		if !slices.Contains(names, "plugin_board_status") || slices.Contains(names, "terminal_exec") || slices.Contains(names, "file_read") || slices.Contains(names, "thread_list") {
			t.Errorf("incorrect tool grants: %v", names)
		}
		raw, _ := json.Marshal(body)
		if !strings.Contains(string(raw), "PROFILE_INSTRUCTION") || !strings.Contains(string(raw), "PLUGIN_SKILL_CONTENT") {
			t.Error("profile or bundled skill absent from model request")
		}
		switch requests.Add(1) {
		case 1:
			writeDeepSeekIntegrationToolCall(w, flusher, "call-request", "board-status", "plugin_board_status", `{}`)
		case 2:
			sawResult.Store(strings.Contains(string(raw), "completed"))
			if !strings.Contains(string(raw), "BOARD_CURRENT_STATE") {
				t.Error("updated business context was absent from the next provider request")
			}
			writeDeepSeekIntegrationTextResponse(w, flusher, "done", "The selected board is ready.")
		default:
			t.Error("unexpected repeated model request")
			writeDeepSeekIntegrationTextResponse(w, flusher, "stop", "Stop.")
		}
	}))
	defer provider.Close()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, false, func(o *Options) {
		o.PluginFlower = store
		o.Config = &config.AIConfig{CurrentModelID: "deepseek/deepseek-flash", Providers: []config.AIProvider{{ID: "deepseek", Name: "DeepSeek", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}}}
		o.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
	})
	defer svc.Close()
	host := &pluginFlowerTestHost{tools: []ToolDef{{Name: "plugin_board_status", Description: "Read the current board status", InputSchema: json.RawMessage(`{"type":"object","properties":{},"required":[],"additionalProperties":false}`), Source: "plugin", Namespace: "board", Visibility: ToolVisibilitySharedReadonly, Capabilities: []ToolCapabilityClass{ToolCapabilityReadonlyLocal}, Presentation: aitools.ToolPresentationSpec{Kind: aitools.ToolPresentationContext, Risk: "read", Renderer: "structured", CallLabelFallback: "Read board", ResultLabelFallback: "Board status", Grouping: aitools.ToolGroupingPolicy{GroupKey: "board"}, SummaryVersion: 1}}}}
	svc.SetPluginFlowerHost(host)
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-board"}
	profile := json.RawMessage(`{"id":"board","instructions":"PROFILE_INSTRUCTION","methods":["board.status"],"host_tools":["terminal_exec"],"skills":[{"name":"board-guide","description":"Board operations","content":"PLUGIN_SKILL_CONTENT"}]}`)
	b, err := store.Bind(t.Context(), owner, "board-alpha", "board", "fp", profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	host.onInvoke = func() error {
		_, err := store.SetContext(t.Context(), owner, b.ID, b.Revision, json.RawMessage(`{"status":"BOARD_CURRENT_STATE"}`))
		return err
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Board")
	if err != nil {
		t.Fatal(err)
	}
	source := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", Effect: capability.EffectExecute, TargetMethod: "agent.conversation.send", Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: map[string]any{"binding_id": b.ID, "conversation_id": c.ID}}}
	observeSource := source
	observeSource.Effect = capability.EffectRead
	observer, err := svc.ObservePluginFlowerEvents(t.Context(), meta, owner, b.ID, c.ID, "", observeSource)
	if err != nil {
		t.Fatal(err)
	}
	defer observer.Close()
	readCtx, stopRead := context.WithTimeout(t.Context(), 15*time.Second)
	defer stopRead()
	baseline, err := observer.Next(readCtx)
	if err != nil || baseline.Kind != "snapshot" || baseline.ConversationID != c.ID {
		t.Fatalf("headless baseline: %+v %v", baseline, err)
	}
	events := make(chan *PluginFlowerEvent, 512)
	eventError := make(chan error, 1)
	go func() {
		defer close(events)
		for {
			event, err := observer.Next(readCtx)
			if err != nil {
				eventError <- err
				return
			}
			select {
			case events <- event:
			case <-readCtx.Done():
				eventError <- readCtx.Err()
				return
			}
			if event.State == "completed" {
				return
			}
		}
	}()
	args := map[string]any{"binding_id": b.ID, "conversation_id": c.ID, "request_id": "read-status", "text": "Read the selected board status", "model_id": "deepseek/deepseek-flash"}
	receipt, err := svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: source}, Arguments: args})
	if err != nil {
		t.Fatal(err)
	}
	if receipt.(PluginFlowerReceipt).State != "accepted" {
		t.Fatalf("receipt: %+v", receipt)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		view, err := svc.threadRuntime.View(ctx, identity.ThreadID(c.ThreadID))
		if err != nil {
			t.Fatal(err)
		}
		if view.Activity == flruntime.ThreadActivityIdle && view.LastOutcome != nil {
			if *view.LastOutcome != flruntime.TurnOutcomeCompleted {
				t.Fatalf("canonical failure: %+v", view.Failure)
			}
			break
		}
		select {
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-ticker.C:
		}
	}
	if requests.Load() != 2 || host.calls.Load() != 1 || !sawResult.Load() {
		t.Fatalf("model=%d method=%d result=%t", requests.Load(), host.calls.Load(), sawResult.Load())
	}
	message, operation := false, false
	cursor := baseline.Cursor
	for event := range events {
		message = message || event.Kind == "message"
		operation = operation || event.Kind == "operation"
		cursor = event.Cursor
	}
	select {
	case err := <-eventError:
		t.Fatal(err)
	default:
	}
	if !message || !operation {
		t.Fatalf("headless semantic events: message=%t operation=%t", message, operation)
	}
	observer.Close()
	reconnected, err := svc.ObservePluginFlowerEvents(readCtx, meta, owner, b.ID, c.ID, cursor, observeSource)
	if err != nil {
		t.Fatal(err)
	}
	defer reconnected.Close()
	reset, err := reconnected.Next(readCtx)
	if err != nil || reset.Kind != "reset" || !strings.Contains(reset.DetailsJSON, "The selected board is ready.") {
		t.Fatalf("headless resume lost authoritative history: %+v %v", reset, err)
	}
	sibling, _, err := svc.OpenPluginConversation(readCtx, meta, owner, b.ID, "sibling", "Sibling")
	if err != nil {
		t.Fatal(err)
	}
	if foreign, err := svc.ObservePluginFlowerEvents(readCtx, meta, owner, b.ID, sibling.ID, cursor, observeSource); err == nil {
		foreign.Close()
		t.Fatal("sibling conversation accepted a foreign cursor")
	}
	// The original request replays its receipt, never the native effect.
	if _, err := svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: source}, Arguments: args}); err != nil {
		t.Fatal(err)
	}
	if host.calls.Load() != 1 {
		t.Fatal("send replay duplicated the native effect")
	}
	if list, err := svc.ListThreads(t.Context(), meta, 50, ""); err != nil || len(list.Threads) != 0 {
		t.Fatalf("ordinary history leaked plugin model work: %+v %v", list, err)
	}
}
