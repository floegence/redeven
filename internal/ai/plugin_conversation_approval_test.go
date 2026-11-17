package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/floegence/redevplugin/v3/pkg/mutation"
)

func TestPluginFlowerNativeActivityUsesDeclaredMethodLabel(t *testing.T) {
	def := ToolDef{Name: "plugin_263a22e0ff9c2fa9236929a9b815d3269f3b4320cc0b9c6", Source: "plugin", InputSchema: json.RawMessage(`{"type":"object","properties":{}}`), Presentation: aitools.ToolPresentationSpec{CallLabelFallback: "document.confirmedApply"}}
	definition, err := floretToolDefinitionForSnapshot(def, PermissionSnapshot{PermissionType: FlowerPermissionApprovalRequired})
	if err != nil {
		t.Fatal(err)
	}
	call, err := definition.Activity(fltools.Invocation[any]{Args: map[string]any{}})
	if err != nil || call == nil || call.Label != "document.confirmedApply" {
		t.Fatalf("plugin call presentation = %+v, %v", call, err)
	}
	invalid, err := definition.InvalidActivity(fltools.Invocation[map[string]any]{Args: map[string]any{}})
	if err != nil || invalid == nil || invalid.Label != "document.confirmedApply" {
		t.Fatalf("plugin invalid call presentation = %+v, %v", invalid, err)
	}
}

type pluginConfirmationTestHost struct {
	pluginFlowerTestHost
	prepared, confirmed atomic.Int32
}

func (h *pluginConfirmationTestHost) PrepareConfirmation(_ context.Context, _ *session.Meta, _ capability.ExecutionBinding, method string, args map[string]any) (PluginFlowerNativeConfirmation, error) {
	if method != "document.apply" || args["value"] != "reviewed value" {
		return PluginFlowerNativeConfirmation{}, errors.New("wrong native request")
	}
	h.prepared.Add(1)
	return PluginFlowerNativeConfirmation{ID: "host-only-single-use", Plan: map[string]any{"target": "document-1", "summary": "Replace document value"}, RequestHash: "request", PlanHash: "plan", ExpiresAt: time.Now().Add(time.Minute)}, nil
}
func (h *pluginConfirmationTestHost) InvokeConfirmed(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding, method string, args map[string]any, id string) (any, error) {
	if id != "host-only-single-use" {
		return nil, errors.New("unreviewed confirmation")
	}
	h.confirmed.Add(1)
	return h.Invoke(ctx, meta, source, method, args)
}
func TestPluginFlowerNativeApprovalRequiresTrustedExactReview(t *testing.T) {
	for _, mode := range []string{"approval_required", "full_access"} {
		t.Run(mode, func(t *testing.T) { testPluginFlowerNativeApproval(t, mode, false, false) })
	}
}

func TestPluginFlowerExpiryCancelsPendingNativeApproval(t *testing.T) {
	testPluginFlowerNativeApproval(t, "full_access", true, false)
}

type pluginApprovalUnderlyingRuntime interface {
	flruntime.ThreadCommandService
	flruntime.ThreadQueryReader
	flruntime.ThreadBodyReader
	flruntime.ThreadItemRangeReader
	flruntime.ThreadService
	flruntime.ThreadFactsSource
	flruntime.ThreadSummaryReader
	flruntime.ThreadContextReader
	flruntime.ThreadSendReader
	flruntime.ThreadWindowSource
}
type pluginApprovalLostResponseRuntime struct {
	pluginApprovalUnderlyingRuntime
}

func (r pluginApprovalLostResponseRuntime) Respond(ctx context.Context, input flruntime.RespondInput) (flruntime.ThreadView, error) {
	value, err := r.pluginApprovalUnderlyingRuntime.Respond(ctx, input)
	if err == nil {
		return flruntime.ThreadView{}, io.ErrUnexpectedEOF
	}
	return value, err
}
func TestPluginFlowerApprovalLostResponseRetainsUnknownOutcome(t *testing.T) {
	testPluginFlowerNativeApproval(t, "full_access", false, true)
}

func testPluginFlowerNativeApproval(t *testing.T, mode string, expires, lostResponse bool) {
	var requests atomic.Int32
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
		if requests.Add(1) == 1 {
			writeDeepSeekIntegrationToolCall(w, f, "request", "apply", "plugin_document_apply", `{"value":"reviewed value"}`)
		} else {
			writeDeepSeekIntegrationTextResponse(w, f, "done", "Applied.")
		}
	}))
	defer provider.Close()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) {
		o.PluginFlower = store
		o.Config = &config.AIConfig{CurrentModelID: "deepseek/deepseek-flash", Providers: []config.AIProvider{{ID: "deepseek", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}}}
		o.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
	})
	defer svc.Close()
	if lostResponse {
		svc.threadRuntime = pluginApprovalLostResponseRuntime{svc.threadRuntime.(pluginApprovalUnderlyingRuntime)}
	}
	if err := svc.Activate(t.Context()); err != nil {
		t.Fatal(err)
	}
	host := &pluginConfirmationTestHost{pluginFlowerTestHost: pluginFlowerTestHost{tools: []ToolDef{{Name: "plugin_document_apply", Source: "plugin", Mutating: true, RequiresApproval: true, InputSchema: json.RawMessage(`{"type":"object","properties":{"value":{"type":"string"}},"required":["value"],"additionalProperties":false}`), Visibility: ToolVisibilityStandard, Capabilities: []ToolCapabilityClass{ToolCapabilityMutation}, Presentation: aitools.ToolPresentationSpec{Kind: aitools.ToolPresentationMutation, Risk: "approval", Renderer: "structured", CallLabelFallback: "Apply", ResultLabelFallback: "Applied", Grouping: aitools.ToolGroupingPolicy{GroupKey: "document"}, SummaryVersion: 1}}}}}
	svc.SetPluginFlowerHost(host)
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-document"}
	b, err := store.Bind(t.Context(), owner, "document-1", "assistant", "fp", json.RawMessage(`{"id":"assistant","instructions":"Apply requested changes","methods":["document.apply"]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Document")
	if err != nil {
		t.Fatal(err)
	}
	scoped, _, err := svc.pluginConversationContext(t.Context(), meta, owner, b.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.SetThreadPermissionType(scoped, meta, c.ThreadID, mode); err != nil {
		t.Fatal(err)
	}
	source := capability.ExecutionBinding{InvocationID: "original-send", PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", Effect: capability.EffectExecute, TargetMethod: "agent.conversation.send", Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: map[string]any{"binding_id": b.ID, "conversation_id": c.ID}}}
	if expires {
		source.Quota.ExpiresAt = time.Now().UTC().Add(2 * time.Second)
	}
	_, err = svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: source}, Arguments: map[string]any{"binding_id": b.ID, "conversation_id": c.ID, "request_id": "apply", "text": "Apply the reviewed value", "model_id": "deepseek/deepseek-flash"}})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	wait := func(predicate func(flruntime.ThreadView) bool) flruntime.ThreadView {
		t.Helper()
		ticker := time.NewTicker(10 * time.Millisecond)
		defer ticker.Stop()
		for {
			v, e := svc.threadRuntime.View(ctx, identity.ThreadID(c.ThreadID))
			if e != nil {
				t.Fatal(e)
			}
			if predicate(v) {
				return v
			}
			select {
			case <-ctx.Done():
				t.Fatalf("timeout: %+v", v)
			case <-ticker.C:
			}
		}
	}
	pending := wait(func(v flruntime.ThreadView) bool {
		if v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil {
			t.Fatalf("turn ended before approval: outcome=%s failure=%+v requests=%d", *v.LastOutcome, v.Failure, requests.Load())
		}
		return v.Attention.ApprovalCount == 1
	})
	if expires {
		finished := wait(func(v flruntime.ThreadView) bool {
			return v.Activity == flruntime.ThreadActivityIdle && v.Attention.ApprovalCount == 0 && v.LastOutcome != nil
		})
		if *finished.LastOutcome != flruntime.TurnOutcomeCancelled || host.confirmed.Load() != 0 || host.calls.Load() != 0 {
			t.Fatal("expired approval dispatched an effect or retained pending work")
		}
		return
	}
	req := SubmitFlowerApprovalRequest{ThreadID: c.ThreadID, InteractionID: pending.Interactions[0].ID, Approved: true}
	approvalJSON, _ := json.Marshal(req)
	approvalSource := source
	approvalSource.TargetMethod = "agent.conversation.approve"
	approvalSource.Confirmation.ConfirmationID = "trusted-parent-capability"
	invoke := func() error {
		_, err := svc.InvokePluginFlower(ctx, meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: approvalSource}, Arguments: map[string]any{"binding_id": b.ID, "conversation_id": c.ID, "protocol": PluginFlowerClientProtocol, "approval_json": string(approvalJSON)}})
		return err
	}
	if err := invoke(); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("plugin accepted an unreviewed interaction: %v", err)
	}
	scope := PluginFlowerConfigurationScope{Installation: owner.Installation, BindingID: b.ID, ConversationID: c.ID}
	review, err := svc.PreparePluginFlowerApproval(ctx, meta, PluginFlowerApprovalRequest{PluginFlowerConfigurationScope: scope, Approval: req})
	if err != nil {
		t.Fatal(err)
	}
	if len(review.Items) != 1 || review.Items[0].Method != "document.apply" || string(review.Items[0].Arguments) != `{"value":"reviewed value"}` || host.calls.Load() != 0 {
		t.Fatalf("wrong trusted review: %+v", review)
	}
	raw, _ := json.Marshal(review)
	if bytes.Contains(raw, []byte("host-only-single-use")) {
		t.Fatal("native intent secret entered the public review")
	}
	if err := invoke(); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("preparing granted authority: %v", err)
	}
	foreign := *meta
	foreign.ChannelID = "another-channel"
	decision := PluginFlowerApprovalDecision{PluginFlowerConfigurationScope: scope, ReviewID: review.ID}
	if err := svc.AuthorizePluginFlowerApproval(ctx, &foreign, decision); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("foreign approval: %v", err)
	}
	if err := svc.AuthorizePluginFlowerApproval(ctx, meta, decision); err != nil {
		t.Fatal(err)
	}
	if err := invoke(); lostResponse {
		if outcome, explicit := mutation.Explicit(err); !explicit || outcome != mutation.OutcomeUnknown {
			t.Fatalf("lost approval outcome: %v (%s)", err, outcome)
		}
	} else if err != nil {
		t.Fatal(err)
	}
	finished := wait(func(v flruntime.ThreadView) bool {
		return v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil
	})
	if *finished.LastOutcome != flruntime.TurnOutcomeCompleted || host.confirmed.Load() != 1 || host.calls.Load() != 1 {
		t.Fatalf("confirmation did not settle exactly one effect: %+v confirmed=%d calls=%d", finished, host.confirmed.Load(), host.calls.Load())
	}
	if err := invoke(); err == nil {
		t.Fatal("review was replayed")
	}
}

func TestPluginFlowerNativeToolPreservesMethodSchemaAndEffects(t *testing.T) {
	def := ToolDef{Name: "plugin_document_apply", Source: "plugin", Mutating: true, RequiresApproval: true, InputSchema: json.RawMessage(`{"type":"object","properties":{"target_id":{"type":"string"}},"required":["target_id"],"additionalProperties":false}`), Visibility: ToolVisibilityStandard, Capabilities: []ToolCapabilityClass{ToolCapabilityMutation}}
	tool, err := floretToolDefinitionForSnapshot(def, PermissionSnapshot{PermissionType: FlowerPermissionFullAccess})
	if err != nil {
		t.Fatal(err)
	}
	schema, _ := json.Marshal(tool.InputSchema)
	if !bytes.Contains(schema, []byte(`"target_id"`)) || len(tool.Effects) != 1 || tool.Effects[0] != "write" || tool.Permission.Mode != "ask" {
		t.Fatalf("native method contract was changed: schema=%s effects=%v permission=%v", schema, tool.Effects, tool.Permission)
	}
	def.Mutating = false
	def.RequiresApproval = false
	def.Visibility = ToolVisibilitySharedReadonly
	tool, err = floretToolDefinitionForSnapshot(def, PermissionSnapshot{PermissionType: FlowerPermissionReadonly})
	if err != nil || len(tool.Effects) != 1 || tool.Effects[0] != "read" || tool.Permission.Mode != "allow" {
		t.Fatalf("native reader: %+v %v", tool, err)
	}
}
