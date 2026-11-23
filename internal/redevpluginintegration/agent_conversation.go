package redevpluginintegration

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/agentconversation"
	"github.com/floegence/redevplugin/v3/pkg/authoring"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/manifest"
	"github.com/floegence/redevplugin/v3/pkg/mutation"
	"github.com/floegence/redevplugin/v3/pkg/sessionctx"
)

// The platform retains all bridge, permission and execution-stream mechanics.
// This adapter owns only Flower dispatch and the lifetime of its observers.
type agentConversationAdapter struct {
	provider      FlowerServiceProvider
	sessions      *sessionResolver
	native        *pluginFlowerNativeHost
	ctx           context.Context
	cancel        context.CancelFunc
	mu            sync.Mutex
	closed        bool
	streams       sync.WaitGroup
	lifecycleWake chan struct{}
}

func (a *agentConversationAdapter) wakeLifecycle() {
	select {
	case a.lifecycleWake <- struct{}{}:
	default:
	}
}

func (a *agentConversationAdapter) startLifecycleRevalidation() {
	a.streams.Add(1)
	go func() {
		defer a.streams.Done()
		var retry <-chan time.Time
		var timer *time.Timer
		defer func() {
			if timer != nil {
				timer.Stop()
			}
		}()
		for {
			select {
			case <-a.ctx.Done():
				return
			case <-a.lifecycleWake:
			case <-retry:
			}
			retry = nil
			if timer != nil {
				timer.Stop()
			}
			service, ctx, _, release, err := a.provider.AcquireAIService(a.ctx)
			// A nonready generation cannot dispatch effects. Activation replays the
			// durable product deletion intents before any new model work is admitted.
			if err != nil {
				continue
			}
			err = service.RevalidatePluginFlowerExecutions(ctx, "")
			if err == nil {
				err = service.ResumePluginConversationCleanup(ctx)
			}
			release()
			if err != nil && a.ctx.Err() == nil {
				slog.Warn("plugin Flower lifecycle reconciliation failed", "error", err)
				timer = time.NewTimer(time.Second)
				retry = timer.C
			}
		}
	}()
}

type FlowerServiceProvider interface {
	AcquireAIService(context.Context) (*ai.Service, context.Context, uint64, func(), error)
}

func (a *agentConversationAdapter) Close() error {
	a.mu.Lock()
	a.closed = true
	a.cancel()
	a.mu.Unlock()
	a.streams.Wait()
	return nil
}

func (a *agentConversationAdapter) ProjectTarget(_ context.Context, req capability.TargetResolutionRequest) (capability.TargetDescriptor, error) {
	if req.Identity.PluginInstanceID == "" || !strings.HasPrefix(req.TargetMethod, "agent.conversation.") {
		return capability.TargetDescriptor{}, pluginflower.ErrInvalid
	}
	fields := make(map[string]any, len(req.TargetInput))
	for key, value := range req.TargetInput {
		text, ok := value.(string)
		// The published method's target schema owns field length constraints.
		// Business keys intentionally permit more characters than opaque IDs.
		if !ok || text == "" {
			return capability.TargetDescriptor{}, pluginflower.ErrInvalid
		}
		fields[key] = text
	}
	return capability.TargetDescriptor{Kind: "agent.conversation", Fields: fields}, nil
}

func (a *agentConversationAdapter) Invoke(ctx context.Context, req capability.Invocation) (capability.Result, error) {
	scope, ok := sessionctx.FromContext(ctx)
	if !ok {
		return capability.Result{}, conversationError("CONVERSATION_AUTHORIZATION_REQUIRED")
	}
	meta, err := a.sessions.ResolveCurrentMeta(ctx, scope)
	if err != nil {
		return capability.Result{}, conversationError("CONVERSATION_AUTHORIZATION_REQUIRED")
	}
	method := req.Execution.TargetMethod
	if method == "agent.conversation.client.observe" || method == "agent.conversation.observe" {
		return a.observe(ctx, meta, req)
	}
	service, leaseCtx, _, release, err := a.provider.AcquireAIService(ctx)
	if err != nil {
		return capability.Result{}, conversationError("CONVERSATION_UNAVAILABLE")
	}
	defer release()
	result, err := service.InvokePluginFlowerSurface(leaseCtx, meta, req, req.Execution.SurfaceLifetime)
	if err != nil {
		return capability.Result{}, mapConversationError(err)
	}
	return capability.Result{Data: result}, nil
}

func (a *agentConversationAdapter) observe(ctx context.Context, meta *session.Meta, req capability.Invocation) (capability.Result, error) {
	text := func(key string) string { value, _ := req.Arguments[key].(string); return value }
	// This carrier stores published frames. Temporary views use direct, bounded reads.
	if strings.HasPrefix(text("conversation_id"), "pft_") {
		return capability.Result{}, conversationError("CONVERSATION_PROTOCOL_UNSUPPORTED")
	}
	client := req.Execution.TargetMethod == "agent.conversation.client.observe"
	if client && text("protocol") != ai.PluginFlowerClientProtocol {
		return capability.Result{}, conversationError("CONVERSATION_PROTOCOL_UNSUPPORTED")
	}
	for key, value := range req.Execution.Target.Fields {
		if value != req.Arguments[key] {
			return capability.Result{}, conversationError("CONVERSATION_UNAVAILABLE")
		}
	}
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: req.Execution.PluginInstanceID}
	// Observation outlives the opening HTTP response, while retaining its
	// authenticated owner context for the platform event sink. A process-only
	// context cannot append events to an owner-scoped execution.
	carrierCtx, cancelCarrier := context.WithCancel(context.WithoutCancel(ctx))
	stopCarrier := context.AfterFunc(a.ctx, cancelCarrier)
	closeCarrier := func() { stopCarrier(); cancelCarrier() }
	service, leaseCtx, _, release, err := a.provider.AcquireAIService(carrierCtx)
	if err != nil {
		closeCarrier()
		return capability.Result{}, conversationError("CONVERSATION_UNAVAILABLE")
	}
	transferred := false
	defer func() {
		if !transferred {
			release()
			closeCarrier()
		}
	}()
	var closeStream func()
	var next func(context.Context) (any, error)
	if client {
		var stream *ai.PluginFlowerClientSubscription
		stream, err = service.ObservePluginFlowerClient(leaseCtx, meta, owner, text("binding_id"), req.Execution.ExecutionBinding)
		if err == nil {
			closeStream = stream.Close
			next = func(ctx context.Context) (any, error) {
				frame, err := stream.Next(ctx)
				if err != nil {
					return nil, err
				}
				return map[string]any{"data_json": string(frame.Data)}, nil
			}
		}
	} else {
		var stream *ai.PluginFlowerEventSubscription
		stream, err = service.ObservePluginFlowerEvents(leaseCtx, meta, owner, text("binding_id"), text("conversation_id"), text("after"), req.Execution.ExecutionBinding)
		if err == nil {
			closeStream = stream.Close
			next = func(ctx context.Context) (any, error) {
				event, err := stream.Next(ctx)
				if err != nil {
					return nil, err
				}
				return map[string]any{"cursor": event.Cursor, "conversation_id": event.ConversationID, "kind": event.Kind, "text": event.Text, "state": event.State, "details_json": event.DetailsJSON}, nil
			}
		}
	}
	if err != nil {
		return capability.Result{}, mapConversationError(err)
	}
	if req.Execution.Events == nil {
		closeStream()
		return capability.Result{}, conversationError("CONVERSATION_UNAVAILABLE")
	}
	a.mu.Lock()
	if a.closed {
		a.mu.Unlock()
		closeStream()
		return capability.Result{}, conversationError("CONVERSATION_UNAVAILABLE")
	}
	a.streams.Add(1)
	a.mu.Unlock()
	transferred = true
	go func() {
		defer a.streams.Done()
		defer release()
		defer closeCarrier()
		defer closeStream()
		observeCtx, cancel := context.WithCancel(leaseCtx)
		defer cancel()
		go func() {
			select {
			case <-observeCtx.Done():
			case <-req.Execution.Events.CancelRequested():
				cancel()
			}
		}()
		for {
			event, err := next(observeCtx)
			if err != nil {
				select {
				case <-req.Execution.Events.CancelRequested():
					_ = req.Execution.Events.Cancel(context.WithoutCancel(observeCtx), "flower_view_detached")
					return
				default:
				}
				if errors.Is(err, io.EOF) || observeCtx.Err() != nil {
					_ = req.Execution.Events.Close(context.WithoutCancel(observeCtx))
				} else {
					_ = req.Execution.Events.Fail(context.WithoutCancel(observeCtx), capability.ExecutionFailureAdapterFailed, err)
				}
				return
			}
			if err := req.Execution.Events.Append(observeCtx, event); err != nil {
				_ = req.Execution.Events.Fail(context.WithoutCancel(observeCtx), capability.ExecutionFailureAdapterFailed, err)
				return
			}
		}
	}()
	if !client {
		return capability.Result{Data: map[string]any{"conversation_id": text("conversation_id")}}, nil
	}
	return capability.Result{Data: map[string]any{}}, nil
}

// The shared AI service routes by the exact instance selected by each live
// author Environment. It never retries an operation on another Host. Platform
// validation still owns fingerprints, session authority, grants and revisions.
type pluginFlowerNativeHost struct {
	host     *host.Host
	sessions *sessionResolver
	mu       sync.RWMutex
	previews map[*authoring.Environment]*sessionResolver
}

func (h *pluginFlowerNativeHost) addPreview(env *authoring.Environment, sessions *sessionResolver) func() {
	h.mu.Lock()
	if h.previews == nil {
		h.previews = make(map[*authoring.Environment]*sessionResolver)
	}
	h.previews[env] = sessions
	h.mu.Unlock()
	return func() { h.mu.Lock(); delete(h.previews, env); h.mu.Unlock() }
}

func (h *pluginFlowerNativeHost) target(instance string) (*host.Host, *sessionResolver, error) {
	if h == nil || instance == "" {
		return nil, nil, pluginflower.ErrUnavailable
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	var selected *host.Host
	var sessions *sessionResolver
	for env, resolver := range h.previews {
		if env.Snapshot().PluginInstanceID == instance {
			if selected != nil {
				return nil, nil, pluginflower.ErrUnavailable
			}
			selected, sessions = env.Host(), resolver
		}
	}
	if selected == nil {
		selected, sessions = h.host, h.sessions
	}
	if selected == nil || sessions == nil {
		return nil, nil, pluginflower.ErrUnavailable
	}
	return selected, sessions, nil
}

func (h *pluginFlowerNativeHost) context(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding) (context.Context, *host.Host, error) {
	platform, sessions, err := h.target(source.PluginInstanceID)
	if err != nil || meta == nil {
		return ctx, nil, pluginflower.ErrUnavailable
	}
	expected := sessionctx.Context{OwnerUserHash: source.OwnerUserHash, OwnerEnvHash: source.OwnerEnvHash, OwnerSessionHash: source.OwnerSessionHash, SessionChannelIDHash: source.SessionChannelIDHash, CanRead: meta.CanRead, CanWrite: meta.CanWrite}
	current, err := sessions.ResolveCurrentMeta(ctx, expected)
	if err != nil || current.UserPublicID != meta.UserPublicID || current.EndpointID != meta.EndpointID || current.ChannelID != meta.ChannelID {
		return ctx, nil, pluginflower.ErrUnavailable
	}
	if !permissionAllowsEffect(sessionPermissions{read: current.CanRead, write: current.CanWrite, execute: current.CanExecute, admin: current.CanAdmin}, manifest.MethodEffect(source.Effect)) {
		return ctx, nil, pluginflower.ErrUnavailable
	}
	ctx = sessionctx.WithContext(ctx, expected)
	return ctx, platform, platform.ValidateCapabilityContinuation(ctx, source)
}

func (h *pluginFlowerNativeHost) Validate(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding) error {
	_, _, err := h.context(ctx, meta, source)
	return err
}

func (h *pluginFlowerNativeHost) AllowsLibraryRead(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding) (bool, error) {
	ctx, platform, err := h.context(ctx, meta, source)
	if err != nil {
		return false, err
	}
	return platform.AllowsCapabilityRead(ctx, source, "agent.conversation.library.list")
}

// The validated host, never the caller or the plugin ID prefix, selects the library.
func (h *pluginFlowerNativeHost) DevelopmentLibrary(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding) (bool, error) {
	_, platform, err := h.context(ctx, meta, source)
	return platform != h.host, err
}

func (h *pluginFlowerNativeHost) DeclaredRole(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding) (agentconversation.DeclaredRole, error) {
	ctx, platform, err := h.context(ctx, meta, source)
	if err != nil {
		return agentconversation.DeclaredRole{}, err
	}
	return platform.ResolveDeclaredAgent(ctx, source)
}

func (h *pluginFlowerNativeHost) Methods(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding, names []string) ([]ai.PluginFlowerMethod, error) {
	ctx, platform, err := h.context(ctx, meta, source)
	if err != nil {
		return nil, err
	}
	methods, err := platform.DescribeCapabilityMethods(ctx, source, names)
	if err != nil {
		return nil, err
	}
	result := make([]ai.PluginFlowerMethod, 0, len(methods))
	for _, method := range methods {
		schema, err := json.Marshal(method.RequestSchema)
		if err != nil {
			return nil, err
		}
		digest := sha256.Sum256([]byte(method.Method))
		name := "plugin_" + hex.EncodeToString(digest[:24])
		mutating := method.Effect != manifest.MethodEffectRead
		approval := method.Dangerous || method.Confirmation != nil && (method.Confirmation.Mode == manifest.ConfirmationRequired || method.Confirmation.Mode == manifest.ConfirmationRiskBased)
		visibility, caps, kind, risk := ai.ToolVisibilitySharedReadonly, []ai.ToolCapabilityClass{ai.ToolCapabilityReadonlyLocal}, aitools.ToolPresentationContext, "read"
		if mutating {
			visibility, caps, kind, risk = ai.ToolVisibilityStandard, []ai.ToolCapabilityClass{ai.ToolCapabilityMutation}, aitools.ToolPresentationMutation, "write"
		}
		if approval {
			risk = "approval"
		}
		description, _ := method.RequestSchema["description"].(string)
		result = append(result, ai.PluginFlowerMethod{Method: method.Method, Tool: ai.ToolDef{
			Name: name, Description: strings.TrimSpace(method.Method + ": " + description), InputSchema: schema,
			Mutating: mutating, RequiresApproval: approval, Visibility: visibility, Capabilities: caps,
			Source: "plugin", Namespace: source.PluginInstanceID,
			Presentation: aitools.ToolPresentationSpec{Kind: kind, Risk: risk, Renderer: "structured", CallLabelFallback: method.Method, ResultLabelFallback: method.Method, Grouping: aitools.ToolGroupingPolicy{GroupKey: "plugin"}, SummaryVersion: 1},
		}})
	}
	return result, nil
}

func (h *pluginFlowerNativeHost) Invoke(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding, method string, args map[string]any) (any, error) {
	return h.InvokeConfirmed(ctx, meta, source, method, args, "")
}

func (h *pluginFlowerNativeHost) PrepareConfirmation(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding, method string, args map[string]any) (ai.PluginFlowerNativeConfirmation, error) {
	ctx, platform, err := h.context(ctx, meta, source)
	if err != nil {
		return ai.PluginFlowerNativeConfirmation{}, err
	}
	result, err := platform.PrepareCapabilityMethodConfirmation(ctx, source, host.CapabilityMethodRequest{Method: method, Params: args})
	if err != nil {
		return ai.PluginFlowerNativeConfirmation{}, err
	}
	return ai.PluginFlowerNativeConfirmation{ID: result.ConfirmationID, RequestHash: result.RequestHash, PlanHash: result.PlanHash, Plan: result.Plan, ExpiresAt: result.ExpiresAt}, nil
}

func (h *pluginFlowerNativeHost) InvokeConfirmed(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding, method string, args map[string]any, confirmation string) (any, error) {
	ctx, platform, err := h.context(ctx, meta, source)
	if err != nil {
		return nil, err
	}
	result, err := platform.InvokeCapabilityMethod(ctx, source, host.CapabilityMethodRequest{Method: method, Params: args, ConfirmationID: confirmation})
	if err != nil {
		return nil, err
	}
	if result.ExecutionID != "" {
		return map[string]any{"execution_id": result.ExecutionID, "data": result.Data}, nil
	}
	return result.Data, nil
}

func conversationError(code string) error {
	messages := map[string]string{
		"CONVERSATION_CLOSED":      "Conversation has ended",
		"AGENT_ROLE_NOT_DECLARED":  "Agent role is not declared in this package",
		"CONVERSATION_UNAVAILABLE": "Conversation is unavailable", "CONVERSATION_CONFLICT": "Conversation revision or request conflicts",
		"CONVERSATION_AUTHORIZATION_REQUIRED": "Conversation requires authorization", "CONVERSATION_OUTCOME_UNKNOWN": "The original operation outcome is unknown",
		"CONVERSATION_PROTOCOL_UNSUPPORTED": "Conversation client protocol is unsupported",
	}
	err, invalid := capability.NewBusinessError(code, messages[code], nil)
	if invalid != nil {
		return invalid
	}
	return err
}

func mapConversationError(err error) error {
	if errors.Is(err, ai.ErrPluginConversationClosed) {
		return conversationError("CONVERSATION_CLOSED")
	}
	if errors.Is(err, agentconversation.ErrRoleNotDeclared) {
		return conversationError("AGENT_ROLE_NOT_DECLARED")
	}
	if outcome, explicit := mutation.Explicit(err); explicit && outcome != mutation.OutcomeNotCommitted {
		return &mutation.Error{Outcome: outcome, Err: conversationError("CONVERSATION_OUTCOME_UNKNOWN")}
	}
	if errors.Is(err, pluginflower.ErrConflict) || errors.Is(err, ai.ErrThreadBusy) || errors.Is(err, ai.ErrTurnIdempotencyConflict) || errors.Is(err, threadquery.ErrCursorInvalid) {
		return conversationError("CONVERSATION_CONFLICT")
	}
	if errors.Is(err, ai.ErrPluginFlowerProtocol) {
		return conversationError("CONVERSATION_PROTOCOL_UNSUPPORTED")
	}
	return conversationError("CONVERSATION_UNAVAILABLE")
}
