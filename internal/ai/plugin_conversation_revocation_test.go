package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

func TestPluginFlowerRevocationCancelsInFlightProvider(t *testing.T) {
	testPluginFlowerProviderCancellation(t, "revoke")
}

func TestPluginFlowerExpiryCancelsInFlightProviderWithoutAnotherAction(t *testing.T) {
	testPluginFlowerProviderCancellation(t, "expire")
}

func TestBoundPluginStopCancelsOnlyAfterAuthorizedCommand(t *testing.T) {
	testPluginFlowerProviderCancellation(t, "stop")
}

func testPluginFlowerProviderCancellation(t *testing.T, mode string) {
	t.Helper()
	expiry := mode == "expire"
	started, cancelled := make(chan struct{}, 1), make(chan struct{}, 1)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if json.NewDecoder(r.Body).Decode(&body) != nil {
			http.Error(w, "invalid", 400)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(200)
		f := w.(http.Flusher)
		if len(extractOpenAIToolNames(body)) == 0 {
			writeDeepSeekIntegrationTextResponse(w, f, "title", "Document")
			return
		}
		_, _ = w.Write([]byte("data: {\"id\":\"provider\",\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"Working\"}}]}\n\n"))
		f.Flush()
		select {
		case started <- struct{}{}:
		default:
		}
		<-r.Context().Done()
		select {
		case cancelled <- struct{}{}:
		default:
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
		o.Config = &config.AIConfig{CurrentModelID: "deepseek/deepseek-flash", Providers: []config.AIProvider{{ID: "deepseek", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}}}
		o.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
	})
	defer svc.Close()
	host := &pluginFlowerTestHost{tools: []ToolDef{{Name: "plugin_document_read", Source: "plugin", InputSchema: json.RawMessage(`{"type":"object","properties":{},"additionalProperties":false}`), Visibility: ToolVisibilitySharedReadonly, Capabilities: []ToolCapabilityClass{ToolCapabilityReadonlyLocal}, Presentation: aitools.ToolPresentationSpec{Kind: aitools.ToolPresentationContext, Risk: "read", Renderer: "structured", CallLabelFallback: "Read", ResultLabelFallback: "Read", Grouping: aitools.ToolGroupingPolicy{GroupKey: "document"}, SummaryVersion: 1}}}}
	svc.SetPluginFlowerHost(host)
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "installation"}
	b, err := store.Bind(t.Context(), owner, "document", "assistant", "fp", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":["document.read"]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Main")
	if err != nil {
		t.Fatal(err)
	}
	source := capability.ExecutionBinding{InvocationID: "send", PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", Effect: capability.EffectExecute, TargetMethod: "agent.conversation.send", Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: map[string]any{"binding_id": b.ID, "conversation_id": c.ID}}}
	if expiry {
		source.Quota.ExpiresAt = time.Now().UTC().Add(1500 * time.Millisecond)
	}
	_, err = svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: source}, Arguments: map[string]any{"binding_id": b.ID, "conversation_id": c.ID, "request_id": "start", "text": "Work on the document", "model_id": "deepseek/deepseek-flash"}})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	if err := svc.RevalidatePluginFlowerExecutions(ctx, "other-installation"); err != nil {
		t.Fatal(err)
	}
	if err := svc.RevalidatePluginFlowerExecutions(ctx, owner.Installation); err != nil {
		t.Fatal(err)
	}
	select {
	case <-cancelled:
		t.Fatal("valid execution was cancelled")
	default:
	}
	if mode == "stop" {
		scoped, _, err := svc.pluginConversationContext(ctx, meta, owner, b.ID)
		if err != nil {
			t.Fatal(err)
		}
		scope, err := svc.flowerStopScope(scoped, meta, identity.ThreadID(c.ThreadID))
		if err != nil || scope == nil || scope.Snapshot == nil || len(scope.Snapshot.Targets) != 1 {
			t.Fatalf("plugin scope: %+v %v", scope, err)
		}
		snap := scope.Snapshot
		click := StopThreadRequest{Subtree: snap, ClientRequestID: "stop-click"}
		if ordinary, err := svc.flowerStopScope(ctx, meta, snap.ThreadID); err != nil || ordinary.Snapshot != nil {
			t.Fatalf("ordinary projection leaked %v %v", ordinary, err)
		}
		if _, err := svc.StopThread(ctx, meta, c.ThreadID, click); !errors.Is(err, pluginflower.ErrUnavailable) {
			t.Fatalf("ordinary stop: %v", err)
		}
		raw, err := json.Marshal(pluginThreadInput[StopThreadRequest]{ThreadID: c.ThreadID, Input: click})
		if err != nil {
			t.Fatal(err)
		}
		cmd := source
		cmd.InvocationID = "stop"
		cmd.TargetMethod = "agent.conversation.client.execute"
		invoke := func() (json.RawMessage, error) {
			return svc.PluginFlowerClient(ctx, meta, owner, b.ID, cmd, PluginFlowerClientProtocol, "execute", "turn.stop", raw)
		}
		host.revoked.Store(true)
		if out, err := invoke(); err == nil || len(out) != 0 {
			t.Fatalf("revoked command: %s %v", out, err)
		}
		host.revoked.Store(false)
		select {
		case <-cancelled:
			t.Fatal("denied stop cancelled the provider")
		default:
		}
		out, err := invoke()
		if err != nil {
			t.Fatal(err)
		}
		var receipt StopThreadResponse
		if err := json.Unmarshal(out, &receipt); err != nil || !receipt.OK || receipt.Status != "stopping" || receipt.Result == nil || len(receipt.Result.Admitted) != 1 || receipt.Result.Admitted[0] != snap.Targets[0] {
			t.Fatalf("plugin receipt: %s %v", out, err)
		}
	} else if !expiry {
		host.revoked.Store(true)
		if err := svc.RevalidatePluginFlowerExecutions(ctx, owner.Installation); err != nil {
			t.Fatal(err)
		}
	}
	select {
	case <-cancelled:
	case <-ctx.Done():
		t.Fatal("revocation did not cancel the current provider")
	}
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		view, err := svc.threadRuntime.View(ctx, identity.ThreadID(c.ThreadID))
		if err != nil {
			t.Fatal(err)
		}
		if view.Activity == flruntime.ThreadActivityIdle && view.LastOutcome != nil {
			if *view.LastOutcome != flruntime.TurnOutcomeCancelled {
				t.Fatalf("revocation outcome: %+v", view)
			}
			break
		}
		select {
		case <-ticker.C:
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	if list, err := svc.ListThreads(ctx, meta, 50, ""); err != nil || len(list.Threads) != 0 {
		t.Fatalf("revoked history leaked into ordinary Flower: %+v %v", list, err)
	}
	host.revoked.Store(false)
	reopened, _, err := svc.OpenPluginConversation(ctx, meta, owner, b.ID, "main", "")
	if err != nil || reopened.ID != c.ID {
		t.Fatalf("revalidation lost feature history: %+v %v", reopened, err)
	}
	if expiry {
		for {
			svc.mu.Lock()
			remaining := len(svc.pluginExecutionWatches)
			svc.mu.Unlock()
			if remaining == 0 {
				break
			}
			select {
			case <-ticker.C:
			case <-ctx.Done():
				t.Fatal("completed source retained an expiry watch")
			}
		}
	}
}

func TestPluginFlowerRevocationClosesIdleObservers(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	host := &pluginFlowerTestHost{}
	svc.SetPluginFlowerHost(host)
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "installation"}
	b, err := store.Bind(t.Context(), owner, "document", "assistant", "fp", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err = svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Main"); err != nil {
		t.Fatal(err)
	}
	source := capability.ExecutionBinding{InvocationID: "observe", PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", Effect: capability.EffectRead, TargetMethod: "agent.conversation.client.observe", Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: map[string]any{"binding_id": b.ID}}}
	sub, err := svc.ObservePluginFlowerClient(t.Context(), meta, owner, b.ID, source)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	for {
		frame, err := sub.Next(ctx)
		if err != nil {
			t.Fatal(err)
		}
		var envelope FlowerLiveStreamEnvelope
		if json.Unmarshal(frame.Data, &envelope) != nil {
			t.Fatal("invalid baseline")
		}
		if envelope.BaselineComplete != nil && *envelope.BaselineComplete {
			break
		}
	}
	done := make(chan error, 1)
	go func() { _, err := sub.Next(ctx); done <- err }()
	host.revoked.Store(true)
	if err = svc.RevalidatePluginFlowerExecutions(ctx, owner.Installation); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("revoked idle observer returned data")
		}
	case <-ctx.Done():
		t.Fatal("revocation did not wake idle observer")
	}
}
