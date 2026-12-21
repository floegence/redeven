package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	contextmodel "github.com/floegence/redeven/internal/ai/context/model"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/browserinstall"
	"github.com/floegence/redeven/internal/chatgpt"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/logsafe"
	"github.com/floegence/redeven/internal/okf"
	"github.com/floegence/redeven/internal/processenv"
	"github.com/floegence/redeven/internal/sandbox"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/tessiven"
)

type runOptions struct {
	ChatGPT               *chatgpt.Client
	PlatformHTTPTransport func() (http.RoundTripper, error)
	Log                   *slog.Logger
	TaskFiles             *taskFileManager
	StateDir              string
	AgentHomeDir          string
	ProjectDir            string
	WorkingDir            string
	FilesystemScope       *filesystemscope.Registry
	Shell                 string
	HostCapabilities      runHostCapabilities

	AIConfig *config.AIConfig

	SessionMeta         *session.Meta
	ResolveProviderKey  func(providerID string) (string, bool, error)
	ResolveWebSearchKey func(providerID string) (string, bool, error)
	DesktopModelSource  *desktopModelSourceClient

	RunID        string
	ExecutionKey string
	ChannelID    string
	EndpointID   string
	ThreadID     string
	TurnID       string
	UserPublicID string
	MessageID    string

	ProviderRequestTimeoutPolicy flruntime.ProviderRequestTimeoutPolicy
	ToolApprovalTimeout          time.Duration
	StreamWriteTimeout           time.Duration

	UploadsDir           string
	ProductCapabilities  runProductCapabilities
	FloretThreadRuntime  flruntime.ThreadService
	TypedAdmission       func(string, string)
	EffectAuthorizations *floretEffectAuthorizationRegistry
	PersistOpTimeout     time.Duration

	OnStreamEvent               func(any)
	Writer                      http.ResponseWriter
	SubagentDepth               int
	AllowSubagentDelegate       bool
	ToolAllowlist               []string
	NoUserInteraction           bool
	WebSearch                   config.AIWebSearchResolution
	SkillManager                *skillManager
	MCPManager                  *mcpManager
	SubagentRuntime             subagentRuntime
	ToolTargetPolicy            ToolTargetPolicy
	CanonicalReferenceAuthority *flowerCanonicalReferenceTargetAuthority
	TargetToolExecutor          TargetToolExecutor
	TargetResolver              TargetResolver
	InteractionSafetyGate       InteractionSafetyGate

	LiveMetrics          *flowerLiveMetrics
	PublishComputerFrame func(FlowerComputerFrame)
}

type run struct {
	terminalStart           *terminalStart
	parentPermissionThread  string
	parentPermission        func(context.Context) (FlowerPermissionType, error)
	reviewFailures          atomic.Int32
	deniedReviews           sync.Map
	isolatedAutomation      bool
	automationDraftRevision atomic.Int64
	ruleScope               *activeRuleScope
	pluginFlower            *pluginFlowerRun
	platformHTTPTransport   func() (http.RoundTripper, error)
	log                     *slog.Logger

	taskFiles          *taskFileManager
	stateDir           string
	agentHomeDir       string
	workingDir         string
	projectDir         string
	scope              *filesystemscope.Registry
	shell              string
	host               runHostCapabilities
	cfg                *config.AIConfig
	permissionType     FlowerPermissionType
	supportsImageInput bool
	muPermission       sync.RWMutex

	sessionMeta          *session.Meta
	chatGPT              *chatgpt.Client
	resolveProviderKey   func(providerID string) (string, bool, error)
	resolveWebSearchKey  func(providerID string) (string, bool, error)
	desktopModelSource   *desktopModelSourceClient
	liveMetrics          *flowerLiveMetrics
	publishComputerFrame func(FlowerComputerFrame)

	id                 string // Floret canonical RunID; empty before durable admission.
	executionKey       string
	channelID          string
	endpointID         string
	threadID           string
	turnID             string // Floret canonical TurnID; empty before durable admission.
	userPublicID       string
	messageID          string
	settlementThreadID string
	settlementRunID    string
	settlementTurnID   string

	providerRequestTimeoutPolicy flruntime.ProviderRequestTimeoutPolicy

	muCancel                 sync.Mutex
	cancelFn                 context.CancelFunc
	muExecution              sync.Mutex
	executionClosed          bool
	executionContext         context.Context
	executionCancel          context.CancelCauseFunc
	nextExecutionAdmissionID uint64
	executionAdmissions      map[uint64]context.CancelCauseFunc
	detached                 atomic.Bool // hard-canceled: stop emitting realtime events and skip thread state updates

	runtimeToolCalls     atomic.Int64
	uploadsDir           string
	product              runProductCapabilities
	threadRuntime        flruntime.ThreadService
	effectAuthorizations *floretEffectAuthorizationRegistry

	onStreamEvent func(any)
	w             http.ResponseWriter
	stream        *ndjsonStream

	mu                  sync.Mutex
	muLifecycle         sync.Mutex
	lastLifecyclePhase  string
	lastLifecycleAt     time.Time
	lifecycleMinEmitGap time.Duration

	muProviderAttempt sync.Mutex
	providerAttempt   providerAttemptIdentity

	nextBlockIndex            int
	currentTextBlockIndex     int
	needNewTextBlock          bool
	currentThinkingBlockIndex int
	needNewThinkingBlock      bool

	muAssistant              sync.Mutex
	assistantCreatedAtUnixMs int64
	assistantBlocks          []any
	assistantAnswer          assistantAnswerState

	muFloretIdentity     sync.Mutex
	floretEventIdentity  floretRuntimeEventIdentity
	computerContinuation *TargetToolCall
	muFloretContract     sync.Mutex
	floretContractErr    error

	muCanonicalAttachments sync.Mutex
	canonicalAttachmentIDs []string

	finalizationReason string
	workerProvider     *floretProviderAdapter
	workerContext      flconfig.ContextPolicy
	currentModelID     string
	currentReasoning   config.AIReasoningSelection

	webSearch                 config.AIWebSearchResolution
	webToolBindings           map[string]webToolBinding
	webToolConnection         webToolBinding
	attachmentToolReadEnabled bool

	subagentDepth               int
	allowSubagentDelegate       bool
	toolAllowlist               map[string]struct{}
	retainedComputerTools       map[string]struct{}
	noUserInteraction           bool
	permissionSnapshot          PermissionSnapshot
	toolTargetPolicy            ToolTargetPolicy
	canonicalReferenceAuthority *flowerCanonicalReferenceTargetAuthority
	targetToolExecutor          TargetToolExecutor
	targetResolver              TargetResolver
	interactionSafetyGate       InteractionSafetyGate

	skillManager    *skillManager
	mcpManager      *mcpManager
	subagentRuntime subagentRuntime
}

var ErrRunExecutionClosed = errors.New("run execution is closed")

type assistantAnswerState struct {
	CanonicalMarkdown string
}

type providerAttemptIdentity struct {
	logicalRequestID string
	attemptID        string
	attemptEpoch     int
}

type floretRuntimeEventIdentity struct {
	configured bool
	checkRunID bool
	runID      string
	threadID   string
	turnID     string
}

func (r *run) floretCanonicalIdentity() (string, string, string) {
	if r == nil {
		return "", "", ""
	}
	r.muFloretIdentity.Lock()
	defer r.muFloretIdentity.Unlock()
	return r.floretEventIdentity.runID, r.floretEventIdentity.threadID, r.floretEventIdentity.turnID
}

func (r *run) observeFloretCanonicalIdentity(runID, threadID, turnID string) error {
	if r == nil {
		return errors.New("floret canonical identity owner is unavailable")
	}
	runID, threadID, turnID = strings.TrimSpace(runID), strings.TrimSpace(threadID), strings.TrimSpace(turnID)
	if runID == "" || threadID == "" || turnID == "" || threadID != strings.TrimSpace(r.threadID) {
		return errors.New("floret canonical identity is incomplete or bound to another thread")
	}
	r.muFloretIdentity.Lock()
	defer r.muFloretIdentity.Unlock()
	if r.floretEventIdentity.configured {
		if r.floretEventIdentity.runID != runID || r.floretEventIdentity.threadID != threadID || r.floretEventIdentity.turnID != turnID {
			return errors.New("floret canonical identity changed during execution")
		}
		return nil
	}
	r.floretEventIdentity = floretRuntimeEventIdentity{configured: true, checkRunID: true, runID: runID, threadID: threadID, turnID: turnID}
	if computer, ok := r.targetToolExecutor.(*ComputerUseRuntime); ok {
		computer.continueComputerControl(threadID, turnID, runID)
		if r.computerContinuation != nil {
			computer.resumeComputerControl(*r.computerContinuation, runID)
		}
	}
	if r.threadRuntime == nil {
		r.id, r.turnID, r.messageID = runID, turnID, turnID
		r.settlementRunID, r.settlementThreadID, r.settlementTurnID = runID, threadID, turnID
	}
	return nil
}

func (r *run) floretRuntimeEventIdentitySnapshot() floretRuntimeEventIdentity {
	if r == nil {
		return floretRuntimeEventIdentity{}
	}
	r.muFloretIdentity.Lock()
	defer r.muFloretIdentity.Unlock()
	return r.floretEventIdentity
}

type canonicalMarkdownSource string

const (
	canonicalMarkdownSourceNaturalStop canonicalMarkdownSource = "natural_stop"
)

type assistantMarkdownUpdate struct {
	index int
	start bool
	block persistedMarkdownBlock
}

func newRun(opts runOptions) *run {
	var runMeta *session.Meta
	if opts.SessionMeta != nil {
		metaCopy := *opts.SessionMeta
		runMeta = &metaCopy
	}

	runID := strings.TrimSpace(opts.RunID)
	executionKey := strings.TrimSpace(opts.ExecutionKey)
	if executionKey == "" {
		executionKey = runID
	}

	agentHomeDir := strings.TrimSpace(opts.AgentHomeDir)
	workingDir := strings.TrimSpace(opts.WorkingDir)

	effectAuthorizations := opts.EffectAuthorizations
	if effectAuthorizations == nil {
		effectAuthorizations = newFloretEffectAuthorizationRegistry()
	}
	r := &run{
		platformHTTPTransport:        opts.PlatformHTTPTransport,
		log:                          opts.Log,
		taskFiles:                    opts.TaskFiles,
		stateDir:                     strings.TrimSpace(opts.StateDir),
		agentHomeDir:                 agentHomeDir,
		workingDir:                   workingDir,
		projectDir:                   strings.TrimSpace(opts.ProjectDir),
		scope:                        opts.FilesystemScope,
		shell:                        strings.TrimSpace(opts.Shell),
		host:                         opts.HostCapabilities,
		cfg:                          opts.AIConfig,
		permissionType:               FlowerPermissionApprovalRequired,
		sessionMeta:                  runMeta,
		resolveProviderKey:           opts.ResolveProviderKey,
		chatGPT:                      opts.ChatGPT,
		resolveWebSearchKey:          opts.ResolveWebSearchKey,
		desktopModelSource:           opts.DesktopModelSource,
		liveMetrics:                  opts.LiveMetrics,
		id:                           runID,
		executionKey:                 executionKey,
		channelID:                    strings.TrimSpace(opts.ChannelID),
		endpointID:                   strings.TrimSpace(opts.EndpointID),
		threadID:                     strings.TrimSpace(opts.ThreadID),
		turnID:                       strings.TrimSpace(opts.TurnID),
		userPublicID:                 strings.TrimSpace(opts.UserPublicID),
		messageID:                    strings.TrimSpace(opts.MessageID),
		settlementThreadID:           strings.TrimSpace(opts.ThreadID),
		settlementRunID:              runID,
		settlementTurnID:             strings.TrimSpace(opts.TurnID),
		uploadsDir:                   strings.TrimSpace(opts.UploadsDir),
		product:                      opts.ProductCapabilities,
		threadRuntime:                opts.FloretThreadRuntime,
		effectAuthorizations:         effectAuthorizations,
		onStreamEvent:                opts.OnStreamEvent,
		w:                            opts.Writer,
		providerRequestTimeoutPolicy: opts.ProviderRequestTimeoutPolicy,
		executionAdmissions:          make(map[uint64]context.CancelCauseFunc),
		lifecycleMinEmitGap:          600 * time.Millisecond,
		webSearch:                    opts.WebSearch,
		subagentRuntime:              opts.SubagentRuntime,
		currentThinkingBlockIndex:    -1,
		subagentDepth:                opts.SubagentDepth,
		toolTargetPolicy:             normalizeToolTargetPolicy(opts.ToolTargetPolicy),
		canonicalReferenceAuthority:  cloneFlowerCanonicalReferenceTargetAuthority(opts.CanonicalReferenceAuthority),
		targetToolExecutor:           opts.TargetToolExecutor,
		targetResolver:               opts.TargetResolver,
		interactionSafetyGate:        opts.InteractionSafetyGate,
		skillManager:                 opts.SkillManager,
		mcpManager:                   opts.MCPManager,
		noUserInteraction:            opts.NoUserInteraction,
		allowSubagentDelegate: func() bool {
			if opts.AllowSubagentDelegate {
				return true
			}
			return opts.SubagentDepth <= 0
		}(),
	}
	if len(opts.ToolAllowlist) > 0 {
		r.toolAllowlist = make(map[string]struct{}, len(opts.ToolAllowlist))
		for _, name := range opts.ToolAllowlist {
			name = strings.TrimSpace(name)
			if name == "" {
				continue
			}
			r.toolAllowlist[name] = struct{}{}
		}
	}
	if opts.Writer != nil {
		r.stream = newNDJSONStream(r.w, opts.StreamWriteTimeout)
	}
	return r
}

func (r *run) resolveRunModelCapability(modelID string) contextmodel.ModelCapability {
	modelID = strings.TrimSpace(modelID)
	providerID, modelName, ok := strings.Cut(modelID, "/")
	providerID = strings.TrimSpace(providerID)
	modelName = strings.TrimSpace(modelName)
	if !ok || providerID == "" || modelName == "" {
		if isDesktopModelSourceModelID(modelID) {
			providerID = DesktopModelSourceProviderType
			modelName = modelID
		} else {
			modelName = modelID
		}
	}
	providerType := providerID
	wireModelName := modelName
	if r != nil && r.cfg != nil {
		if provider, providerModel, ok := r.cfg.ProviderModelByID(modelID); ok {
			providerID = strings.TrimSpace(provider.ID)
			providerType = strings.ToLower(strings.TrimSpace(provider.Type))
			modelName = strings.TrimSpace(providerModel.ModelName)
			wireModelName = providerModel.EffectiveWireModelName()
		}
	}
	capability := defaultModelCapability(providerID, modelName, wireModelName)
	if strings.TrimSpace(providerType) != "" {
		capability.ProviderType = strings.ToLower(strings.TrimSpace(providerType))
	}
	if r != nil && r.cfg != nil {
		if provider, providerModel, ok := r.cfg.ProviderModelByID(modelID); ok {
			capability.ReasoningCapability = providerModel.EffectiveReasoningCapability(provider.Type)
		}
	}
	return contextmodel.NormalizeCapability(capability)
}

func (r *run) requireExecutionOpen() error {
	if r == nil {
		return ErrRunExecutionClosed
	}
	r.muExecution.Lock()
	closed := r.executionClosed
	r.muExecution.Unlock()
	if closed {
		return ErrRunExecutionClosed
	}
	return nil
}

func (r *run) beginExecutionAdmission(ctx context.Context) (context.Context, func(), error) {
	return r.admitOperation(ctx, "")
}

// A detached Cloud grant can drive the model and the original terminal only.
// The workspace, unrelated effects and command PTYs keep their channel fence.
func (r *run) operationLifetime(ctx context.Context, tool string) (context.Context, error) {
	if !r.cloudDetached() {
		return r.product.workspaceLifetime, r.checkSharedExecution(ctx)
	}
	if tool != "" && !continuedTerminalTool(tool) {
		return nil, errRWXPermissionDenied
	}
	access := r.cloudTerminalAccess()
	if access == nil || r.product.requireAuthorityWritable == nil || r.product.requireAuthorityWritable(ctx) != nil {
		return nil, errRWXPermissionDenied
	}
	return access.Lifetime, nil
}

func (r *run) admitOperation(ctx context.Context, tool string) (context.Context, func(), error) {
	if r == nil {
		return nil, nil, ErrRunExecutionClosed
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return nil, nil, err
	}
	workspace, err := r.operationLifetime(ctx, tool)
	if err != nil {
		return nil, nil, err
	}
	if r.host.catalogEndpointID != "" && r.host.catalogEndpointID != r.endpointID && (workspace == nil || workspace.Err() != nil) {
		return nil, nil, errRWXPermissionDenied
	}
	admittedContext, cancel := context.WithCancelCause(ctx)
	var stopWorkspaceCancellation func() bool
	if workspace != nil {
		stopWorkspaceCancellation = context.AfterFunc(workspace, func() {
			// A user can share or stop sharing while an online model request is
			// in flight. Only the grants still current at disconnect may carry it.
			if workspace == r.product.workspaceLifetime && (tool == "" || continuedTerminalTool(tool)) {
				if access := r.cloudTerminalAccess(); access != nil {
					stop := context.AfterFunc(access.Lifetime, func() { cancel(errRWXPermissionDenied) })
					context.AfterFunc(admittedContext, func() { stop() })
					return
				}
			}
			cancel(errRWXPermissionDenied)
		})
		if workspace.Err() != nil {
			cancel(errRWXPermissionDenied)
		}
	}
	finishAdmission := func() {
		if stopWorkspaceCancellation != nil {
			stopWorkspaceCancellation()
		}
		cancel(context.Canceled)
	}
	r.muExecution.Lock()
	if r.executionClosed {
		finishAdmission()
		r.muExecution.Unlock()
		return nil, nil, ErrRunExecutionClosed
	}
	if r.executionContext == nil {
		r.executionContext, r.executionCancel = context.WithCancelCause(context.Background())
	}
	executionContext := r.executionContext
	// Keep Floret's invocation values (including cooperative yield) and deadline.
	// The host run can independently revoke this admission.
	stopRunCancellation := context.AfterFunc(executionContext, func() { cancel(context.Cause(executionContext)) })
	if cause := context.Cause(executionContext); cause != nil {
		cancel(cause)
	}
	if r.executionAdmissions == nil {
		r.executionAdmissions = make(map[uint64]context.CancelCauseFunc)
	}
	r.nextExecutionAdmissionID++
	admissionID := r.nextExecutionAdmissionID
	r.executionAdmissions[admissionID] = cancel
	r.muExecution.Unlock()
	var releaseOnce sync.Once
	release := func() {
		releaseOnce.Do(func() {
			stopRunCancellation()
			r.muExecution.Lock()
			delete(r.executionAdmissions, admissionID)
			r.muExecution.Unlock()
			finishAdmission()
		})
	}
	return admittedContext, release, nil
}

func (r *run) admitFloretProviderRequest(ctx context.Context, req flprovider.Request) (context.Context, func(), error) {
	// A previously rendered request may be retried after disconnect. Do not
	// dispatch an old provider-hosted capability on terminal-only authority.
	if r.cloudDetached() && len(req.HostedTools) > 0 {
		return nil, nil, errRWXPermissionDenied
	}
	if err := r.checkDevelopment(ctx); err != nil {
		return nil, nil, err
	}
	if err := r.authorizePluginFlower(ctx); err != nil {
		return nil, nil, err
	}
	if err := r.floretContractError(); err != nil {
		return nil, nil, err
	}
	return r.beginExecutionAdmission(ctx)
}

func (r *run) setFinalizationReason(reason string) {
	if r == nil {
		return
	}
	r.muCancel.Lock()
	r.finalizationReason = strings.TrimSpace(reason)
	r.muCancel.Unlock()
}

func (r *run) getFinalizationReason() string {
	if r == nil {
		return ""
	}
	r.muCancel.Lock()
	v := strings.TrimSpace(r.finalizationReason)
	r.muCancel.Unlock()
	return v
}

func (r *run) recordRuntimeToolCall() {
	if r == nil {
		return
	}
	r.runtimeToolCalls.Add(1)
}

func (r *run) markDetached() {
	if r == nil {
		return
	}
	r.detached.Store(true)
}

func (r *run) isDetached() bool {
	if r == nil {
		return true
	}
	return r.detached.Load()
}

func (r *run) acceptsPresentationUpdates() bool {
	return r != nil && !r.isDetached()
}

func (r *run) acceptsEngineResultProjection() bool {
	return r != nil && !r.isDetached()
}

func (r *run) sendStreamEvent(ev any) {
	if r == nil || ev == nil {
		return
	}

	if !r.acceptsPresentationUpdates() {
		return
	}
	if r.onStreamEvent != nil {
		r.onStreamEvent(ev)
	}
	if r.stream == nil {
		return
	}
	publicEvent, ok := sanitizePublicStreamEvent(ev)
	if !ok {
		return
	}
	if err := r.stream.send(publicEvent); err != nil {
		if r.log != nil {
			r.log.Debug("ai stream sink write failed", "run_id", r.id, "error", err)
		}
	}
}

func sanitizePublicStreamEvent(ev any) (any, bool) {
	blockSet, ok := ev.(streamEventBlockSet)
	if !ok || !isActivityTimelineBlockValue(blockSet.Block) {
		return ev, true
	}
	block, err := SanitizeActivityTimelineBlockValue(blockSet.Block)
	if err != nil {
		return nil, false
	}
	blockSet.Block = block
	return blockSet, true
}

func isActivityTimelineBlockValue(value any) bool {
	switch v := value.(type) {
	case ActivityTimelineBlock:
		return true
	case *ActivityTimelineBlock:
		return v != nil
	case map[string]any:
		return strings.TrimSpace(anyToString(v["type"])) == activityTimelineBlockType
	default:
		return false
	}
}

func (r *run) debug(event string, attrs ...any) {
	if r == nil || r.log == nil {
		return
	}
	event = logsafe.Text(event, 128)
	if event == "" {
		event = "ai.run"
	}
	base := []any{
		"event", event,
		"run_id", logsafe.Text(r.id, 256),
		"thread_id", logsafe.Text(r.threadID, 256),
		"endpoint_id", logsafe.Text(r.endpointID, 256),
		"channel_id", logsafe.Text(r.channelID, 256),
	}
	base = append(base, safeRunLogAttrs(attrs)...)
	r.log.Debug("ai run", base...)
}

func safeRunLogAttrs(attrs []any) []any {
	out := make([]any, 0, len(attrs))
	for i := 0; i < len(attrs); i += 2 {
		key := logsafe.Text(fmt.Sprint(attrs[i]), 128)
		if key == "" {
			key = "attr"
		}
		out = append(out, key)
		if i+1 >= len(attrs) {
			out = append(out, "[missing]")
			continue
		}
		if err, ok := attrs[i+1].(error); ok {
			out = append(out, logsafe.Error(err))
			continue
		}
		out = append(out, redactAnyForLog(key, attrs[i+1], 0))
	}
	return out
}

func normalizeLifecyclePhase(raw string) string {
	phase := strings.TrimSpace(strings.ToLower(raw))
	switch phase {
	case "start", "planning":
		return "planning"
	case "tool_call", "tool", "executing_tools":
		return "executing_tools"
	case "synthesis", "synthesizing":
		return "synthesizing"
	case "end", "finalizing", "finish":
		return "finalizing"
	default:
		if phase == "" {
			return ""
		}
		return phase
	}
}

func (r *run) emitLifecyclePhase(raw string, diag map[string]any) {
	if r == nil {
		return
	}
	phase := normalizeLifecyclePhase(raw)
	if phase == "" {
		return
	}
	now := time.Now()
	r.muLifecycle.Lock()
	if strings.EqualFold(strings.TrimSpace(r.lastLifecyclePhase), phase) && r.lifecycleMinEmitGap > 0 && !r.lastLifecycleAt.IsZero() {
		if now.Sub(r.lastLifecycleAt) < r.lifecycleMinEmitGap {
			r.muLifecycle.Unlock()
			return
		}
	}
	r.lastLifecyclePhase = phase
	r.lastLifecycleAt = now
	r.muLifecycle.Unlock()

	eventDiag := map[string]any{"phase": phase}
	for k, v := range diag {
		eventDiag[k] = v
	}
	r.sendStreamEvent(streamEventLifecyclePhase{
		Type:      "lifecycle-phase",
		MessageID: strings.TrimSpace(r.messageID),
		Phase:     phase,
		Diag:      eventDiag,
	})
}

func (r *run) recordRunDiagnostic(eventType string, streamKind RealtimeStreamKind, payload map[string]any) {
	if r == nil {
		return
	}
	eventType = strings.TrimSpace(eventType)
	if eventType == "" {
		return
	}
	r.debug("ai.run.diagnostic", "diagnostic_type", eventType, "stream_kind", string(streamKind), "payload", payload)
}

func sanitizeLogText(raw string, maxRunes int) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	cleaned := strings.Map(func(r rune) rune {
		switch {
		case r == '\n', r == '\r', r == '\t':
			return ' '
		case r < 0x20 || r == 0x7f:
			return ' '
		default:
			return r
		}
	}, raw)
	cleaned = strings.Join(strings.Fields(cleaned), " ")
	if maxRunes > 0 {
		rs := []rune(cleaned)
		if len(rs) > maxRunes {
			return string(rs[:maxRunes]) + "... (truncated)"
		}
	}
	return cleaned
}

func isSensitiveLogKey(key string) bool {
	k := strings.ToLower(strings.TrimSpace(key))
	if k == "" {
		return false
	}
	direct := map[string]struct{}{
		"content_utf8":   {},
		"content_base64": {},
		"stdin":          {},
		"api_key":        {},
		"apikey":         {},
		"authorization":  {},
		"cookie":         {},
		"set_cookie":     {},
		"password":       {},
		"secret":         {},
		"token":          {},
	}
	if _, ok := direct[k]; ok {
		return true
	}
	return strings.Contains(k, "token") || strings.Contains(k, "secret") || strings.Contains(k, "password") || strings.Contains(k, "api_key")
}

func redactAnyForLog(key string, in any, depth int) any {
	if depth > 4 {
		return "[omitted]"
	}
	if isSensitiveLogKey(key) {
		switch v := in.(type) {
		case string:
			return fmt.Sprintf("[redacted:%d chars]", utf8.RuneCountInString(v))
		case []byte:
			return fmt.Sprintf("[redacted:%d bytes]", len(v))
		default:
			return "[redacted]"
		}
	}
	switch v := in.(type) {
	case string:
		return sanitizeLogText(v, 200)
	case []byte:
		return fmt.Sprintf("[bytes:%d]", len(v))
	case map[string]any:
		out := make(map[string]any, len(v))
		for k, vv := range v {
			out[k] = redactAnyForLog(k, vv, depth+1)
		}
		return out
	case []any:
		limit := len(v)
		if limit > 8 {
			limit = 8
		}
		out := make([]any, 0, 9)
		for i := 0; i < limit; i++ {
			out = append(out, redactAnyForLog("", v[i], depth+1))
		}
		if len(v) > limit {
			out = append(out, fmt.Sprintf("[... %d more items]", len(v)-limit))
		}
		return out
	default:
		return in
	}
}

func redactToolArgsForLog(toolName string, args map[string]any) map[string]any {
	_ = toolName
	if args == nil {
		return map[string]any{}
	}
	out := make(map[string]any, len(args))
	for k, v := range args {
		out[k] = redactAnyForLog(k, v, 0)
	}
	return out
}

func previewAnyForLog(v any, maxRunes int) string {
	if maxRunes <= 0 {
		maxRunes = 512
	}
	switch x := v.(type) {
	case string:
		return sanitizeLogText(x, maxRunes)
	case []byte:
		return sanitizeLogText(string(x), maxRunes)
	}
	b, err := json.Marshal(v)
	if err != nil {
		return sanitizeLogText(fmt.Sprintf("<marshal_error:%v>", err), maxRunes)
	}
	return sanitizeLogText(string(b), maxRunes)
}

var errModelGatewayMissingKey = errors.New("missing provider key")

type resolvedRunModelGateway struct {
	provider        config.AIProvider
	apiKey          string
	providerType    string
	modelName       string
	adapterOverride ModelGateway
	userMessage     string
	err             error
}

func (r *run) resolveModelGatewayForModel(modelID string, providerID string, providerIDOK bool) (resolvedRunModelGateway, error) {
	modelID = strings.TrimSpace(modelID)
	providerID = strings.TrimSpace(providerID)
	if isDesktopModelSourceModelID(modelID) {
		if r.desktopModelSource == nil || !r.desktopModelSource.isConnected() {
			return resolvedRunModelGateway{}, ErrNotConfigured
		}
		_, modelName, _ := strings.Cut(modelID, "/")
		providerCfg := config.AIProvider{
			ID:   DesktopModelSourceProviderType,
			Name: "Desktop",
			Type: DesktopModelSourceProviderType,
		}
		return resolvedRunModelGateway{
			provider:        providerCfg,
			providerType:    DesktopModelSourceProviderType,
			modelName:       strings.TrimSpace(modelName),
			adapterOverride: r.desktopModelSource.ModelGateway(modelID),
		}, nil
	}
	if !providerIDOK || providerID == "" {
		return resolvedRunModelGateway{}, fmt.Errorf("invalid model id %q", modelID)
	}
	_, modelName, _ := strings.Cut(modelID, "/")
	modelName = strings.TrimSpace(modelName)
	if modelName == "" {
		return resolvedRunModelGateway{}, fmt.Errorf("invalid model id %q", modelID)
	}
	if !r.cfg.HasModelProfile() {
		return resolvedRunModelGateway{}, fmt.Errorf("%w: ai not configured", errModelGatewayMissingKey)
	}
	var providerCfg *config.AIProvider
	for i := range r.cfg.Providers {
		p := &r.cfg.Providers[i]
		if strings.TrimSpace(p.ID) != providerID {
			continue
		}
		providerCfg = p
		break
	}
	if providerCfg == nil {
		return resolvedRunModelGateway{}, fmt.Errorf("unknown provider %q", providerID)
	}
	if strings.EqualFold(strings.TrimSpace(providerCfg.Type), platformGatewayProviderType) {
		if r.sessionMeta == nil || strings.TrimSpace(r.sessionMeta.PlatformAIGrant) == "" {
			return resolvedRunModelGateway{}, errors.New("platform AI grant is missing from session metadata")
		}
		// Only trusted control-channel metadata can choose where a platform lease is sent.
		gatewayURL := strings.TrimSpace(r.sessionMeta.PlatformAIGatewayURL)
		alias := modelID
		if _, model, ok := r.cfg.ProviderModelByID(modelID); ok && strings.TrimSpace(model.WireModelName) != "" {
			// A local display profile may name only a public alias; Edge owns its routing.
			alias = strings.TrimSpace(model.WireModelName)
		}
		adapter, err := platformGatewayWithTransport(r.platformHTTPTransport, gatewayURL, r.sessionMeta.PlatformAIGrant, alias, r.sessionMeta.PlatformAIEntitlementVersion)
		if err != nil {
			return resolvedRunModelGateway{}, err
		}
		if _, model, ok := r.cfg.ProviderModelByID(modelID); ok && model.PlatformProtocol != "" {
			adapter.(*platformGatewayProvider).protocol = model.PlatformProtocol
		}
		provider := *providerCfg
		provider.BaseURL = gatewayURL
		return resolvedRunModelGateway{provider: provider, providerType: platformGatewayProviderType, modelName: modelName, adapterOverride: adapter}, nil
	}

	providerDisplay := providerID
	if n := strings.TrimSpace(providerCfg.Name); n != "" {
		providerDisplay = n + " (" + providerID + ")"
	}

	apiKey, available, err := resolveProviderCredential(context.Background(), *providerCfg, r.resolveProviderKey, r.chatGPT)
	if err != nil {
		return resolvedRunModelGateway{}, fmt.Errorf("%w: %v", errModelGatewayMissingKey, err)
	}
	if !available {
		err := fmt.Errorf("missing api key for provider %q", providerID)
		return resolvedRunModelGateway{userMessage: fmt.Sprintf("AI provider %q is missing API key. Open Settings to configure it.", providerDisplay), err: err}, nil
	}

	if !r.supportsModelGatewayProvider(providerCfg) {
		return resolvedRunModelGateway{}, fmt.Errorf("unsupported provider type %q", strings.TrimSpace(providerCfg.Type))
	}
	return resolvedRunModelGateway{
		provider:     *providerCfg,
		apiKey:       strings.TrimSpace(apiKey),
		providerType: strings.ToLower(strings.TrimSpace(providerCfg.Type)),
		modelName:    modelName,
	}, nil
}

func (r *run) appendTextDelta(delta string) error {
	if r == nil || delta == "" {
		return nil
	}
	if !r.acceptsPresentationUpdates() {
		return nil
	}
	if r.needNewTextBlock {
		idx := r.nextBlockIndex
		r.nextBlockIndex++
		r.currentTextBlockIndex = idx
		r.needNewTextBlock = false
		r.persistSetMarkdownBlock(idx)
		r.sendStreamEvent(streamEventBlockStart{Type: "block-start", MessageID: r.messageID, BlockIndex: idx, BlockType: "markdown"})
	}
	r.needNewThinkingBlock = true
	delta = r.normalizeMarkdownDelta(r.currentTextBlockIndex, delta)
	if delta == "" {
		return nil
	}
	r.persistAppendMarkdownDelta(r.currentTextBlockIndex, delta)
	r.sendStreamEvent(streamEventBlockDelta{Type: "block-delta", MessageID: r.messageID, BlockIndex: r.currentTextBlockIndex, Delta: delta})
	return nil
}

func (r *run) appendThinkingDelta(delta string) error {
	if r == nil || delta == "" {
		return nil
	}
	if !r.acceptsPresentationUpdates() {
		return nil
	}
	if r.needNewThinkingBlock || r.currentThinkingBlockIndex < 0 {
		idx := r.nextBlockIndex
		r.nextBlockIndex++
		r.currentThinkingBlockIndex = idx
		r.needNewThinkingBlock = false
		r.needNewTextBlock = true
		r.currentTextBlockIndex = -1
		r.persistSetThinkingBlock(idx)
		r.sendStreamEvent(streamEventBlockStart{Type: "block-start", MessageID: r.messageID, BlockIndex: idx, BlockType: "thinking"})
	}
	delta = r.normalizeThinkingDelta(r.currentThinkingBlockIndex, delta)
	if delta == "" {
		return nil
	}
	r.persistAppendThinkingDelta(r.currentThinkingBlockIndex, delta)
	r.sendStreamEvent(streamEventBlockDelta{Type: "block-delta", MessageID: r.messageID, BlockIndex: r.currentThinkingBlockIndex, Delta: delta})
	return nil
}

func (r *run) normalizeMarkdownDelta(idx int, delta string) string {
	if r == nil || idx < 0 || delta == "" {
		return delta
	}
	r.muAssistant.Lock()
	defer r.muAssistant.Unlock()
	if idx >= len(r.assistantBlocks) {
		return delta
	}
	b, ok := r.assistantBlocks[idx].(*persistedMarkdownBlock)
	if !ok || b == nil || b.Content == "" {
		return delta
	}
	return trimMarkdownDeltaOverlap(b.Content, delta)
}

func (r *run) normalizeThinkingDelta(idx int, delta string) string {
	if r == nil || idx < 0 || delta == "" {
		return delta
	}
	r.muAssistant.Lock()
	defer r.muAssistant.Unlock()
	if idx >= len(r.assistantBlocks) {
		return delta
	}
	b, ok := r.assistantBlocks[idx].(*persistedThinkingBlock)
	if !ok || b == nil || b.Content == "" {
		return delta
	}
	return trimMarkdownDeltaOverlap(b.Content, delta)
}

func trimMarkdownDeltaOverlap(existing string, delta string) string {
	if existing == "" || delta == "" {
		return delta
	}
	existingRunes := []rune(existing)
	deltaRunes := []rune(delta)
	if len(existingRunes) == 0 || len(deltaRunes) == 0 {
		return delta
	}

	maxOverlap := len(deltaRunes)
	if len(existingRunes) < maxOverlap {
		maxOverlap = len(existingRunes)
	}
	if maxOverlap > 400 {
		maxOverlap = 400
	}
	for overlap := maxOverlap; overlap >= 24; overlap-- {
		if string(existingRunes[len(existingRunes)-overlap:]) == string(deltaRunes[:overlap]) {
			if overlap == len(deltaRunes) {
				return ""
			}
			return string(deltaRunes[overlap:])
		}
	}
	// Keep tiny chunks untouched unless they are exact suffix duplicates.
	if len(deltaRunes) <= 24 && strings.HasSuffix(existing, delta) {
		return ""
	}
	return delta
}

func (r *run) hasNonEmptyAssistantText() bool {
	if r == nil {
		return false
	}
	r.muAssistant.Lock()
	defer r.muAssistant.Unlock()
	for _, blk := range r.assistantBlocks {
		if assistantVisibleTextFromBlock(blk) != "" {
			return true
		}
	}
	return false
}

func normalizeCanonicalMarkdownText(text string) string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n")
	return strings.TrimSpace(text)
}

func (r *run) setCanonicalMarkdownCandidate(text string) {
	if r == nil {
		return
	}
	if !r.acceptsEngineResultProjection() {
		return
	}
	text = normalizeCanonicalMarkdownText(text)
	if text == "" {
		return
	}
	r.muAssistant.Lock()
	defer r.muAssistant.Unlock()
	if strings.TrimSpace(r.assistantAnswer.CanonicalMarkdown) == text {
		return
	}
	r.assistantAnswer.CanonicalMarkdown = text
}

func (r *run) canonicalMarkdownTextSnapshot(fallback string) string {
	if r == nil {
		return ""
	}
	r.muAssistant.Lock()
	canonical := strings.TrimSpace(r.assistantAnswer.CanonicalMarkdown)
	r.muAssistant.Unlock()
	if canonical == "" {
		return normalizeCanonicalMarkdownText(fallback)
	}
	return canonical
}

func (r *run) nonEmptyMarkdownBlockIndicesLocked() []int {
	if r == nil {
		return nil
	}
	idxs := make([]int, 0, len(r.assistantBlocks))
	for i, blk := range r.assistantBlocks {
		block, ok := blk.(*persistedMarkdownBlock)
		if !ok || block == nil || strings.TrimSpace(block.Content) == "" {
			continue
		}
		idxs = append(idxs, i)
	}
	return idxs
}

func (r *run) trailingConcreteBlockIndexLocked() int {
	if r == nil {
		return -1
	}
	for i := len(r.assistantBlocks) - 1; i >= 0; i-- {
		if r.assistantBlocks[i] == nil {
			continue
		}
		return i
	}
	return -1
}

func (r *run) trailingEmptyMarkdownBlockIndexLocked() int {
	idx := r.trailingConcreteBlockIndexLocked()
	if idx < 0 {
		return -1
	}
	block, ok := r.assistantBlocks[idx].(*persistedMarkdownBlock)
	if !ok || block == nil || strings.TrimSpace(block.Content) != "" {
		return -1
	}
	return idx
}

func (r *run) appendCanonicalMarkdownBlockLocked(canonical string) assistantMarkdownUpdate {
	target := len(r.assistantBlocks)
	r.persistEnsureIndex(target)
	r.assistantBlocks[target] = &persistedMarkdownBlock{Type: "markdown", Content: canonical}
	if r.nextBlockIndex <= target {
		r.nextBlockIndex = target + 1
	}
	return assistantMarkdownUpdate{
		index: target,
		start: true,
		block: persistedMarkdownBlock{Type: "markdown", Content: canonical},
	}
}

func (r *run) reconcileCanonicalMarkdownMessage(source canonicalMarkdownSource, fallback string) bool {
	if r == nil {
		return false
	}
	if !r.acceptsEngineResultProjection() {
		return false
	}
	canonical := r.canonicalMarkdownTextSnapshot(fallback)
	if canonical == "" {
		return false
	}

	r.muAssistant.Lock()
	var update assistantMarkdownUpdate
	hasUpdate := false
	visible := r.nonEmptyMarkdownBlockIndicesLocked()
	switch len(visible) {
	case 0:
		if idx := r.trailingEmptyMarkdownBlockIndexLocked(); idx >= 0 {
			block := r.assistantBlocks[idx].(*persistedMarkdownBlock)
			block.Content = canonical
			update = assistantMarkdownUpdate{
				index: idx,
				block: persistedMarkdownBlock{Type: "markdown", Content: canonical},
			}
			hasUpdate = true
			break
		}
		update = r.appendCanonicalMarkdownBlockLocked(canonical)
		hasUpdate = true
	case 1:
		idx := visible[0]
		if r.trailingConcreteBlockIndexLocked() != idx {
			break
		}
		block, ok := r.assistantBlocks[idx].(*persistedMarkdownBlock)
		if !ok || block == nil {
			r.muAssistant.Unlock()
			return false
		}
		if strings.TrimSpace(block.Content) != canonical {
			block.Content = canonical
			update = assistantMarkdownUpdate{
				index: idx,
				block: persistedMarkdownBlock{Type: "markdown", Content: canonical},
			}
			hasUpdate = true
		}
	}
	r.muAssistant.Unlock()

	if !hasUpdate {
		return false
	}
	if update.start {
		r.sendStreamEvent(streamEventBlockStart{
			Type:       "block-start",
			MessageID:  r.messageID,
			BlockIndex: update.index,
			BlockType:  "markdown",
		})
	}
	r.sendStreamEvent(streamEventBlockSet{
		Type:       "block-set",
		MessageID:  r.messageID,
		BlockIndex: update.index,
		Block:      update.block,
	})
	return true
}

func (r *run) sessionMetaForTool() (*session.Meta, error) {
	if r == nil {
		return nil, errors.New("nil run")
	}
	if r.sessionMeta == nil {
		return nil, errors.New("missing run session metadata")
	}
	metaCopy := *r.sessionMeta
	return &metaCopy, nil
}

func (r *run) ensureAssistantErrorMessage(errMsg string) {
	if r == nil {
		return
	}
	if r.hasNonEmptyAssistantText() {
		return
	}
	msg := strings.TrimSpace(errMsg)
	if msg == "" {
		msg = "AI run failed."
	}
	_ = r.appendTextDelta("Run failed: " + msg)
}

func (r *run) failRun(errMsg string, cause error) error {
	return r.failRunWithCode("", errMsg, cause)
}

func (r *run) failRunWithCode(code string, errMsg string, cause error) error {
	if r == nil {
		if cause != nil {
			return cause
		}
		msg := strings.TrimSpace(errMsg)
		if msg == "" {
			msg = "AI error"
		}
		return errors.New(msg)
	}

	code = strings.TrimSpace(code)
	if code == "" {
		code = classifyRunFailureCode(cause, "")
	}
	msg := strings.TrimSpace(errMsg)
	if msg == "" && cause != nil {
		msg = strings.TrimSpace(cause.Error())
	}
	msg = userFacingRunError(code, msg)
	if msg == "" {
		msg = "AI error"
	}

	r.ensureAssistantErrorMessage(msg)
	if strings.TrimSpace(r.getFinalizationReason()) == "" {
		r.setFinalizationReason("error")
	}
	r.sendStreamEvent(streamEventError{Type: "error", MessageID: r.messageID, Error: msg})
	r.emitLifecyclePhase("ended", map[string]any{"reason": "error"})
	r.sendStreamEvent(streamEventMessageEnd{Type: "message-end", MessageID: r.messageID})

	if cause != nil {
		return cause
	}
	return errors.New(msg)
}

func isMutatingInvocation(toolName string, args map[string]any) bool {
	return aitools.IsMutatingForInvocation(toolName, args)
}

type toolCallOutcome struct {
	effectUncertain       bool
	executionFacts        toolExecutionFacts
	cancellationConfirmed bool
	dispatchErr           error
	Success               bool
	ToolName              string
	Args                  map[string]any
	Result                any
	Pending               *PendingToolResult
	ToolError             *aitools.ToolError
	Attachments           []ToolAttachment
}

type toolExecutionOutput struct {
	facts       toolExecutionFacts
	TargetID    string
	Payload     any
	Attachments []ToolAttachment
}

type toolActivityUpdater func(activity *fltools.ActivityPresentation, metadata map[string]any)

const (
	toolCallStatusRunning = "running"
)

func toolStartActivityPresentation(toolName string, args map[string]any) *fltools.ActivityPresentation {
	toolName = strings.TrimSpace(toolName)
	activity := floretActivityForToolCall(toolName, args)
	if activity == nil {
		label := toolName
		if label == "" {
			label = "tool"
		}
		activity = &fltools.ActivityPresentation{
			Label:    label,
			Renderer: fltools.ActivityRendererStructured,
			Payload:  fltools.StructuredActivityPayload{},
		}
	}
	activity = cloneActivityPresentation(activity)
	if toolName == "terminal_exec" && strings.TrimSpace(anyToString(args["command"])) == "" {
		activity.Label = toolName
	}
	activity = fltools.FinalizeActivityPresentation(activity, toolCallStatusRunning)
	return contractSafeActivityPresentation(activity)
}

func cloneActivityPresentation(in *fltools.ActivityPresentation) *fltools.ActivityPresentation {
	return fltools.CloneActivityPresentation(in)
}

func cloneAnyMap(in map[string]any) map[string]any {
	if in == nil {
		return map[string]any{}
	}
	out := make(map[string]any, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

type floretToolExecutionAuthorization struct {
	toolID            string
	toolName          string
	effectAttemptID   string
	snapshotID        string
	epoch             string
	decision          ApprovalDecisionKind
	approvalSatisfied bool
}

type floretToolExecutionAuthorizationContextKey struct{}

func contextWithFloretToolExecutionAuthorization(
	ctx context.Context,
	toolID string,
	toolName string,
	effectAttemptID string,
	snapshot PermissionSnapshot,
	decision ApprovalDecisionKind,
	approvalSatisfied bool,
	hostContext map[string]string,
) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	return context.WithValue(ctx, floretToolExecutionAuthorizationContextKey{}, floretToolExecutionAuthorization{
		toolID:            strings.TrimSpace(toolID),
		toolName:          strings.TrimSpace(toolName),
		effectAttemptID:   strings.TrimSpace(effectAttemptID),
		snapshotID:        strings.TrimSpace(snapshot.SnapshotID),
		epoch:             permissionSurfaceEpoch(snapshot),
		decision:          decision,
		approvalSatisfied: approvalSatisfied,
	})
}

func floretToolExecutionAuthorizationFromContext(ctx context.Context, toolID string, toolName string) (floretToolExecutionAuthorization, bool) {
	if ctx == nil {
		return floretToolExecutionAuthorization{}, false
	}
	auth, ok := ctx.Value(floretToolExecutionAuthorizationContextKey{}).(floretToolExecutionAuthorization)
	if !ok {
		return floretToolExecutionAuthorization{}, false
	}
	if strings.TrimSpace(auth.toolID) != strings.TrimSpace(toolID) || strings.TrimSpace(auth.toolName) != strings.TrimSpace(toolName) {
		return floretToolExecutionAuthorization{}, false
	}
	return auth, true
}

func (r *run) handleToolCall(ctx context.Context, toolID string, toolName string, args map[string]any, activityUpdaters ...toolActivityUpdater) (*toolCallOutcome, error) {
	toolID = strings.TrimSpace(toolID)
	if toolID == "" {
		var err error
		toolID, err = newToolID()
		if err != nil {
			return nil, err
		}
	}
	toolName = strings.TrimSpace(toolName)
	if toolName == "" {
		return nil, errors.New("missing tool_name")
	}
	if r.isDetached() || r.requireExecutionOpen() != nil {
		return &toolCallOutcome{
			Success:  false,
			ToolName: toolName,
			Args:     cloneAnyMap(args),
			ToolError: &aitools.ToolError{
				Code:      aitools.ErrorCodeCanceled,
				Message:   "Run was canceled",
				Retryable: false,
			},
		}, nil
	}
	if args == nil {
		args = map[string]any{}
	}
	if toolName == "terminal_exec" {
		args = normalizeTerminalExecArgs(args)
	}
	r.recordRuntimeToolCall()

	outcome := &toolCallOutcome{
		Success:   false,
		ToolName:  toolName,
		Args:      cloneAnyMap(args),
		ToolError: nil,
	}
	mutating := strings.HasPrefix(toolName, "mcp_") || isMutatingInvocation(toolName, args)

	r.debug("ai.run.tool.call",
		"tool_id", toolID,
		"tool_name", toolName,
		"args_preview", previewAnyForLog(redactToolArgsForLog(toolName, args), 512),
	)

	setToolError := func(toolErr *aitools.ToolError, partialResult any) {
		if toolErr == nil {
			toolErr = &aitools.ToolError{Code: aitools.ErrorCodeUnknown, Message: "Tool failed"}
		}
		toolErr.Normalize()
		outcome.Success = false
		outcome.Result = partialResult
		outcome.ToolError = toolErr
		r.debug("ai.run.tool.result",
			"tool_id", toolID,
			"tool_name", toolName,
			"status", "error",
			"error_code", string(toolErr.Code),
			"error", sanitizeLogText(toolErr.Message, 256),
		)
		if r.log != nil {
			runID, threadID, turnID := r.floretCanonicalIdentity()
			r.log.Warn("ai tool call failed",
				"run_id", runID,
				"thread_id", threadID,
				"turn_id", turnID,
				"channel_id", r.channelID,
				"endpoint_id", r.endpointID,
				"tool_id", toolID,
				"tool_name", logsafe.Text(toolName, 128),
				"error_code", logsafe.Text(string(toolErr.Code), 128),
				"error", logsafe.Text(toolErr.Message, 512),
			)
		}
	}

	// Detached runs are hard-canceled (e.g. replaced by a new user turn). Prevent them from
	// mutating the workspace even if some tool calls were already queued.
	if r.isDetached() && mutating {
		setToolError(&aitools.ToolError{Code: aitools.ErrorCodeCanceled, Message: "Run was canceled", Retryable: false}, nil)
		return outcome, nil
	}

	meta, err := r.sessionMetaForTool()
	if err != nil {
		toolErr := aitools.ClassifyError(err)
		setToolError(toolErr, nil)
		return outcome, nil
	}

	var activityUpdater toolActivityUpdater
	if len(activityUpdaters) > 0 {
		activityUpdater = activityUpdaters[0]
	}
	if isComputerUseTool(toolName) && activityUpdater != nil {
		ctx = context.WithValue(ctx, computerProgressKey{}, func(target TargetDescriptor, mode, reason string) {
			activity := toolStartActivityPresentation(toolName, args)
			var metadata map[string]any
			activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_target", ResourceRef: target.ID, Label: target.DisplayName})
			if target.Kind == "browser.connected" || target.Kind == "browser.managed" {
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "browser_source", Label: "Browser", Value: target.Kind})
			}
			if mode == "foreground" {
				if reason == "application_may_activate" {
					activity.Description = "The selected application may become active during this action"
				} else {
					activity.Description = "Using the selected application window for native input"
				}
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "execution_mode", Label: "mode", Value: mode})
				metadata = map[string]any{"execution_mode": mode}
			}
			activityUpdater(activity, metadata)
		})
	}

	if toolName == "terminal_exec" {
		terminalOutcome, terminalErr := r.handleTerminalExecProcessTool(ctx, meta, toolID, args, activityUpdater)
		outcome = terminalOutcome
		if terminalErr != nil {
			setToolError(terminalErr, terminalOutcome.Result)
			return outcome, nil
		}
		return terminalOutcome, nil
	}

	r.debug("ai.run.tool.exec.start", "tool_id", toolID, "tool_name", toolName)
	result, toolErrRaw := r.execTool(ctx, meta, toolID, toolName, args)
	outcome.executionFacts = toolExecutionFacts{callID: toolID, toolName: toolName,
		completed: !errors.Is(toolErrRaw, context.Canceled) && !errors.Is(toolErrRaw, context.DeadlineExceeded) && !errors.Is(toolErrRaw, errComputerEffectUnknown) && !errors.Is(toolErrRaw, errBrowserOutcomeUnknown) && !errors.Is(toolErrRaw, errMCPEffectUnknown) && !errors.Is(toolErrRaw, tessiven.ErrOutcomeUnknown)}
	if target, ok := result.(toolExecutionOutput); ok {
		outcome.executionFacts.targetID = target.TargetID
		outcome.executionFacts.completedActions = append([]string(nil), target.facts.completedActions...)
		outcome.executionFacts.needsObservation = target.facts.needsObservation || (isComputerUseTool(toolName) && mutating)
	}

	if toolErrRaw != nil {
		var deferred *ruleDeferral
		if errors.As(toolErrRaw, &deferred) {
			if meta == nil || !meta.CanRead {
				setToolError(&aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "Project rules cannot be delivered without read permission; no files changed."}, nil)
				return outcome, nil
			}
			outcome.Success, outcome.Result = true, deferred
			return outcome, nil
		}
		if errors.Is(toolErrRaw, errSharedUncertain) {
			outcome.effectUncertain = true
			outcome.executionFacts.completed = false
			setToolError(&aitools.ToolError{Code: aitools.ErrorCodeUnknown, Message: errSharedUncertain.Error()}, nil)
			return outcome, nil
		}
		if toolName == "extension_change" && errors.Is(toolErrRaw, errExtensionUnconfirmed) {
			outcome.effectUncertain = true
			outcome.executionFacts.completed = false
			setToolError(&aitools.ToolError{Code: aitools.ErrorCodeUnknown, Message: "Extension change unconfirmed; query the original target before retrying.", Retryable: false}, nil)
			return outcome, nil
		}
		var cancellationFailure *subagentCancellationError
		if errors.As(toolErrRaw, &cancellationFailure) {
			outcome.effectUncertain = true
			outcome.executionFacts.completed = false
			setToolError(&aitools.ToolError{Code: aitools.ErrorCodeUnknown, Message: cancellationFailure.Error(), Retryable: false}, result)
			return outcome, nil
		}
		var patchFailure *patchApplyError
		if errors.As(toolErrRaw, &patchFailure) {
			outcome.effectUncertain = patchFailure.attempted
			outcome.executionFacts.completed = !patchFailure.attempted
			setToolError(patchToolError(patchFailure), result)
			return outcome, nil
		}
		var partial any
		var documentError *tessiven.ValidationError
		if errors.As(toolErrRaw, &documentError) {
			partial = tessiven.Validation{Diagnostics: documentError.Diagnostics}
		}
		if strings.HasPrefix(toolName, "mcp_") {
			partial = result
		}
		if target, ok := result.(toolExecutionOutput); ok {
			partial = target.Payload
			outcome.Attachments = append([]ToolAttachment(nil), target.Attachments...)
		}
		if errors.Is(toolErrRaw, errComputerEffectUnknown) || errors.Is(toolErrRaw, errBrowserOutcomeUnknown) || errors.Is(toolErrRaw, errMCPEffectUnknown) || errors.Is(toolErrRaw, tessiven.ErrOutcomeUnknown) {
			outcome.effectUncertain = true
			setToolError(&aitools.ToolError{Code: aitools.ErrorCodeUnknown, Message: "The external effect outcome is unconfirmed.", Retryable: false}, partial)
			return outcome, nil
		}
		if errors.Is(toolErrRaw, context.Canceled) {
			// A returned local read only observed bytes; canceling it has no
			// uncertain process effect. Command execution still requires exit proof.
			outcome.cancellationConfirmed = toolName == "terminal_read" && !r.shouldRouteTargetTool(toolName) || errors.Is(toolErrRaw, errSubagentWaitStopped)
			setToolError(&aitools.ToolError{Code: aitools.ErrorCodeCanceled, Message: "Canceled", Retryable: false}, partial)
			return outcome, nil
		}
		if errors.Is(toolErrRaw, context.DeadlineExceeded) {
			toolErr := aitools.ClassifyError(toolErrRaw)
			setToolError(toolErr, partial)
			return outcome, nil
		}
		var navigationErr *computerNavigationError
		if errors.As(toolErrRaw, &navigationErr) {
			setToolError(&aitools.ToolError{Code: navigationErr.code, Message: navigationErr.Error(), Retryable: false}, partial)
			return outcome, nil
		}
		var startup *TargetStartupError
		if isComputerUseTool(toolName) && errors.As(toolErrRaw, &startup) {
			switch startup.Code {
			case "TARGET_CONNECTION_REQUIRED", "TARGET_PERMISSION_REQUIRED", "TARGET_SETUP_REQUIRED", "TARGET_NOT_READY", "TARGET_EXECUTOR_UNAVAILABLE":
				failure := &targetToolPolicyError{code: strings.ToLower(startup.Code)}
				if startup.Code == "TARGET_NOT_READY" && strings.HasPrefix(startup.Reason, "browser_source_") {
					failure.repairAction = "check_managed_browser"
				}
				setToolError(aitools.ClassifyError(failure), partial)
				return outcome, nil
			}
		}
		var scriptErr *computerScriptExecutionError
		if errors.As(toolErrRaw, &scriptErr) {
			setToolError(&aitools.ToolError{Code: computerScriptErrorCode(scriptErr.code), Message: scriptErr.Error(), Retryable: false}, partial)
			return outcome, nil
		}
		toolErr := aitools.ClassifyError(toolErrRaw)
		if isComputerUseTool(toolName) && toolErr.Code == aitools.ErrorCodeUnknown {
			toolErr.Code = aitools.ErrorCodeTargetActionFailed
			if toolName == "computer_exec" {
				toolErr.Code = aitools.ErrorCodeScriptFailed
			}
		}
		setToolError(toolErr, partial)
		return outcome, nil
	}
	if target, ok := result.(toolExecutionOutput); ok {
		if r.publishComputerFrame != nil && len(target.Attachments) > 0 {
			for _, attachment := range target.Attachments {
				if strings.HasPrefix(attachment.ResourceRef, "computer://") {
					r.publishComputerFrame(FlowerComputerFrame{ThreadID: r.threadID, SessionID: r.id, TargetID: target.TargetID, ResourceRef: attachment.ResourceRef, SHA256: attachment.SHA256, MIMEType: attachment.MIMEType, Sequence: uint64(time.Now().UnixNano()), CapturedAtMS: time.Now().UnixMilli()})
					break
				}
			}
		}
		result = target.Payload
		outcome.Attachments = append([]ToolAttachment(nil), target.Attachments...)
	}

	r.debug("ai.run.tool.result",
		"tool_id", toolID,
		"tool_name", toolName,
		"status", "success",
		"result_preview", previewAnyForLog(redactAnyForLog("", result, 0), 512),
	)

	outcome.Success = true
	outcome.Result = result
	outcome.ToolError = nil
	return outcome, nil
}

func (r *run) persistEnsureIndex(idx int) {
	if r == nil || idx < 0 {
		return
	}
	for len(r.assistantBlocks) <= idx {
		r.assistantBlocks = append(r.assistantBlocks, nil)
	}
}

func (r *run) ensureAssistantMessageStarted() bool {
	if r == nil || strings.TrimSpace(r.messageID) == "" {
		return false
	}

	started := false
	r.muAssistant.Lock()
	if len(r.assistantBlocks) == 0 {
		r.assistantCreatedAtUnixMs = time.Now().UnixMilli()
		r.assistantBlocks = []any{&persistedMarkdownBlock{Type: "markdown", Content: ""}}
		started = true
	}
	r.muAssistant.Unlock()

	if !started {
		return false
	}

	r.nextBlockIndex = 1
	r.currentTextBlockIndex = 0
	r.needNewTextBlock = false
	r.currentThinkingBlockIndex = -1
	r.needNewThinkingBlock = false
	r.sendStreamEvent(streamEventMessageStart{Type: "message-start", MessageID: r.messageID})
	r.sendStreamEvent(streamEventBlockStart{Type: "block-start", MessageID: r.messageID, BlockIndex: 0, BlockType: "markdown"})
	return true
}

func (r *run) persistSetMarkdownBlock(idx int) {
	if r == nil || idx < 0 {
		return
	}
	r.muAssistant.Lock()
	defer r.muAssistant.Unlock()
	r.persistEnsureIndex(idx)
	r.assistantBlocks[idx] = &persistedMarkdownBlock{Type: "markdown", Content: ""}
}

func (r *run) persistSetThinkingBlock(idx int) {
	if r == nil || idx < 0 {
		return
	}
	r.muAssistant.Lock()
	defer r.muAssistant.Unlock()
	r.persistEnsureIndex(idx)
	r.assistantBlocks[idx] = &persistedThinkingBlock{Type: "thinking"}
}

func (r *run) persistAppendMarkdownDelta(idx int, delta string) {
	if r == nil || idx < 0 || delta == "" {
		return
	}
	r.muAssistant.Lock()
	defer r.muAssistant.Unlock()
	if idx >= len(r.assistantBlocks) {
		return
	}
	if b, ok := r.assistantBlocks[idx].(*persistedMarkdownBlock); ok && b != nil {
		b.Content += delta
	}
}

func (r *run) persistAppendThinkingDelta(idx int, delta string) {
	if r == nil || idx < 0 || delta == "" {
		return
	}
	r.muAssistant.Lock()
	defer r.muAssistant.Unlock()
	if idx >= len(r.assistantBlocks) {
		return
	}
	if b, ok := r.assistantBlocks[idx].(*persistedThinkingBlock); ok && b != nil {
		b.Content += delta
	}
}

func normalizeSnapshotMessageStatus(status string) string {
	switch strings.TrimSpace(strings.ToLower(status)) {
	case "sending":
		return "sending"
	case "streaming":
		return "streaming"
	case "error":
		return "error"
	case "canceled":
		return "canceled"
	case "complete":
		return "complete"
	default:
		return ""
	}
}

func (r *run) snapshotAssistantMessageJSONWithStatus(status string) (string, string, int64, error) {
	if r == nil {
		return "", "", 0, errors.New("nil run")
	}
	if strings.TrimSpace(r.messageID) == "" {
		return "", "", 0, errors.New("missing message_id")
	}

	r.muAssistant.Lock()
	if len(r.assistantBlocks) == 0 {
		if strings.TrimSpace(strings.ToLower(status)) != "canceled" {
			r.muAssistant.Unlock()
			return "", "", 0, errors.New("assistant blocks unavailable")
		}
		r.assistantCreatedAtUnixMs = time.Now().UnixMilli()
		r.assistantBlocks = []any{&persistedMarkdownBlock{Type: "markdown", Content: ""}}
	}
	blocks := make([]any, 0, len(r.assistantBlocks))
	lastConcrete := -1
	for _, blk := range r.assistantBlocks {
		block := any(&persistedMarkdownBlock{Type: "markdown", Content: ""})
		switch v := blk.(type) {
		case nil:
		case *persistedMarkdownBlock:
			if v != nil {
				cp := *v
				block = &cp
				if strings.TrimSpace(v.Content) != "" {
					lastConcrete = len(blocks)
				}
			}
		case *persistedThinkingBlock:
			if v != nil {
				cp := *v
				block = &cp
				lastConcrete = len(blocks)
			}
		default:
			block = v
			lastConcrete = len(blocks)
		}
		blocks = append(blocks, block)
	}
	if lastConcrete >= 0 {
		blocks = blocks[:lastConcrete+1]
	} else {
		blocks = nil
	}
	assistantAt := r.assistantCreatedAtUnixMs
	r.muAssistant.Unlock()

	msg := persistedMessage{
		ID:        r.messageID,
		TurnID:    r.turnID,
		Role:      "assistant",
		Blocks:    blocks,
		Status:    normalizeSnapshotMessageStatus(status),
		Timestamp: assistantAt,
	}
	if msg.Status == "" {
		return "", "", 0, fmt.Errorf("unsupported assistant snapshot status %q", strings.TrimSpace(status))
	}
	b, err := json.Marshal(msg)
	if err != nil {
		return "", "", 0, err
	}

	var sb strings.Builder
	for _, blk := range blocks {
		text := assistantVisibleTextFromBlock(blk)
		if text == "" {
			continue
		}
		if sb.Len() > 0 {
			sb.WriteString("\n\n")
		}
		sb.WriteString(text)
	}

	assistantText := strings.TrimSpace(sb.String())
	if assistantText == "" {
		assistantText = r.canonicalMarkdownTextSnapshot("")
	}
	return string(b), assistantText, assistantAt, nil
}

func (r *run) snapshotAssistantMessageJSON() (string, string, int64, error) {
	return r.snapshotAssistantMessageJSONWithStatus("complete")
}

func assistantVisibleTextFromBlock(block any) string {
	switch v := block.(type) {
	case *persistedMarkdownBlock:
		if v == nil {
			return ""
		}
		return strings.TrimSpace(v.Content)
	case persistedMarkdownBlock:
		return strings.TrimSpace(v.Content)
	case map[string]any:
		return firstNonEmptyString(anyToString(v["content"]), anyToString(v["text"]))
	case map[string]string:
		return firstNonEmptyString(v["content"], v["text"])
	default:
		return ""
	}
}

func toAnySlice(value any) []any {
	switch v := value.(type) {
	case []any:
		return v
	case []map[string]any:
		out := make([]any, 0, len(v))
		for _, item := range v {
			out = append(out, item)
		}
		return out
	default:
		return nil
	}
}

func (r *run) execTool(ctx context.Context, meta *session.Meta, toolID string, toolName string, args map[string]any) (any, error) {
	if err := r.authorizeAutomationTool(ctx, toolName); err != nil {
		return nil, err
	}
	authorizationSnapshot, _, err := r.authorizeToolExecutionFromSnapshot(ctx, toolID, toolName)
	if err != nil {
		return nil, err
	}
	ctx = contextWithToolAuthorizationSnapshot(ctx, authorizationSnapshot)
	if r.pluginFlower != nil {
		if err := r.authorizePluginFlower(ctx); err != nil {
			return nil, err
		}
		ctx = context.WithValue(ctx, pluginMCPAuthorityKey{}, r.pluginFlower)
		if toolName == pluginMCPResourcesTool {
			return r.callPluginMCPResource(ctx, args)
		}
		for _, tool := range r.pluginFlower.tools {
			if tool.Name == toolName {
				return r.pluginFlower.invoke(ctx, toolName, args)
			}
		}
	}
	if strings.HasPrefix(toolName, "mcp_") {
		if err := requireRWX(meta); err != nil {
			return nil, err
		}
		return r.callMCPWithImages(ctx, toolName, args)
	}
	if isThreadQueryTool(toolName) {
		// Thread query permissions are independent of extension management.
		if r.host.queryThreads == nil {
			return nil, errors.New("thread query is unavailable")
		}
		return r.host.queryThreads(ctx, meta, toolName, args)
	}
	if isExtensionTool(toolName) {
		return r.execExtension(ctx, toolName, args)
	}
	if sharedTerminalTool(toolName) {
		return r.execSharedTerminal(ctx, toolName, args)
	}
	if strings.HasPrefix(toolName, "automation_") {
		return r.execAutomationTool(ctx, meta, toolName, args)
	}
	if strings.HasPrefix(toolName, "app_author_") {
		return r.execPluginAuthorTool(ctx, meta, toolName, args)
	}
	if strings.HasPrefix(toolName, "tessiven_") {
		return r.execTessivenTool(ctx, meta, toolName, args)
	}
	if toolName == "image_read" {
		return r.toolImageRead(ctx, meta, toolID, args)
	}
	if r.shouldRouteTargetTool(toolName) {
		return r.execTargetTool(ctx, toolID, toolName, args)
	}
	switch toolName {
	case "parent_file_copy":
		runID, threadID, _ := r.floretCanonicalIdentity()
		if runID == "" || threadID != r.threadID || r.host.copyParentFile == nil {
			return nil, errReadPermissionDenied
		}
		return r.host.copyParentFile(ctx, meta, threadID, anyToString(args["file_path"]))
	case "attachment_materialize":
		return r.toolAttachmentMaterialize(ctx, meta, anyToString(args["locator"]))
	case "attachment_read":
		if meta == nil || !meta.CanRead {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "read permission denied"}
		}
		var p attachmentReadArgs
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		return r.toolAttachmentRead(ctx, meta, p)

	case "file_read", "file_read_many", "path_find", "file_search", "file_write", "file_apply_patch":
		return r.executeWorkspaceFile(ctx, meta, toolName, args)
	case "file_present":
		if err := requireRead(meta); err != nil {
			return nil, err
		}
		return r.presentFile(ctx, anyToString(args["file_path"]), anyToString(args["title"]))

	case "terminal_exec":
		return nil, errors.New("terminal_exec must be executed through the hosted terminal process lifecycle")

	case "terminal_read":
		if !session.AllowsProcessLaunch(meta) {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "process permission denied: write and execute permissions required"}
		}
		var p struct {
			ProcessID   string `json:"process_id"`
			Description string `json:"description"`
			AfterSeq    int64  `json:"after_seq"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		description := strings.TrimSpace(p.Description)
		if utf8.RuneCountInString(description) > terminalDescriptionMaxRunes {
			return nil, errors.New("invalid args: description is too long")
		}
		return r.toolTerminalRead(ctx, p.ProcessID, p.AfterSeq)

	case "terminal_write":
		if !session.AllowsProcessLaunch(meta) {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "process permission denied: write and execute permissions required"}
		}
		var p struct {
			ProcessID   string `json:"process_id"`
			Input       string `json:"input"`
			Description string `json:"description"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		if utf8.RuneCountInString(strings.TrimSpace(p.Description)) > terminalDescriptionMaxRunes {
			return nil, errors.New("invalid args: description is too long")
		}
		return r.toolTerminalWrite(p.ProcessID, p.Input)

	case "terminal_terminate":
		if !session.AllowsProcessLaunch(meta) {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "process permission denied: write and execute permissions required"}
		}
		var p struct {
			ProcessID   string `json:"process_id"`
			Description string `json:"description"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		description := strings.TrimSpace(p.Description)
		if utf8.RuneCountInString(description) > terminalDescriptionMaxRunes {
			return nil, errors.New("invalid args: description is too long")
		}
		return r.toolTerminalTerminate(ctx, p.ProcessID)

	case "okf_get_index":
		if meta == nil || !meta.CanRead {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "read permission denied"}
		}
		var p struct {
			Section string `json:"section"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		return okf.Index(okf.IndexRequest{Section: p.Section})

	case "okf_search":
		if meta == nil || !meta.CanRead {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "read permission denied"}
		}
		var p struct {
			Query      string   `json:"query"`
			MaxResults int      `json:"max_results"`
			Type       string   `json:"type"`
			Tags       []string `json:"tags"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		query := strings.TrimSpace(p.Query)
		if query == "" {
			return nil, errors.New("missing query")
		}
		return okf.Search(okf.SearchRequest{
			Query:      query,
			MaxResults: p.MaxResults,
			Type:       p.Type,
			Tags:       p.Tags,
		})

	case "okf_open":
		if meta == nil || !meta.CanRead {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "read permission denied"}
		}
		var p struct {
			ConceptID       string `json:"concept_id"`
			Path            string `json:"path"`
			Section         string `json:"section"`
			IncludeEvidence bool   `json:"include_evidence"`
			BodyOffset      int    `json:"body_offset"`
			BodyLimit       int    `json:"body_limit"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		return okf.Open(okf.OpenRequest{
			ConceptID:       p.ConceptID,
			Path:            p.Path,
			Section:         p.Section,
			IncludeEvidence: p.IncludeEvidence,
			BodyOffset:      p.BodyOffset,
			BodyLimit:       p.BodyLimit,
		})

	case "skill_use":
		if meta == nil || !meta.CanExecute {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "execute permission denied"}
		}
		var p struct {
			Name   string `json:"name"`
			Reason string `json:"reason"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		name := strings.TrimSpace(p.Name)
		if name == "" {
			return nil, errors.New("missing name")
		}
		reason := strings.TrimSpace(p.Reason)
		activation, alreadyActive, err := r.activateSkill(ctx, name)
		if err != nil {
			return nil, err
		}
		out := map[string]any{
			"name":             activation.Name,
			"activation_id":    activation.ActivationID,
			"already_active":   alreadyActive,
			"content":          activation.Content,
			"content_ref":      activation.ContentRef,
			"root_dir":         activation.RootDir,
			"permission_hints": activation.PermissionHints,
		}
		if reason != "" {
			out["reason"] = reason
		}
		if len(activation.Dependencies) > 0 {
			deps := make([]map[string]any, 0, len(activation.Dependencies))
			for _, dep := range activation.Dependencies {
				deps = append(deps, map[string]any{
					"name":      dep.Name,
					"transport": dep.Transport,
					"command":   dep.Command,
					"url":       dep.URL,
				})
			}
			out["dependencies"] = deps
			out["dependency_degraded"] = true
		}
		return out, nil

	case "subagent_read_events":
		return r.readSubagentEvents(ctx, args)
	case "subagent_manage":
		if meta == nil || !meta.CanExecute {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "execute permission denied"}
		}
		return r.manageSubagentsForTool(ctx, toolID, cloneAnyMap(args))

	case "docs_find", "docs_read", "docs_create", "sheets_create", "docs_propose":
		return r.executeDocumentTool(ctx, toolID, toolName, args)
	case projectRoute:
		return r.routeProjectIntent(ctx, toolID, args)
	case "project_inspect", "project_resources", "project_manage", "project_assign", "environment_projects", "project_prepare_delivery":
		return r.executeProjectTool(ctx, toolID, toolName, args)
	case "project_automation_create":
		return r.createRoleAutomation(ctx, toolID, args)

	case "worker_agent_delegate":
		if meta == nil || !session.AllowsProcessLaunch(meta) {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "Environment write and execute permissions are required to start a Worker Agent"}
		}
		return r.delegateProjectWorker(ctx, toolID, args)

	case "worker_agent_manage", "worker_agent_report":
		return r.manageProjectWorker(ctx, meta, toolID, toolName, args)

	default:
		return nil, fmt.Errorf("unknown tool: %s", toolName)
	}
}

func (r *run) authorizeToolExecutionFromSnapshot(ctx context.Context, toolID string, toolName string) (PermissionSnapshot, floretToolExecutionAuthorization, error) {
	if r == nil {
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, errors.New("permission snapshot runtime is unavailable")
	}
	if _, err := r.operationLifetime(ctx, toolName); err != nil {
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, err
	}
	authorization, ok := floretToolExecutionAuthorizationFromContext(ctx, toolID, toolName)
	if !ok || strings.TrimSpace(authorization.effectAttemptID) == "" || strings.TrimSpace(authorization.snapshotID) == "" || strings.TrimSpace(authorization.epoch) == "" || authorization.decision == "" {
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "permission denied: Floret tool authorization proof is unavailable"}
	}
	authorizationSnapshot, _ := toolAuthorizationSnapshotFromContext(ctx)
	if !permissionSnapshotActive(authorizationSnapshot) {
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, errors.New("permission snapshot is unavailable")
	}
	if strings.TrimSpace(authorizationSnapshot.SnapshotID) != authorization.snapshotID || permissionSurfaceEpoch(authorizationSnapshot) != authorization.epoch {
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "permission denied: Floret effect authorization snapshot mismatch"}
	}
	toolName = strings.TrimSpace(toolName)
	if toolName == "" {
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, errors.New("missing tool_name")
	}
	policy, ok := authorizationSnapshot.ToolPolicies[toolName]
	if !ok || !stringSliceContains(authorizationSnapshot.FloretToolNames, toolName) {
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "permission denied: tool unavailable for current permission snapshot"}
	}
	if policy.ApprovalDecision != authorization.decision {
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "permission denied: Floret effect authorization decision mismatch"}
	}
	switch policy.ApprovalDecision {
	case ApprovalDecisionDeny:
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "permission denied: tool denied by current permission snapshot"}
	case ApprovalDecisionAsk:
		if !authorization.approvalSatisfied {
			return PermissionSnapshot{}, floretToolExecutionAuthorization{}, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "permission denied: tool approval required before execution"}
		}
	case ApprovalDecisionAllow:
	default:
		return PermissionSnapshot{}, floretToolExecutionAuthorization{}, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: fmt.Sprintf("permission denied: unsupported approval decision %q", policy.ApprovalDecision)}
	}
	return authorizationSnapshot, authorization, nil
}

func permissionSnapshotActive(snapshot PermissionSnapshot) bool {
	return strings.TrimSpace(snapshot.SnapshotID) != "" ||
		len(snapshot.FloretToolNames) > 0 ||
		len(snapshot.ToolPolicies) > 0
}

func stringSliceContains(values []string, target string) bool {
	target = strings.TrimSpace(target)
	if target == "" {
		return false
	}
	for _, value := range values {
		if strings.TrimSpace(value) == target {
			return true
		}
	}
	return false
}

const (
	readonlyReadFilesDefaultLimit   = 120
	readonlyReadFilesMaxFiles       = 50
	readonlyFindDefaultMaxResults   = 200
	readonlyFindMaxResults          = 1000
	maxFileDiscoveryJSONBytes       = 32 << 10
	readonlyFindDefaultMaxDepth     = 8
	readonlyFindMaxDepth            = 32
	readonlyFindMaxVisitedEntries   = 10000
	readonlyFindMaxElapsed          = 5 * time.Second
	readonlyGrepDefaultMaxMatches   = 200
	readonlyGrepMaxMatches          = 1000
	readonlyGrepDefaultContextLines = 0
	readonlyGrepMaxContextLines     = 5
	readonlyGrepMaxFileBytes        = 2 << 20
	readonlyGrepMaxVisitedEntries   = 10000
	readonlyGrepMaxScannedFiles     = 5000
	readonlyGrepMaxScannedBytes     = 32 << 20
	readonlyGrepMaxElapsed          = 5 * time.Second
	readonlyGrepMaxLineRunes        = 2000
	readonlyGrepMaxContextRunes     = 1000
)

var errReadonlyScanLimit = errors.New("readonly scan limit reached")

type readonlyScanBudget struct {
	startedAt         time.Time
	maxVisitedEntries int
	maxScannedFiles   int
	maxScannedBytes   int64
	maxElapsed        time.Duration
	visitedEntries    int
	scannedFiles      int
	scannedBytes      int64
	limitReason       string
}

func newReadonlyScanBudget(maxVisitedEntries int, maxScannedFiles int, maxScannedBytes int64, maxElapsed time.Duration) *readonlyScanBudget {
	return &readonlyScanBudget{
		startedAt:         time.Now(),
		maxVisitedEntries: maxVisitedEntries,
		maxScannedFiles:   maxScannedFiles,
		maxScannedBytes:   maxScannedBytes,
		maxElapsed:        maxElapsed,
	}
}

func (b *readonlyScanBudget) recordVisitedEntry() error {
	if b == nil {
		return nil
	}
	b.visitedEntries++
	if b.maxVisitedEntries > 0 && b.visitedEntries > b.maxVisitedEntries {
		return b.stop("max_visited_entries")
	}
	return b.checkElapsed()
}

func (b *readonlyScanBudget) recordScannedFile(size int64) error {
	if b == nil {
		return nil
	}
	if size < 0 {
		size = 0
	}
	if b.maxScannedFiles > 0 && b.scannedFiles+1 > b.maxScannedFiles {
		return b.stop("max_scanned_files")
	}
	if b.maxScannedBytes > 0 && b.scannedBytes+size > b.maxScannedBytes {
		return b.stop("max_scanned_bytes")
	}
	b.scannedFiles++
	b.scannedBytes += size
	return b.checkElapsed()
}

func (b *readonlyScanBudget) checkElapsed() error {
	if b == nil || b.maxElapsed <= 0 {
		return nil
	}
	if time.Since(b.startedAt) <= b.maxElapsed {
		return nil
	}
	return b.stop("max_elapsed")
}

func (b *readonlyScanBudget) stop(reason string) error {
	if b != nil && b.limitReason == "" {
		b.limitReason = strings.TrimSpace(reason)
	}
	return errReadonlyScanLimit
}

func (b *readonlyScanBudget) stats() map[string]interface{} {
	if b == nil {
		return nil
	}
	stats := map[string]interface{}{
		"visited_entries": b.visitedEntries,
	}
	if b.scannedFiles > 0 {
		stats["scanned_files"] = b.scannedFiles
	}
	if b.scannedBytes > 0 {
		stats["scanned_bytes"] = b.scannedBytes
	}
	if b.limitReason != "" {
		stats["limit_reason"] = b.limitReason
	}
	return stats
}

type readonlyReadFilesResult struct {
	Files     []readonlyReadFileResult `json:"files"`
	Truncated bool                     `json:"truncated,omitempty"`
	NextIndex int                      `json:"next_index,omitempty"`
}

type readonlyReadFileResult struct {
	Path   string          `json:"path"`
	Result *FileReadResult `json:"result,omitempty"`
	Error  string          `json:"error,omitempty"`
}

func (r *run) toolReadFiles(ctx context.Context, paths []string, limit int) (readonlyReadFilesResult, error) {
	if len(paths) == 0 {
		return readonlyReadFilesResult{}, errors.New("paths is required")
	}
	truncated := false
	if len(paths) > readonlyReadFilesMaxFiles {
		paths = paths[:readonlyReadFilesMaxFiles]
		truncated = true
	}
	if limit <= 0 {
		limit = readonlyReadFilesDefaultLimit
	}
	if limit > maxFileReadLimit {
		limit = maxFileReadLimit
	}
	out := readonlyReadFilesResult{
		Files:     make([]readonlyReadFileResult, 0, len(paths)),
		Truncated: truncated,
	}
	remainingBytes := maxFileDiscoveryJSONBytes
	for _, path := range paths {
		if err := ctx.Err(); err != nil {
			return out, err
		}
		path = strings.TrimSpace(path)
		item := readonlyReadFileResult{Path: path}
		result, err := r.toolFileRead(ctx, FileReadArgs{FilePath: path, Limit: limit})
		if ctx.Err() != nil {
			return out, ctx.Err()
		}
		if err != nil {
			item.Error = err.Error()
		} else {
			item.Result = &result
		}
		encoded, err := json.Marshal(item)
		if err != nil {
			return out, err
		}
		if len(encoded) > remainingBytes {
			if len(out.Files) == 0 {
				return out, errors.New("file result exceeds batch output budget; use file_read for this path")
			}
			out.Truncated = true
			break
		}
		remainingBytes -= len(encoded)
		out.Files = append(out.Files, item)
	}
	if out.Truncated {
		out.NextIndex = len(out.Files)
	}
	return out, nil
}

type readonlyFindResult struct {
	Rules     []ruleDocument         `json:"rule_sources,omitempty"`
	Root      string                 `json:"root"`
	Results   []readonlyFindItem     `json:"results"`
	Truncated bool                   `json:"truncated,omitempty"`
	Stats     map[string]interface{} `json:"stats,omitempty"`
}

type readonlyFindItem struct {
	Path        string `json:"path"`
	DisplayName string `json:"display_name"`
	Type        string `json:"type"`
	Size        int64  `json:"size,omitempty"`
}

func (r *run) toolReadonlyFind(ctx context.Context, root string, namePattern string, typeFilter string, maxResults int, maxDepth int, includeHidden bool) (readonlyFindResult, error) {
	scope, err := r.fileScope(ctx)
	if err != nil {
		return readonlyFindResult{}, mapToolCwdError(err)
	}
	root = strings.TrimSpace(root)
	if root == "" {
		root = scope.WorkingDirAbs
	}
	if strings.ContainsRune(root, 0) || strings.ContainsRune(namePattern, 0) {
		return readonlyFindResult{}, errInvalidToolPath
	}
	resolvedRoot, err := scope.ResolveExistingPath(root)
	if err != nil {
		return readonlyFindResult{}, mapToolFilePathError(err)
	}
	if !scope.reviewedTarget(resolvedRoot) {
		return readonlyFindResult{}, sandboxDenied()
	}
	info, err := os.Lstat(resolvedRoot)
	if err != nil {
		return readonlyFindResult{}, mapToolFilePathError(err)
	}
	if !info.IsDir() {
		return readonlyFindResult{}, errors.New("root must be a directory")
	}
	typeFilter = strings.ToLower(strings.TrimSpace(typeFilter))
	switch typeFilter {
	case "", "any", "file", "dir", "directory", "symlink":
	default:
		return readonlyFindResult{}, errors.New("invalid type")
	}
	if maxResults <= 0 {
		maxResults = readonlyFindDefaultMaxResults
	}
	if maxResults > readonlyFindMaxResults {
		maxResults = readonlyFindMaxResults
	}
	if maxDepth <= 0 {
		maxDepth = readonlyFindDefaultMaxDepth
	}
	if maxDepth > readonlyFindMaxDepth {
		maxDepth = readonlyFindMaxDepth
	}
	matcher, err := newReadonlyNameMatcher(namePattern)
	if err != nil {
		return readonlyFindResult{}, err
	}
	budget := newReadonlyScanBudget(readonlyFindMaxVisitedEntries, 0, 0, readonlyFindMaxElapsed)
	out := readonlyFindResult{Root: resolvedRoot, Results: make([]readonlyFindItem, 0, min(maxResults, 64))}
	out.Rules, err = r.nearbyRuleDocuments(ctx, resolvedRoot)
	if err != nil {
		return readonlyFindResult{}, err
	}
	remainingBytes := maxFileDiscoveryJSONBytes
	walkErr := filepath.WalkDir(resolvedRoot, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			out.Truncated = true
			budget.limitReason = "unreadable_entry"
			return nil
		}
		if ctxErr := ctx.Err(); ctxErr != nil {
			return ctxErr
		}
		if err := budget.recordVisitedEntry(); err != nil {
			out.Truncated = true
			return filepath.SkipAll
		}
		if path != resolvedRoot {
			if scope.Sandbox != nil {
				if _, e := scope.Registry.Resolve(path, filesystemscope.ResolveOptions{}); e != nil {
					if entry.IsDir() {
						return filepath.SkipDir
					}
					return nil
				}
			}
			name := entry.Name()
			if !includeHidden && strings.HasPrefix(name, ".") {
				if entry.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if depthBeyondRoot(resolvedRoot, path) > maxDepth {
				if entry.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
		}
		if path == resolvedRoot {
			return nil
		}
		resolved, err := scope.Registry.Resolve(path, filesystemscope.ResolveOptions{RequireExisting: true})
		if err != nil || filepath.Clean(resolved.RealAbs) != filepath.Clean(path) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		itemType, size := readonlyFindEntryType(entry)
		if !readonlyFindTypeMatches(typeFilter, itemType) || !matcher(entry.Name()) {
			return nil
		}
		item := readonlyFindItem{Path: path, DisplayName: displayNameForFilePath(path), Type: itemType, Size: size}
		encoded, err := json.Marshal(item)
		if err != nil {
			return err
		}
		if len(out.Results) >= maxResults || len(encoded) > remainingBytes {
			out.Truncated = true
			budget.limitReason = "max_results"
			if len(encoded) > remainingBytes {
				budget.limitReason = "max_output_bytes"
			}
			return filepath.SkipAll
		}
		remainingBytes -= len(encoded)
		out.Results = append(out.Results, item)
		return nil
	})
	if walkErr != nil {
		return out, walkErr
	}
	out.Stats = budget.stats()
	sort.SliceStable(out.Results, func(i, j int) bool {
		return out.Results[i].Path < out.Results[j].Path
	})
	return out, nil
}

type readonlyGrepResult struct {
	Query     string                 `json:"query"`
	Matches   []readonlyGrepMatch    `json:"matches"`
	Truncated bool                   `json:"truncated,omitempty"`
	Stats     map[string]interface{} `json:"stats,omitempty"`
}

type readonlyGrepMatch struct {
	Path        string                `json:"path"`
	DisplayName string                `json:"display_name"`
	Line        int                   `json:"line"`
	Column      int                   `json:"column,omitempty"`
	Text        string                `json:"text"`
	Context     []readonlyGrepContext `json:"context,omitempty"`
}

type readonlyGrepContext struct {
	Line int    `json:"line"`
	Text string `json:"text"`
}

// Resolve the complete request before scanning. Search never requests a grant.
func (scope runPathScope) searchRoots(ctx context.Context, paths []string) ([]string, error) {
	if len(paths) == 0 {
		paths = []string{scope.WorkingDirAbs}
	}
	roots := make([]string, 0, len(paths))
	for _, path := range paths {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if strings.TrimSpace(path) == "" || strings.ContainsRune(path, 0) {
			return nil, errInvalidToolPath
		}
		absolute, err := scope.Registry.NormalizeInput(scope.resolveInput(path))
		if err != nil {
			return nil, mapToolFilePathError(err)
		}
		if scope.Sandbox != nil && !scope.withinSandboxRoots(absolute) {
			return nil, sandboxDenied()
		}
		resolved, err := scope.Registry.Resolve(absolute, filesystemscope.ResolveOptions{RequireExisting: true})
		if scope.Sandbox != nil && (sandboxPathDenied(err) || resolved.LogicalAbs != resolved.RealAbs) {
			return nil, sandboxDenied()
		}
		if err != nil {
			return nil, mapToolFilePathError(err)
		}
		if !scope.reviewedTarget(resolved.RealAbs) {
			return nil, sandboxDenied()
		}
		roots = append(roots, resolved.RealAbs)
	}
	return roots, nil
}

func (r *run) toolReadonlyGrep(ctx context.Context, query string, paths []string, globs []string, caseSensitive bool, fixedStrings bool, maxMatches int, contextLines int) (readonlyGrepResult, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return readonlyGrepResult{}, errors.New("query is required")
	}
	if strings.ContainsRune(query, 0) {
		return readonlyGrepResult{}, errors.New("invalid query")
	}
	if maxMatches <= 0 {
		maxMatches = readonlyGrepDefaultMaxMatches
	}
	if maxMatches > readonlyGrepMaxMatches {
		maxMatches = readonlyGrepMaxMatches
	}
	if contextLines < 0 {
		contextLines = readonlyGrepDefaultContextLines
	}
	if contextLines > readonlyGrepMaxContextLines {
		contextLines = readonlyGrepMaxContextLines
	}
	matcher, err := newReadonlyGrepMatcher(query, caseSensitive, fixedStrings)
	if err != nil {
		return readonlyGrepResult{}, err
	}
	globMatcher, err := newReadonlyGlobMatcher(globs)
	if err != nil {
		return readonlyGrepResult{}, err
	}
	scope, err := r.fileScope(ctx)
	if err != nil {
		return readonlyGrepResult{}, mapToolCwdError(err)
	}
	roots, err := scope.searchRoots(ctx, paths)
	if err != nil {
		return readonlyGrepResult{}, err
	}
	out := readonlyGrepResult{
		Query:   query,
		Matches: make([]readonlyGrepMatch, 0, min(maxMatches, 64)),
		Stats:   map[string]interface{}{"engine": "go"},
	}
	budget := newReadonlyScanBudget(readonlyGrepMaxVisitedEntries, readonlyGrepMaxScannedFiles, readonlyGrepMaxScannedBytes, readonlyGrepMaxElapsed)
	for _, resolvedPath := range roots {
		if err := ctx.Err(); err != nil {
			return out, err
		}
		if out.Truncated || len(out.Matches) >= maxMatches {
			out.Truncated = true
			break
		}
		info, err := os.Lstat(resolvedPath)
		if err != nil {
			return out, mapToolFilePathError(err)
		}
		if info.IsDir() {
			err = filepath.WalkDir(resolvedPath, func(path string, entry os.DirEntry, err error) error {
				if err != nil {
					out.Truncated = true
					budget.limitReason = "unreadable_entry"
					return nil
				}
				if ctxErr := ctx.Err(); ctxErr != nil {
					return ctxErr
				}
				if err := budget.recordVisitedEntry(); err != nil {
					out.Truncated = true
					return filepath.SkipAll
				}
				if path != resolvedPath && strings.HasPrefix(entry.Name(), ".") {
					if entry.IsDir() {
						return filepath.SkipDir
					}
					return nil
				}
				if entry.IsDir() {
					if scope.Sandbox != nil {
						resolved, err := scope.ResolveExistingPath(path)
						if err != nil || resolved != path {
							return filepath.SkipDir
						}
					}
					return nil
				}
				if len(out.Matches) >= maxMatches {
					out.Truncated = true
					return filepath.SkipAll
				}
				if err := r.grepReadonlyFile(ctx, scope, path, globMatcher, matcher, contextLines, maxMatches, budget, &out); err != nil {
					if errors.Is(err, errReadonlyScanLimit) {
						out.Truncated = true
						return filepath.SkipAll
					}
					return err
				}
				return nil
			})
			if err != nil {
				return out, err
			}
			continue
		}
		if err := budget.recordVisitedEntry(); err != nil {
			out.Truncated = true
			break
		}
		if err := r.grepReadonlyFile(ctx, scope, resolvedPath, globMatcher, matcher, contextLines, maxMatches, budget, &out); err != nil {
			if errors.Is(err, errReadonlyScanLimit) {
				out.Truncated = true
				break
			}
			return out, err
		}
	}
	sort.SliceStable(out.Matches, func(i, j int) bool {
		if out.Matches[i].Path == out.Matches[j].Path {
			return out.Matches[i].Line < out.Matches[j].Line
		}
		return out.Matches[i].Path < out.Matches[j].Path
	})
	if out.Truncated {
		if budget.limitReason == "" {
			out.Stats["limit_reason"] = "max_matches"
		}
	}
	for key, value := range budget.stats() {
		out.Stats[key] = value
	}
	return out, nil
}

func (r *run) grepReadonlyFile(ctx context.Context, scope runPathScope, path string, globMatcher func(string) bool, matcher readonlyLineMatcher, contextLines int, maxMatches int, budget *readonlyScanBudget, out *readonlyGrepResult) error {
	if len(out.Matches) >= maxMatches {
		out.Truncated = true
		return nil
	}
	resolved, err := scope.Registry.Resolve(path, filesystemscope.ResolveOptions{RequireExisting: true})
	if err != nil || filepath.Clean(resolved.RealAbs) != filepath.Clean(path) {
		return nil
	}
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > readonlyGrepMaxFileBytes {
		return nil
	}
	if !globMatcher(path) {
		return nil
	}
	if err := budget.recordScannedFile(info.Size()); err != nil {
		out.Truncated = true
		return err
	}
	content, err := scope.Registry.ReadFile(path)
	if err != nil {
		return nil
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if !utf8.Valid(content) {
		return nil
	}
	lines := splitFileReadLines(string(content))
	for idx, line := range lines {
		if len(out.Matches) >= maxMatches {
			out.Truncated = true
			return nil
		}
		column, ok := matcher(line)
		if !ok {
			continue
		}
		match := readonlyGrepMatch{
			Path:        path,
			DisplayName: displayNameForFilePath(path),
			Line:        idx + 1,
			Column:      column,
			Text:        truncateReadonlySnippet(line, readonlyGrepMaxLineRunes),
		}
		if contextLines > 0 {
			match.Context = readonlyContextWindow(lines, idx, contextLines)
		}
		out.Matches = append(out.Matches, match)
	}
	return nil
}

type readonlyLineMatcher func(line string) (column int, ok bool)

func newReadonlyGrepMatcher(query string, caseSensitive bool, fixedStrings bool) (readonlyLineMatcher, error) {
	if fixedStrings {
		needle := query
		if !caseSensitive {
			needle = strings.ToLower(needle)
		}
		return func(line string) (int, bool) {
			haystack := line
			if !caseSensitive {
				haystack = strings.ToLower(haystack)
			}
			idx := strings.Index(haystack, needle)
			if idx < 0 {
				return 0, false
			}
			return utf8.RuneCountInString(line[:idx]) + 1, true
		}, nil
	}
	pattern := query
	if !caseSensitive {
		pattern = "(?i)" + pattern
	}
	re, err := regexp.Compile(pattern)
	if err != nil {
		return nil, err
	}
	return func(line string) (int, bool) {
		loc := re.FindStringIndex(line)
		if loc == nil {
			return 0, false
		}
		return utf8.RuneCountInString(line[:loc[0]]) + 1, true
	}, nil
}

func newReadonlyNameMatcher(pattern string) (func(string) bool, error) {
	pattern = strings.TrimSpace(pattern)
	if pattern == "" {
		return func(string) bool { return true }, nil
	}
	if strings.ContainsRune(pattern, 0) {
		return nil, errInvalidToolPath
	}
	if _, err := filepath.Match(pattern, ""); err != nil {
		return nil, fmt.Errorf("invalid name pattern: %w", err)
	}
	return func(name string) bool {
		ok, err := filepath.Match(pattern, name)
		return err == nil && ok
	}, nil
}

func newReadonlyGlobMatcher(globs []string) (func(string) bool, error) {
	cleanGlobs := make([]string, 0, len(globs))
	for _, glob := range globs {
		glob = strings.TrimSpace(glob)
		if glob == "" {
			continue
		}
		if strings.ContainsRune(glob, 0) {
			return nil, errInvalidToolPath
		}
		if _, err := filepath.Match(glob, "sample"); err != nil {
			return nil, err
		}
		cleanGlobs = append(cleanGlobs, filepath.ToSlash(glob))
	}
	if len(cleanGlobs) == 0 {
		return func(string) bool { return true }, nil
	}
	return func(path string) bool {
		slashPath := filepath.ToSlash(path)
		base := filepath.Base(path)
		for _, glob := range cleanGlobs {
			if ok, _ := filepath.Match(glob, base); ok {
				return true
			}
			if ok, _ := filepath.Match(glob, slashPath); ok {
				return true
			}
			if strings.HasPrefix(glob, "**/") {
				if ok, _ := filepath.Match(strings.TrimPrefix(glob, "**/"), base); ok {
					return true
				}
			}
		}
		return false
	}, nil
}

func readonlyContextWindow(lines []string, matchIdx int, contextLines int) []readonlyGrepContext {
	if contextLines < 0 {
		contextLines = 0
	}
	if contextLines > 1_000_000 {
		contextLines = 1_000_000
	}
	start := matchIdx - contextLines
	if start < 0 {
		start = 0
	}
	end := matchIdx + contextLines + 1
	if end > len(lines) {
		end = len(lines)
	}
	out := make([]readonlyGrepContext, 0)
	for idx := start; idx < end; idx++ {
		if idx == matchIdx {
			continue
		}
		out = append(out, readonlyGrepContext{Line: idx + 1, Text: truncateReadonlySnippet(lines[idx], readonlyGrepMaxContextRunes)})
	}
	return out
}

func truncateReadonlySnippet(text string, maxRunes int) string {
	text = strings.TrimRight(text, "\n")
	if maxRunes <= 0 {
		return text
	}
	runes := []rune(text)
	if len(runes) <= maxRunes {
		return text
	}
	return string(runes[:maxRunes]) + "... (truncated)"
}

func readonlyFindEntryType(entry os.DirEntry) (string, int64) {
	info, err := entry.Info()
	size := int64(0)
	if err == nil {
		size = info.Size()
	}
	mode := entry.Type()
	switch {
	case mode&os.ModeSymlink != 0:
		return "symlink", size
	case entry.IsDir():
		return "dir", size
	default:
		return "file", size
	}
}

func readonlyFindTypeMatches(typeFilter string, itemType string) bool {
	switch strings.ToLower(strings.TrimSpace(typeFilter)) {
	case "", "any":
		return true
	case "directory":
		return itemType == "dir"
	default:
		return itemType == typeFilter
	}
}

func depthBeyondRoot(root string, path string) int {
	rel, err := filepath.Rel(root, path)
	if err != nil || rel == "." {
		return 0
	}
	rel = filepath.Clean(rel)
	depth := 1
	for _, r := range rel {
		if r == os.PathSeparator {
			depth++
		}
	}
	return depth
}

func (r *run) shouldRouteTargetTool(toolName string) bool {
	name := strings.TrimSpace(toolName)
	if isComputerUseTool(name) {
		return true
	}
	return toolRequiresTarget(name) && r.toolTargetPolicy.requiresExplicitTarget()
}

func (r *run) execTargetTool(ctx context.Context, toolID string, toolName string, args map[string]any) (output any, outputErr error) {
	if isComputerUseTool(toolName) && r.host.beginComputerOperation != nil {
		var release func()
		ctx, release, outputErr = r.host.beginComputerOperation(ctx)
		if outputErr != nil {
			return nil, outputErr
		}
		defer release()
	}
	ctx = withComputerStore(ctx, r.host.computerStore)
	runID, threadID, turnID := r.floretCanonicalIdentity()
	if runID == "" || threadID == "" || turnID == "" || strings.TrimSpace(toolID) == "" {
		return nil, errors.New("target tool canonical execution identity is unavailable")
	}
	defer func() {
		if errors.Is(outputErr, browserinstall.ErrInstallRequired) {
			output = toolExecutionOutput{Payload: map[string]any{"browser_installation_required": true, "action_executed": false}}
			outputErr = &targetToolPolicyError{code: "target_setup_required", tool: toolName, repairAction: "install_managed_browser"}
			return
		}
		var failure *targetToolPolicyError
		if errors.As(outputErr, &failure) && failure.code == "interaction_takeover_required" && output == nil {
			target := TargetDescriptor{ID: failure.target}
			if r.targetResolver != nil {
				if resolved, err := r.targetResolver.ResolveTarget(ctx, failure.target); err == nil {
					target = resolved
				}
			}
			output, outputErr = computerBlockedExecution(TargetToolCall{ThreadID: threadID, TurnID: turnID, RunID: runID, ToolCallID: toolID, ToolName: toolName}, target, computerPauseSafety(TargetToolResult{}, outputErr))
		}
	}()
	if isComputerManagementTool(toolName) {
		return r.execComputerManagement(ctx, toolID, toolName, args)
	}
	policy := normalizeToolTargetPolicy(r.toolTargetPolicy)
	targetID := targetIDFromToolArgs(args)
	if frozen, ok := ctx.Value(computerAuthorizedTargetKey{}).(string); ok && isComputerUseTool(toolName) {
		targetID = frozen
	}
	if strings.TrimSpace(targetID) == "" {
		targetID = strings.TrimSpace(policy.DefaultTargetID)
		if isComputerUseTool(toolName) && targetID == "" {
			targetID = "current"
		}
	}
	if strings.TrimSpace(targetID) == "" {
		return nil, &targetToolPolicyError{
			code:   "missing_target_id",
			tool:   toolName,
			target: "",
		}
	}
	var target TargetDescriptor
	if r.targetResolver != nil {
		if threaded, ok := r.targetResolver.(interface {
			ResolveTargetForThread(context.Context, string, string) (TargetDescriptor, error)
		}); ok {
			resolved, resolveErr := threaded.ResolveTargetForThread(ctx, threadID, targetID)
			if resolveErr != nil {
				if !errors.Is(resolveErr, errTargetNotRegistered) && !errors.Is(resolveErr, errTargetAmbiguous) {
					return nil, resolveErr
				}
				return nil, &targetToolPolicyError{code: "target_unavailable", tool: toolName, target: targetID}
			}
			target = resolved
			targetID = strings.TrimSpace(target.ID)
		} else {
			resolved, resolveErr := r.targetResolver.ResolveTarget(ctx, targetID)
			if resolveErr != nil {
				if !errors.Is(resolveErr, errTargetNotRegistered) && !errors.Is(resolveErr, errTargetAmbiguous) {
					return nil, resolveErr
				}
				return nil, &targetToolPolicyError{code: "target_unavailable", tool: toolName, target: targetID}
			}
			target = resolved
			targetID = strings.TrimSpace(target.ID)
		}
	}
	if !targetAllowedByPolicy(policy, targetID) {
		return nil, &targetToolPolicyError{code: "target_not_allowed", tool: toolName, target: targetID}
	}
	if progress, ok := ctx.Value(computerProgressKey{}).(func(TargetDescriptor, string, string)); ok && isComputerUseTool(toolName) {
		progress(target, "", "")
	}
	if strings.HasPrefix(toolName, "browser_") && target.Kind != "browser.managed" && target.Kind != "browser.connected" {
		return nil, computerTargetFailure(TargetToolCall{ToolName: toolName, TargetID: target.ID}, "TARGET_CAPABILITY_UNAVAILABLE")
	}
	gate := r.interactionSafetyGate
	if gate == nil {
		gate = defaultInteractionSafetyGate{}
	}
	call := TargetToolCall{ThreadID: threadID, TurnID: turnID, RunID: runID, ToolCallID: strings.TrimSpace(toolID), TargetID: targetID, ToolName: strings.TrimSpace(toolName), RequiredCapabilities: requiredTargetCapabilities(toolName)}
	if continuation := r.computerContinuation; continuation != nil && continuation.RunID != runID &&
		continuation.ThreadID == threadID && continuation.TurnID == turnID && continuation.TargetID == targetID && continuation.interactionID != "" {
		call.interactionID = continuation.interactionID
		call.recoveryObservation = toolName == "computer_observe" || toolName == "computer_capture_screenshot"
	}
	if continuation := r.computerContinuation; continuation != nil && isComputerUseTool(toolName) && !computerRecoveryAllowsTool(toolName) {
		return nil, &targetToolPolicyError{code: "recovery_observation_required", tool: toolName, target: targetID}
	}
	if progress, ok := ctx.Value(computerProgressKey{}).(func(TargetDescriptor, string, string)); ok {
		call.progress = func(mode, reason string) { progress(target, mode, reason) }
	}
	if r.targetToolExecutor == nil {
		code := "target_executor_unavailable"
		if r.targetResolver != nil {
			code = targetReadinessErrorCode(target)
		}
		return nil, &targetToolPolicyError{
			code:         code,
			tool:         toolName,
			target:       targetID,
			targetKind:   target.Kind,
			targetState:  target.State,
			repairAction: targetRepairAction(target),
		}
	}
	if host, ok := r.targetToolExecutor.(*ComputerUseRuntime); ok {
		if err := host.authorizeComputerCall(ctx, &call); err != nil {
			return nil, err
		}
		if err := host.requireComputerSelectionOpen(call); err != nil {
			return nil, err
		}
	}
	if preparer, ok := r.targetToolExecutor.(TargetPreparer); ok {
		var prepareErr error
		target, prepareErr = preparer.PrepareTarget(ctx, target)
		if prepareErr != nil {
			return nil, prepareErr
		}
	}
	if !target.Ready {
		failure := &targetToolPolicyError{
			code: targetReadinessErrorCode(target), tool: toolName, target: targetID,
			targetKind: target.Kind, targetState: target.State, repairAction: targetRepairAction(target),
		}
		if target.Kind == "xvfb.desktop" && target.State == "setup_required" {
			return toolExecutionOutput{TargetID: targetID, Payload: map[string]any{"target_id": targetID, "target_kind": target.Kind, "desktop_setup_required": true, "action_executed": false}}, failure
		}
		return nil, failure
	}
	forwardedArgs := StripTargetToolArgs(args)
	rawArgs, err := json.Marshal(forwardedArgs)
	if err != nil {
		return nil, errors.New("invalid args")
	}
	call.Arguments = rawArgs
	if toolName == "computer_exec" {
		call.revalidate = r.computerToolRevalidator(toolID, toolName)
		call.downloadWriter = r.saveComputerDownload
	}
	decision, safetyErr := gate.AssessInteraction(ctx, call, target)
	if safetyErr != nil {
		if errors.Is(safetyErr, ErrInteractionTakeoverRequired) {
			return computerBlockedExecution(call, target, decision)
		}
		return nil, safetyErr
	}
	call.bindSelection = isComputerUseTool(toolName)

	result, err := r.targetToolExecutor.ExecuteTargetTool(ctx, call)
	if takeoverResult(result, err) {
		return computerBlockedExecution(call, target, computerPauseSafety(result, err), result)
	}
	if err != nil {
		if result.Result != nil {
			if result.TargetName == "" {
				result.TargetName = target.DisplayName
			}
			return toolExecutionOutput{facts: result.executionFacts, TargetID: targetID, Payload: targetToolResultPayload(result, targetID, target), Attachments: toolAttachmentsFromTarget(result.Attachments)}, err
		}
		return nil, err
	}
	if decision.ActionID == "" {
		decision.ActionID = strings.TrimSpace(toolID)
	}
	if result.Safety == nil {
		result.Safety = &decision
	}
	if continuation := r.computerContinuation; continuation != nil && (toolName == "computer_observe" || toolName == "computer_capture_screenshot") && result.Safety.Level == "routine" && result.Safety.SafeToSendToModel {
		r.computerContinuation = nil
	}
	if result.TargetName == "" {
		result.TargetName = target.DisplayName
	}
	return toolExecutionOutput{facts: result.executionFacts, TargetID: targetID, Payload: targetToolResultPayload(result, targetID, target), Attachments: toolAttachmentsFromTarget(result.Attachments)}, nil
}

func toolAttachmentsFromTarget(source []TargetToolAttachment) []ToolAttachment {
	attachments := make([]ToolAttachment, 0, len(source))
	for _, attachment := range source {
		attachments = append(attachments, ToolAttachment{
			ResourceRef: strings.TrimSpace(attachment.ResourceRef),
			Name:        strings.TrimSpace(attachment.Name), MIMEType: strings.TrimSpace(attachment.MIMEType),
			SizeBytes: attachment.SizeBytes, SHA256: strings.TrimSpace(attachment.SHA256),
		})
	}
	return attachments
}

func targetToolResultPayload(result TargetToolResult, requestedTargetID string, target ...TargetDescriptor) (payloadOut any) {
	defer func() {
		if len(target) == 1 {
			if payload, ok := payloadOut.(map[string]any); ok {
				payload["target_kind"] = target[0].Kind
				if strings.HasPrefix(target[0].Kind, "browser.") && (result.Safety == nil || result.Safety.SafeToSendToModel) {
					payload["discovery_name"] = target[0].DisplayName
					payload["target_name"] = firstNonEmptyString(target[0].ID, requestedTargetID)
					current := payload["observation_status"] == "current" || len(result.Attachments) > 0
					payload["observation_status"] = "not_observed"
					identity := payload
					if observation, ok := payload["observation"].(map[string]any); ok {
						identity = observation
						current = current || anyToString(observation["document_id"]) != ""
					}
					if current && payload["needs_observation"] != true && payload["observation_invalidated"] != true && payload["effect_outcome_unknown"] != true {
						payload["observation_status"] = "current"
					}
					if title := strings.TrimSpace(anyToString(identity["title"])); title != "" {
						payload["target_name"] = title
					}
				}
			}
		}
	}()
	targetID := strings.TrimSpace(result.TargetID)
	if targetID == "" {
		targetID = strings.TrimSpace(requestedTargetID)
	}
	executionLocation := strings.TrimSpace(result.ExecutionLocation)
	if payload, ok := result.Result.(map[string]any); ok && payload != nil {
		out := cloneAnyMap(payload)
		addTargetFrameFields(out, result.Attachments)
		if strings.TrimSpace(anyToString(out["target_id"])) == "" && targetID != "" {
			out["target_id"] = targetID
		}
		if strings.TrimSpace(anyToString(out["execution_location"])) == "" && executionLocation != "" {
			out["execution_location"] = executionLocation
		}
		if result.TargetName != "" {
			out["target_name"] = result.TargetName
		}
		if result.ActionSummary != "" {
			out["action_summary"] = result.ActionSummary
		}
		if result.Safety != nil {
			out["safety"] = result.Safety
		}
		return out
	}
	out := map[string]any{}
	if targetID != "" {
		out["target_id"] = targetID
	}
	if executionLocation != "" {
		out["execution_location"] = executionLocation
	}
	if result.TargetName != "" {
		out["target_name"] = result.TargetName
	}
	if result.ActionSummary != "" {
		out["action_summary"] = result.ActionSummary
	}
	if result.Safety != nil {
		out["safety"] = result.Safety
	}
	if result.Result != nil {
		out["result"] = result.Result
	}
	addTargetFrameFields(out, result.Attachments)
	return out
}

// addTargetFrameFields keeps the opaque screenshot reference in the activity
// payload even when an executor returns attachments separately from its result
// object. The UI resolves the reference through the authenticated media route.
func addTargetFrameFields(payload map[string]any, attachments []TargetToolAttachment) {
	if payload == nil || strings.TrimSpace(anyToString(payload["after_frame"])) != "" {
		return
	}
	for i := len(attachments) - 1; i >= 0; i-- {
		attachment := attachments[i]
		ref := strings.TrimSpace(attachment.ResourceRef)
		if ref == "" || !strings.HasPrefix(ref, "computer://") || !strings.HasPrefix(strings.ToLower(strings.TrimSpace(attachment.MIMEType)), "image/") {
			continue
		}
		payload["after_frame"] = ref
		if strings.TrimSpace(anyToString(payload["screenshot"])) == "" {
			payload["screenshot"] = ref
		}
		return
	}
}

type targetToolPolicyError struct {
	code         string
	tool         string
	target       string
	targetKind   string
	targetState  string
	repairAction string
	safety       *InteractionSafetyDecision
}

func targetReadinessErrorCode(target TargetDescriptor) string {
	switch strings.TrimSpace(target.State) {
	case "permission_required":
		return "target_permission_required"
	case "connection_required":
		return "target_connection_required"
	case "starting", "stopped", "unavailable":
		return "target_not_ready"
	default:
		return "target_setup_required"
	}
}

func targetRepairAction(target TargetDescriptor) string {
	switch strings.TrimSpace(target.State) {
	case "permission_required":
		return "grant_target_permission"
	case "connection_required":
		return "connect_current_browser"
	default:
		if target.Kind == "browser.managed" {
			return "start_managed_browser"
		}
		return ""
	}
}

func (e *targetToolPolicyError) Error() string {
	switch strings.TrimSpace(e.code) {
	case "missing_target_id":
		return "a logical target is required for this tool"
	case "target_executor_unavailable":
		return "target tool executor is unavailable"
	case "target_setup_required":
		return "computer use is not ready on this environment"
	case "target_permission_required":
		if e.repairAction == "enable_extension_file_access" {
			return "The Redeven Chrome extension does not have the Allow access to file URLs permission required for this file page."
		}
		return "computer use requires target permissions"
	case "target_connection_required":
		if e.tool == "computer_list_targets" && e.repairAction == "connect_current_browser" {
			return "No usable system browser was found during discovery."
		}
		return "The selected page is disconnected."
	case "target_not_ready":
		if e.repairAction == "check_managed_browser" {
			return "Built-in Chromium could not initialize the selected page."
		}
		return "computer use target is not ready"
	case "target_in_use":
		return "This page or application is being used by another task."
	case "target_ambiguous":
		return "The browser profile selection is ambiguous."
	case "target_selection_stale":
		return "The selected page or window changed since discovery."
	case "target_not_allowed":
		return "the selected target is not allowed for this Redi thread"
	case "target_unavailable":
		if e.repairAction == "rediscover_computer_target" {
			return "The saved target is unavailable. This call did not start. A current target listing is required to identify the original page."
		}
		return "The selected page or window is unavailable."
	case "target_observation_unavailable":
		return "The page could not be inspected."
	case "recovery_observation_required":
		return "Computer actions are paused pending a current authorized observation."
	case "frame_unavailable":
		return "The screenshot is unavailable."
	case "invalid_computer_arguments":
		if e.repairAction == "select_computer_candidate" {
			return "candidate_ref is a discovery reference. Pass it to computer_select_target, then use the returned target_id or current."
		}
		return "The computer action has invalid arguments."
	case "element_not_actionable":
		return "The requested input did not meet the measured actionability conditions."
	case "ambiguous_download":
		return "Multiple downloads started after the cursor."
	case "target_action_failed":
		return "The computer action failed."
	case "interaction_takeover_required":
		return "computer interaction is paused"
	default:
		return "target tool policy denied the tool call"
	}
}

func (e *targetToolPolicyError) InvalidArgumentsCode() string {
	return e.code
}

func (e *targetToolPolicyError) InvalidArgumentsMeta() map[string]any {
	out := map[string]any{
		"tool_name": strings.TrimSpace(e.tool),
	}
	if e.targetKind != "" {
		out["target_kind"] = e.targetKind
	}
	if e.targetState != "" {
		out["target_state"] = e.targetState
	}
	if e.repairAction != "" {
		out["repair_action"] = e.repairAction
	}
	if e.targetKind == "browser.managed" || e.targetKind == "browser.connected" {
		out["suggested_targets"] = []string{"browser.managed", "browser.connected"}
	}
	if e.safety != nil {
		out["safety"] = e.safety
	}
	return out
}

var (
	errEmptyWorkingDir      = errors.New("empty working_dir")
	errInvalidWorkingDir    = errors.New("invalid working_dir")
	errInvalidToolPath      = &aitools.ToolError{Code: aitools.ErrorCodeInvalidPath, Message: "invalid path"}
	errToolPathMustAbsolute = &aitools.ToolError{Code: aitools.ErrorCodeInvalidPath, Message: "path must be absolute"}
)

func (r *run) selectedDirectoryAvailable() bool {
	if r.scope == nil {
		return false
	}
	resolved, err := r.scope.Resolve(r.workingDir, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true})
	return err == nil && resolved.RealAbs == r.workingDir
}

type runPathScope struct {
	draftSource      string
	OverwriteTargets []string
	ReviewedTargets  []string
	Extra            []WorkspaceGrant
	Grants           []WorkspaceGrant
	Sandbox          *sandbox.Policy
	Registry         *filesystemscope.Registry
	WorkingDirAbs    string
}

func (s runPathScope) resolveInput(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		return ""
	}
	if path == "~" || strings.HasPrefix(path, "~/") || filepath.IsAbs(path) {
		return path
	}
	if strings.TrimSpace(s.WorkingDirAbs) == "" {
		return path
	}
	return filepath.Join(s.WorkingDirAbs, path)
}

func (s runPathScope) ResolveExistingPath(path string) (string, error) {
	if s.Registry == nil {
		return "", errors.New("nil filesystem scope")
	}
	resolved, err := s.Registry.Resolve(s.resolveInput(path), filesystemscope.ResolveOptions{RequireExisting: true})
	if err != nil {
		return "", err
	}
	return resolved.RealAbs, nil
}

func (s runPathScope) ResolveTargetPath(path string) (string, error) {
	if s.Registry == nil {
		return "", errors.New("nil filesystem scope")
	}
	resolved, err := s.Registry.ResolveTarget(s.resolveInput(path), filesystemscope.ResolveOptions{})
	if err != nil {
		return "", err
	}
	return resolved.RealAbs, nil
}

func (r *run) basePathScope() (runPathScope, error) {
	workingDir := strings.TrimSpace(r.workingDir)
	if workingDir == "" {
		return runPathScope{}, errEmptyWorkingDir
	}
	registry := r.scope
	if r.isolatedAutomation {
		resolved, err := registry.Resolve(workingDir, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true})
		if err != nil || resolved.RealAbs != workingDir {
			return runPathScope{}, errInvalidWorkingDir
		}
		return runPathScope{Registry: registry, WorkingDirAbs: workingDir}, nil
	}
	if registry == nil {
		var err error
		registry, err = filesystemscope.NewDefaultRegistry(r.agentHomeDir)
		if err != nil {
			return runPathScope{}, errInvalidWorkingDir
		}
	}
	if r.stateDir != "" && r.threadID != "" {
		space, err := r.prepareTaskFiles()
		if err != nil {
			return runPathScope{}, err
		}
		registry, err = registry.WithPrivateRoot(filepath.Dir(space.Root), space.Root)
		if err != nil {
			return runPathScope{}, err
		}
	}
	var draftSource string
	if r.host.pluginCreation != nil && r.host.authorityThreadID != "" {
		source, found, err := r.host.pluginCreation.ThreadSourceScope(context.Background(), r.sessionMeta, r.host.authorityThreadID)
		if err != nil {
			return runPathScope{}, err
		}
		if found {
			registry, draftSource, err = withDraftSource(registry, source)
			if err != nil {
				return runPathScope{}, err
			}
			if r.threadID != r.host.authorityThreadID {
				draftSource = ""
			}
		}
	}
	current, found, err := boundAutomationRun(context.Background(), r.host.automation, r.sessionMeta, r.host.authorityThreadID)
	if err != nil {
		return runPathScope{}, err
	}
	if found {
		parent, directory, err := r.host.automation.WorkspaceScope(current)
		if err != nil {
			return runPathScope{}, err
		}
		registry, err = registry.WithPrivateRoot(parent, directory)
		if err != nil {
			return runPathScope{}, err
		}
	}
	resolved, err := registry.Resolve(workingDir, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true})
	if err != nil || resolved.RealAbs != workingDir && workingDir == r.projectDir {
		return runPathScope{}, errInvalidWorkingDir
	}
	return runPathScope{Registry: registry, WorkingDirAbs: resolved.RealAbs, draftSource: draftSource}, nil
}

func mapToolCwdError(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, errToolPathMustAbsolute):
		return &aitools.ToolError{Code: aitools.ErrorCodeInvalidPath, Message: "cwd must be absolute"}
	default:
		return &aitools.ToolError{Code: aitools.ErrorCodeInvalidPath, Message: "invalid cwd"}
	}
}

func (r *run) toolApplyPatch(ctx context.Context, patchText string) (any, error) {
	patchText = strings.TrimSpace(patchText)
	if patchText == "" {
		return nil, errors.New("missing patch")
	}

	scope, err := r.fileScope(ctx)
	if err != nil {
		return nil, mapToolCwdError(err)
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}
	parsed, err := parsePatchText(patchText)
	if err != nil {
		return nil, &patchApplyError{cause: err}
	}
	parsed, err = applyParsedPatch(ctx, scope, parsed, r.checkRuleDirectories)
	if err != nil {
		if len(parsed.mutations) > 0 {
			return confirmedPatchResult(parsed), err
		}
		return nil, err
	}

	filesChanged, hunks, additions, deletions, files := summarizePatchFiles(parsed.files)
	return ApplyPatchResult{
		FilesChanged:     filesChanged,
		Hunks:            hunks,
		Additions:        additions,
		Deletions:        deletions,
		InputFormat:      string(parsed.inputFormat),
		NormalizedFormat: string(parsed.normalizedFormat),
		Files:            files,
		Mutations:        parsed.mutations,
	}, nil
}

func (scope runPathScope) terminalCwd(cwd string, workdir string) (string, error) {
	cwd = strings.TrimSpace(cwd)
	workdir = strings.TrimSpace(workdir)
	if cwd == "" {
		return workdir, nil
	}
	if workdir == "" {
		return cwd, nil
	}
	resolvedCwd, err := scope.ResolveTargetPath(cwd)
	if err != nil {
		return "", &aitools.ToolError{Code: aitools.ErrorCodeInvalidPath, Message: "invalid cwd"}
	}
	resolvedWorkdir, err := scope.ResolveTargetPath(workdir)
	if err != nil {
		return "", &aitools.ToolError{Code: aitools.ErrorCodeInvalidPath, Message: "invalid cwd"}
	}
	if filepath.Clean(resolvedCwd) != filepath.Clean(resolvedWorkdir) {
		return "", &aitools.ToolError{
			Code:    aitools.ErrorCodeInvalidPath,
			Message: "cwd and workdir resolve to different directories; when both are provided they must resolve to the same directory; no process was started",
			Meta:    map[string]any{"reason": "conflicting_working_directories", "process_started": false},
		}
	}
	return resolvedCwd, nil
}

type terminalExecProcessArgs struct {
	Command     string `json:"command"`
	Stdin       string `json:"stdin"`
	Cwd         string `json:"cwd"`
	Workdir     string `json:"workdir"`
	YieldMS     int64  `json:"yield_ms"`
	Description string `json:"description"`
}

func normalizeTerminalExecArgs(args map[string]any) map[string]any {
	out := cloneAnyMap(args)
	yieldMS := parseIntRaw(out["yield_ms"], 0)
	if yieldMS > 0 {
		out["yield_ms"] = clampTerminalExecYieldMS(yieldMS)
	}
	return out
}

func clampTerminalExecYieldMS(value int) int64 {
	if value <= 0 {
		return 0
	}
	return effectiveTerminalProcessYieldMS(int64(value))
}

func (r *run) handleTerminalExecProcessTool(ctx context.Context, meta *session.Meta, toolID string, args map[string]any, activityUpdater toolActivityUpdater) (*toolCallOutcome, *aitools.ToolError) {
	outcome := &toolCallOutcome{
		Success:  false,
		ToolName: "terminal_exec",
		Args:     cloneAnyMap(args),
	}
	auth, _, err := r.authorizeToolExecutionFromSnapshot(ctx, toolID, "terminal_exec")
	if err != nil {
		return outcome, aitools.ClassifyError(err)
	}
	if !session.AllowsProcessLaunch(meta) {
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "process permission denied: write and execute permissions required", Retryable: false}
	}
	var parsed terminalExecProcessArgs
	b, _ := json.Marshal(args)
	if err := json.Unmarshal(b, &parsed); err != nil {
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeInvalidArguments, Message: "invalid args", Retryable: false}
	}
	if strings.TrimSpace(parsed.Command) == "" {
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeInvalidArguments, Message: "missing command", Retryable: false}
	}
	if len(parsed.Stdin) > 200_000 {
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeInvalidArguments, Message: "stdin too large", Retryable: false}
	}
	scope, cwdAbs, err := r.commandScope(auth.PermissionType, args)
	if err != nil {
		return outcome, aitools.ClassifyError(err)
	}
	extra, host := terminalAccess(args)
	oneShot := sandboxedPermission(auth.PermissionType) && (host || len(extra) > 0)
	if sandboxedPermission(auth.PermissionType) {
		authorized, ok := ctx.Value(workspaceCommandKey{}).(string)
		review, _ := ctx.Value(workspaceReviewKey{}).(*workspaceReviewPermit)
		route, _ := ctx.Value(launchRouteKey{}).(*sandbox.Route)
		if !ok || len(extra) > 0 && review == nil || authorized != cwdAbs || !host && (scope.Sandbox == nil || scope.Sandbox.Route != route) || review != nil && !review.valid(ctx, r, identity.TurnID(r.turnID), scope, cwdAbs) {
			return outcome, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "Workspace authorization changed. No command was started."}
		}
	}
	terminalHost := r.host.terminal
	if terminalHost == nil {
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: "terminal process manager unavailable", Retryable: true}
	}
	processID, err := newTerminalProcessID()
	if err != nil {
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: "Terminal process identity could not be created", Retryable: false}
	}
	shell := strings.TrimSpace(r.shell)
	if shell == "" {
		shell = "/bin/bash"
	}

	r.debug("ai.run.tool.exec.start", "tool_id", toolID, "tool_name", "terminal_exec")

	canonicalRunID, canonicalThreadID, canonicalTurnID := r.floretCanonicalIdentity()
	if canonicalRunID == "" || canonicalThreadID == "" || canonicalTurnID == "" {
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: "Terminal execution identity is unavailable", Retryable: false}
	}
	var env []string
	if sandboxedPermission(auth.PermissionType) {
		env = []string{"PATH=/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin", "HOME=" + r.agentHomeDir, "LANG=en_US.UTF-8", "TERM=xterm-256color"}
	} else {
		env = prependRedevenBinToEnv(processenv.Current())
	}
	taskEnv, err := r.taskEnvironment(env)
	if err != nil {
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: err.Error()}
	}
	startRequest := terminalProcessStartRequest{
		Owner: r.workspaceOwner(), Grants: scope.Grants, PermissionThread: r.workspaceAuthority(),
		Sandbox:           scope.Sandbox,
		OneShot:           oneShot,
		WorkspaceLifetime: r.product.workspaceLifetime,
		CatalogEndpointID: r.host.catalogEndpointID,
		ProcessID:         processID,
		EndpointID:        strings.TrimSpace(r.endpointID),
		ThreadID:          canonicalThreadID,
		RunID:             canonicalRunID,
		TurnID:            canonicalTurnID,
		ToolID:            strings.TrimSpace(toolID),
		ToolName:          "terminal_exec",
		Command:           parsed.Command,
		Description:       strings.TrimSpace(anyToString(terminalActivityInput(args)["description"])),
		Stdin:             parsed.Stdin,
		CwdAbs:            cwdAbs,
		Shell:             shell,
		Env:               taskEnv,
	}
	r.muExecution.Lock()
	if r.executionClosed {
		r.muExecution.Unlock()
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeCanceled, Message: "Run was canceled", Retryable: false}
	}
	if err := r.bindTerminalWork(ctx, &startRequest); err != nil {
		r.muExecution.Unlock()
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: err.Error(), Retryable: false}
	}
	proc, err := terminalHost.Start(startRequest)
	r.muExecution.Unlock()
	// The manager now owns the process and can stop it during the initial wait.
	if release, ok := ctx.Value(releaseLaunchBoundaryKey{}).(func()); ok {
		release()
	}
	if err != nil {
		err = errors.Join(err, r.settleTerminalStartFailure(startRequest, err))
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: "Terminal process could not start: " + err.Error(), Retryable: false}
	}
	defer close(proc.initialResultReady)
	if activityUpdater != nil {
		proc.mu.Lock()
		snapshot := proc.snapshotLocked(activityPayloadStringLimit)
		proc.mu.Unlock()
		activityUpdater(terminalProcessActivity(snapshot), nil)
	}
	snapshot, waitErr := proc.WaitForYieldContext(ctx, parsed.YieldMS)
	r.observeTerminalOutputEncodingRepair(snapshot, "exec")
	result := terminalProcessResultPayload(snapshot)
	outcome.Result = result
	if waitErr != nil {
		outcome.dispatchErr = waitErr
		code := aitools.ErrorCodeTerminalRuntimeFailure
		if errors.Is(waitErr, context.Canceled) {
			code = aitools.ErrorCodeCanceled
		}
		return outcome, &aitools.ToolError{Code: code, Message: "Terminal exit or output could not be confirmed: " + waitErr.Error(), Retryable: false}
	}
	if snapshot.Status == terminalProcessStatusRunning {
		outcome.Success = true
		return outcome, nil
	}
	if snapshot.Status == terminalProcessStatusCanceled {
		outcome.cancellationConfirmed = true
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeCanceled, Message: "Terminal process was canceled", Retryable: false, Meta: map[string]any{"process_id": snapshot.ProcessID}}
	}
	if snapshot.Status == terminalProcessStatusError {
		if snapshot.Error != nil {
			outcome.Result = result
			return outcome, snapshot.Error
		}
		outcome.Result = result
		return outcome, &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: "Terminal process failed", Retryable: false, Meta: map[string]any{"process_id": snapshot.ProcessID}}
	}

	outcome.Success = true
	outcome.Result = result
	return outcome, nil
}

func (r *run) terminalProcessForTool(processID string) (*terminalProcess, error) {
	processID = strings.TrimSpace(processID)
	if processID == "" {
		return nil, errors.New("missing process_id")
	}
	if r == nil || r.host.terminal == nil {
		return nil, errors.New("terminal process manager unavailable")
	}
	proc, err := r.host.terminal.Get(processID)
	if err != nil {
		return nil, errors.New("terminal process not found")
	}
	snapshot := proc.Snapshot()
	if strings.TrimSpace(snapshot.EndpointID) != strings.TrimSpace(r.endpointID) ||
		strings.TrimSpace(snapshot.ThreadID) != strings.TrimSpace(r.threadID) {
		return nil, errors.New("terminal process not found")
	}
	return proc, nil
}

func (r *run) toolTerminalRead(ctx context.Context, processID string, afterSeq int64) (any, error) {
	return r.toolTerminalReadWithWait(ctx, processID, afterSeq, terminalProcessModelReadWaitMS)
}

func (r *run) toolTerminalReadWithWait(ctx context.Context, processID string, afterSeq int64, waitMS int64) (any, error) {
	proc, err := r.terminalProcessForTool(processID)
	if err != nil {
		snapshot, readErr := readSealedTerminal(ctx, r.threadRuntime, identity.ThreadID(r.threadID), processID, afterSeq, terminalProcessModelReadBytes)
		if readErr != nil {
			return nil, readErr
		}
		payload := terminalProcessResultPayload(snapshot)
		payload["operation"] = "read"
		return payload, nil
	}
	snapshot, err := proc.ReadAfter(ctx, terminalProcessReadRequest{
		ProcessID: strings.TrimSpace(processID),
		AfterSeq:  afterSeq,
		WaitMS:    waitMS,
		MaxBytes:  terminalProcessModelReadBytes,
	})
	if err != nil {
		return nil, err
	}
	r.observeTerminalOutputEncodingRepair(snapshot, "read")
	payload := terminalProcessResultPayload(snapshot)
	payload["operation"] = "read"
	payload["wait_ms"] = waitMS
	payload["wait_expired"] = snapshot.readWaitExpired
	return payload, nil
}

func (r *run) toolTerminalWrite(processID string, input string) (any, error) {
	if strings.TrimSpace(processID) == "" {
		return nil, errors.New("missing process_id")
	}
	if len(input) > 200_000 {
		return nil, errors.New("input too large")
	}
	proc, err := r.terminalProcessForTool(processID)
	if err != nil {
		return r.unavailableTerminalControl(context.Background(), processID, "write")
	}
	if !proc.permitsInput(r.currentPermissionType(), r.workspaceOwner(), r.host.workspaceGrants) {
		return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "This process has different access. No input was sent."}
	}
	snapshot, err := proc.Write(input)
	r.observeTerminalOutputEncodingRepair(snapshot, "write")
	payload := terminalProcessResultPayload(snapshot)
	payload["operation"] = "write"
	payload["input_bytes"] = snapshot.InputBytes
	delete(payload, "output")
	return payload, err
}

func (r *run) toolTerminalTerminate(ctx context.Context, processID string) (any, error) {
	proc, err := r.terminalProcessForTool(processID)
	if err != nil {
		return r.unavailableTerminalControl(ctx, processID, "terminate")
	}
	snapshot, err := proc.Terminate(ctx)
	proc.mu.Lock()
	snapshot = proc.readAfterLocked(0, terminalProcessModelReadBytes)
	proc.mu.Unlock()
	r.observeTerminalOutputEncodingRepair(snapshot, "terminate")
	if err != nil {
		payload := terminalProcessResultPayload(snapshot)
		payload["operation"] = "terminate"
		return payload, err
	}
	payload := terminalProcessResultPayload(snapshot)
	payload["operation"] = "terminate"
	payload["terminated"] = true
	return payload, nil
}

func (r *run) unavailableTerminalControl(ctx context.Context, id, operation string) (any, error) {
	snapshot, err := readSealedTerminal(ctx, r.threadRuntime, identity.ThreadID(r.threadID), id, 0, terminalProcessModelReadBytes)
	if err != nil {
		return nil, err
	}
	payload := terminalProcessResultPayload(snapshot)
	payload["operation"] = operation
	return payload, errors.New("terminal control is unavailable; no input or signal was sent")
}

func (r *run) observeTerminalOutputEncodingRepair(snapshot terminalProcessSnapshot, source string) {
	if r == nil || !snapshot.outputUTF8Repaired {
		return
	}
	r.debug(
		"ai.run.terminal.output_utf8_repaired",
		"source", source,
		"process_id", snapshot.ProcessID,
		"tool_id", snapshot.ToolID,
		"first_seq", snapshot.FirstSeq,
		"last_seq", snapshot.LastSeq,
		"total_bytes", snapshot.TotalBytes,
	)
}

func summarizeUnifiedDiff(patchText string) (filesChanged int, hunks int, additions int, deletions int) {
	parsed, err := parsePatchText(patchText)
	if err != nil {
		return 0, 0, 0, 0
	}
	filesChanged, hunks, additions, deletions, _ = summarizePatchFiles(parsed.files)
	return filesChanged, hunks, additions, deletions
}

func prependRedevenBinToEnv(baseEnv []string) []string {
	envMap := make(map[string]string, len(baseEnv))
	order := make([]string, 0, len(baseEnv))
	for _, kv := range baseEnv {
		idx := strings.Index(kv, "=")
		if idx <= 0 {
			continue
		}
		key := kv[:idx]
		val := kv[idx+1:]
		if _, ok := envMap[key]; !ok {
			order = append(order, key)
		}
		envMap[key] = val
	}

	redevenBin := ""
	preferBundledCLI := false
	if cliPath := strings.TrimSpace(envMap["REDEVEN_CLI_PATH"]); cliPath != "" {
		redevenBin = filepath.Dir(cliPath)
		preferBundledCLI = true
	}
	if redevenBin != "" {
		pathVal := strings.TrimSpace(envMap["PATH"])
		parts := strings.Split(pathVal, string(os.PathListSeparator))
		filteredParts := make([]string, 0, len(parts)+1)
		hasRedevenBin := false
		for _, part := range parts {
			if filepath.Clean(strings.TrimSpace(part)) == filepath.Clean(redevenBin) {
				hasRedevenBin = true
				continue
			}
			filteredParts = append(filteredParts, part)
		}
		if preferBundledCLI || !hasRedevenBin {
			if len(filteredParts) == 0 || (len(filteredParts) == 1 && filteredParts[0] == "") {
				envMap["PATH"] = redevenBin
			} else {
				envMap["PATH"] = redevenBin + string(os.PathListSeparator) + strings.Join(filteredParts, string(os.PathListSeparator))
			}
			if _, ok := envMap["PATH"]; ok {
				found := false
				for _, key := range order {
					if key == "PATH" {
						found = true
						break
					}
				}
				if !found {
					order = append(order, "PATH")
				}
			}
		}
	}

	out := make([]string, 0, len(order))
	for _, key := range order {
		out = append(out, key+"="+envMap[key])
	}
	if _, ok := envMap["PATH"]; ok {
		pathSeen := false
		for _, key := range order {
			if key == "PATH" {
				pathSeen = true
				break
			}
		}
		if !pathSeen {
			out = append(out, "PATH="+envMap["PATH"])
		}
	}
	return out
}

func (r *run) computerToolRevalidator(toolID, toolName string) func(context.Context) error {
	return func(operationCtx context.Context) error {
		if err := operationCtx.Err(); err != nil {
			return err
		}
		if r.isDetached() {
			return context.Canceled
		}
		if _, _, err := r.authorizeToolExecutionFromSnapshot(operationCtx, toolID, toolName); err != nil {
			return err
		}
		current, err := r.sessionMetaForTool()
		if err != nil {
			return err
		}
		if current == nil || !current.CanRead || !current.CanWrite || !current.CanExecute {
			return errors.New("computer permission was revoked")
		}
		return nil
	}
}

// Called by the regular authorized dispatcher and the isolated project Worker.
func (r *run) executeWorkspaceFile(ctx context.Context, meta *session.Meta, toolName string, args map[string]any) (any, error) {
	switch toolName {
	case "file_read":
		if meta == nil || !meta.CanRead {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "read permission denied"}
		}
		var p struct {
			Path   string `json:"path"`
			Offset int    `json:"offset"`
			Limit  int    `json:"limit"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		return r.readScopedFile(ctx, FileReadArgs{FilePath: p.Path, Offset: p.Offset, Limit: p.Limit}, projectRuleBudget)

	case "file_read_many":
		if meta == nil || !meta.CanRead {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "read permission denied"}
		}
		var p struct {
			Paths []string `json:"paths"`
			Limit int      `json:"limit"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		return r.toolReadFiles(ctx, p.Paths, p.Limit)

	case "path_find":
		if meta == nil || !meta.CanRead {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "read permission denied"}
		}
		var p struct {
			Root          string `json:"root"`
			Name          string `json:"name"`
			Type          string `json:"type"`
			MaxResults    int    `json:"max_results"`
			MaxDepth      int    `json:"max_depth"`
			IncludeHidden bool   `json:"include_hidden"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		return r.toolReadonlyFind(ctx, p.Root, p.Name, p.Type, p.MaxResults, p.MaxDepth, p.IncludeHidden)

	case "file_search":
		snapshot, ok := toolAuthorizationSnapshotFromContext(ctx)
		if !ok || snapshot.PermissionType != FlowerPermissionReadonly && !sandboxedPermission(snapshot.PermissionType) {
			return nil, errors.New("file search unavailable for current permission type")
		}
		if meta == nil || !meta.CanRead {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "read permission denied"}
		}
		var p struct {
			Query         string   `json:"query"`
			Paths         []string `json:"paths"`
			Glob          []string `json:"glob"`
			CaseSensitive bool     `json:"case_sensitive"`
			FixedStrings  bool     `json:"fixed_strings"`
			MaxMatches    int      `json:"max_matches"`
			ContextLines  int      `json:"context_lines"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		return r.toolReadonlyGrep(ctx, p.Query, p.Paths, p.Glob, p.CaseSensitive, p.FixedStrings, p.MaxMatches, p.ContextLines)

	case "file_write":
		if meta == nil || !meta.CanWrite {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "write permission denied"}
		}
		var p FileWriteArgs
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		return r.toolFileWrite(ctx, p)

	case "file_apply_patch":
		if meta == nil || !meta.CanWrite {
			return nil, &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "write permission denied"}
		}
		var p struct {
			Input string `json:"input"`
		}
		b, _ := json.Marshal(args)
		if err := json.Unmarshal(b, &p); err != nil {
			return nil, errors.New("invalid args")
		}
		return r.toolApplyPatch(ctx, p.Input)

	default:
		return nil, errors.New("unsupported workspace tool")
	}
}
