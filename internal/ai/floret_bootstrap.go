package ai

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"sync"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	flstorage "github.com/floegence/floret/v7/storage"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/session"
)

// floretBootstrapResult keeps Floret lifecycle, canonical retention, and the
// typed thread service behind their published runtime contracts.
type floretBootstrapResult struct {
	suspend              func(context.Context) error
	prepareThread        func(context.Context, identity.ThreadID) error
	threadReadiness      func(context.Context, identity.ThreadID) (flruntime.ThreadReadiness, error)
	activate             func(context.Context) error
	mediaInventory       func(context.Context) (flruntime.MediaInventory, error)
	threadMediaInventory func(context.Context, identity.ThreadID) (flruntime.MediaInventory, error)
	close                func() error
	threadRuntime        flruntime.ThreadService
	effects              *floretEffectAdapter
}

// floretEffectAdapter is a short-lived command inbox, not lifecycle state. A
// runtime execution consumes one original product request by request key;
// Floret remains the sole owner of thread and turn state.
type floretEffectAdapter struct {
	mu      sync.Mutex
	service *Service
	pending map[string]floretEffectRequest
}

type floretEffectRequest struct {
	userMessage bool
	interactive *interactiveTurn
	sessionOnly *session.Meta
	receipt     *threadstore.ExecutionAuthority
	terminal    *terminalStart
	meta        session.Meta
	req         SendUserTurnRequest
	effect      *threadEffect
	agent       *flruntime.Agent
}

func newFloretEffectAdapter() *floretEffectAdapter {
	return &floretEffectAdapter{pending: make(map[string]floretEffectRequest)}
}

func floretEffectRequestKey(threadID identity.ThreadID, requestKey string) string {
	return threadID.String() + "\x00" + strings.TrimSpace(requestKey)
}

func (adapter *floretEffectAdapter) bind(service *Service) {
	adapter.mu.Lock()
	adapter.service = service
	adapter.mu.Unlock()
}

func (adapter *floretEffectAdapter) put(threadID identity.ThreadID, requestKey string, request floretEffectRequest) {
	adapter.mu.Lock()
	adapter.pending[floretEffectRequestKey(threadID, requestKey)].interactive.release()
	adapter.pending[floretEffectRequestKey(threadID, requestKey)] = request
	adapter.mu.Unlock()
}

func (adapter *floretEffectAdapter) releasePendingTurns() {
	if adapter == nil {
		return
	}
	adapter.mu.Lock()
	defer adapter.mu.Unlock()
	for key, pending := range adapter.pending {
		if pending.interactive != nil || pending.sessionOnly != nil {
			pending.interactive.release()
			delete(adapter.pending, key)
		}
	}
}

func (adapter *floretEffectAdapter) drop(threadID identity.ThreadID, requestKey string) {
	if adapter == nil {
		return
	}
	adapter.mu.Lock()
	adapter.pending[floretEffectRequestKey(threadID, requestKey)].interactive.release()
	delete(adapter.pending, floretEffectRequestKey(threadID, requestKey))
	adapter.mu.Unlock()
}

// stageSession pairs one live command with its saved execution configuration.
// A duplicate command must neither overwrite nor discard the first submission.
func (adapter *floretEffectAdapter) stageSession(thread identity.ThreadID, key string, meta *session.Meta) func() {
	if adapter == nil || !liveInteractivePrincipal(meta) {
		return func() {}
	}
	adapter.mu.Lock()
	defer adapter.mu.Unlock()
	id := floretEffectRequestKey(thread, key)
	if _, exists := adapter.pending[id]; exists {
		return func() {}
	}
	live := *meta
	adapter.pending[id] = floretEffectRequest{sessionOnly: &live}
	return func() {
		adapter.mu.Lock()
		defer adapter.mu.Unlock()
		if adapter.pending[id].sessionOnly == &live {
			delete(adapter.pending, id)
		}
	}
}

func (adapter *floretEffectAdapter) dropThread(thread identity.ThreadID) {
	if adapter == nil {
		return
	}
	adapter.mu.Lock()
	defer adapter.mu.Unlock()
	for key, pending := range adapter.pending {
		if strings.HasPrefix(key, floretEffectRequestKey(thread, "")) {
			pending.interactive.release()
			delete(adapter.pending, key)
		}
	}
}

func interactiveTurnKind(kind flruntime.TurnKind) bool {
	return kind == "" || kind == flruntime.TurnKindResume || kind == flruntime.TurnKindGoalContinuation
}

func (adapter *floretEffectAdapter) Agent(ctx context.Context, request flruntime.AgentRequest) (agent *flruntime.Agent, failure error) {
	key := floretEffectRequestKey(request.ThreadID, request.RequestKey)
	adapter.mu.Lock()
	pending, ok := adapter.pending[key]
	if ok {
		delete(adapter.pending, key)
		defer func() {
			if failure != nil {
				pending.terminal.abort()
			}
		}()
	}
	service := adapter.service
	adapter.mu.Unlock()
	if service == nil {
		pending.interactive.release()
		return nil, errors.New("Redi thread effect request is unavailable")
	}
	thread, turn := request.ThreadID.String(), request.TurnID.String()
	interactive := pending.interactive
	if pending.sessionOnly != nil && interactiveTurnKind(request.TurnKind) {
		if !liveInteractivePrincipal(pending.sessionOnly) {
			return nil, errRWXPermissionDenied
		}
		var err error
		interactive, err = service.reserveInteractiveTurn(ctx, pending.sessionOnly, thread)
		if err != nil {
			return nil, err
		}
	}
	if interactive != nil {
		if err := service.bindInteractiveTurn(interactive, thread, turn); err != nil {
			return nil, err
		}
		defer func() {
			if failure != nil {
				service.releaseInteractiveTurn(thread, turn, interactive)
			}
		}()
		pending.meta = interactive.meta
	} else if !ok {
		interactive = service.liveInteractiveTurn(thread, turn)
	}
	if interactive != nil {
		ctx = context.WithValue(ctx, turnPreparationKey{}, interactive)
	}
	unlockCanvas, err := service.lockTessivenExecution(ctx, request.ThreadID.String())
	if err != nil {
		return nil, err
	}
	defer unlockCanvas()
	if !ok || pending.sessionOnly != nil {
		pending, err = service.resolveFloretEffectRequest(ctx, request, pending.sessionOnly)
		if err != nil {
			return nil, err
		}
	} else if request.RetrySource != "" && request.TurnKind == "" {
		// A live retry supplies consent only. Floret owns the original input.
		pending.req.Input, err = canonicalRunInputFromFloret(request)
		if err != nil {
			return nil, err
		}
	}
	ctx, err = service.pluginExecutionContext(ctx, pending.meta.UserPublicID, pending.meta.EndpointID, request.ThreadID.String())
	if err != nil {
		return nil, err
	}
	ctx, err = service.bindSideExecution(ctx, &pending.meta, request)
	if err != nil {
		return nil, err
	}
	if request.RequestKey != "" && request.TurnID != "" {
		if pending.receipt != nil {
			// Promotion runs under the original queue key. Bind its Turn without
			// rewriting the original submitter's channel on local reconnect.
			err = service.snapshotThreadStore().BindExecutionTurn(ctx, *pending.receipt, turn)
		} else {
			err = service.persistExecutionAuthority(ctx, &pending.meta, request.ThreadID.String(), request.RequestKey, request.TurnID.String(), pending.req.Options.PermissionType, pending.req)
		}
		if err != nil {
			return nil, err
		}
	}
	if request.TurnKind == flruntime.TurnKindHostWorkContinuation && strings.TrimSpace(pending.req.Model) == "" {
		return nil, errReturnModelUnavailable
	}
	if pending.agent != nil {
		return pending.agent, nil
	}
	effect := pending.effect
	if effect == nil {
		effect, err = service.prepareThreadEffect(ctx, &pending.meta, request.RequestKey, RunStartRequest{
			ThreadID: request.ThreadID.String(), Model: pending.req.Model, Input: pending.req.Input,
			Options: pending.req.Options, StagingScopeID: pending.req.StagingScopeID,
			StagingCapability: pending.req.StagingCapability,
		})
	}
	if err != nil {
		return nil, err
	}
	if effect != nil {
		effect.turnKind = request.TurnKind
		// Ordinary role input freezes its own model and reasoning at admission.
		// Queue promotion must not read the new preference or the original thread default.
		if pending.req.roleModelSelected {
			effect.threadModelID = pending.req.Model
			effect.threadReasoningSelectionJSON = ""
		}
	}
	if effect != nil && effect.builder != nil {
		// Canonical Retry may replay a released primitive call before the new
		// Turn has a checkpoint. Preserve discovery without restoring authority.
		if request.RetrySource != "" && service.computerUseEnabled() {
			coordinator, err := effect.builder.projectCoordinator(ctx)
			if err != nil {
				return nil, err
			}
			if !coordinator {
				names, err := service.retryComputerToolNames(ctx, &pending.meta, request)
				if err != nil {
					return nil, err
				}
				effect.builder.retainedComputerTools = names
			}
		}
		effect.builder.pluginFlower, err = service.preparePluginFlowerRun(ctx, &pending.meta, request.ThreadID.String(), request.RequestKey)
		if err != nil {
			return nil, err
		}
		effect.builder.threadID = request.ThreadID.String()
		if err := pending.terminal.bind(request.TurnID.String()); err != nil {
			return nil, err
		}
		if pending.terminal != nil {
			pending.terminal.retry = request.RetrySource != ""
		}
		effect.builder.terminalStart = pending.terminal
		// Only a new message admitted through the live composer can use thread
		// shares. Restored work, answers, Retry and Resume never mint grants.
		effect.builder.followTerminalShares = pending.userMessage && request.TurnKind == "" && request.RetrySource == "" && request.InteractionID == ""
		if pending.req.withoutTerminal {
			effect.builder.host.sharing = nil
		}
		if effect.builder.pluginFlower == nil {
			effect.builder.ruleScope = newActiveRuleScope(request.CanonicalTurnInput.Context)
		}
		effect.builder.turnID = request.TurnID.String()
		effect.builder.messageID = request.TurnID.String()
		if request.InteractionID != "" && service.computerUseEnabled() {
			view, err := service.threadRuntime.View(ctx, request.ThreadID)
			if err != nil {
				return nil, err
			}
			for _, interaction := range view.Interactions {
				if interaction.ID != request.InteractionID || !interaction.Resolved || interaction.TurnID != request.TurnID {
					continue
				}
				if call, computer, err := computerControlCall(view, interaction); computer && err == nil {
					call.interactionID = interaction.ID
					effect.builder.computerContinuation = &call
				}
			}
		}
	}
	if interactive != nil {
		if err := interactive.bindRun(effect.builder); err != nil {
			return nil, err
		}
	}
	return service.buildThreadEffectAgent(ctx, effect)
}

func (s *Service) restoreFloretEffectRequest(ctx context.Context, request flruntime.AgentRequest) (floretEffectRequest, error) {
	return s.resolveFloretEffectRequest(ctx, request, nil)
}

func (s *Service) resolveFloretEffectRequest(ctx context.Context, request flruntime.AgentRequest, live *session.Meta) (floretEffectRequest, error) {
	db := s.snapshotThreadStore()
	if db == nil {
		return floretEffectRequest{}, errors.New("Redi thread catalog is unavailable")
	}
	settings, err := db.GetThreadSettingsByCanonicalThreadID(ctxOrBackground(ctx), request.ThreadID.String())
	if err != nil {
		return floretEffectRequest{}, err
	}
	if settings == nil {
		return floretEffectRequest{}, errors.New("Redi thread is not present in the product catalog")
	}
	authority, err := s.executionAuthorityForRequest(ctx, request)
	if err != nil {
		return floretEffectRequest{}, err
	}
	if authority == nil {
		return floretEffectRequest{}, errors.New("Redi execution authority is unavailable after restart")
	}
	if authority.ThreadID != settings.ThreadID {
		return floretEffectRequest{}, threadstore.ErrExecutionAuthorityConflict
	}
	if _, err := parsePermissionType(authority.PermissionType); err != nil {
		return floretEffectRequest{}, err
	}
	// Admission requires RWX session authority. Tool policy is resolved at each
	// authorization boundary independently of this durable identity.
	meta := sessionMetaFromExecutionAuthority(authority)
	var execution frozenExecutionConfig
	if authority.ExecutionConfigJSON != "" {
		if err := json.Unmarshal([]byte(authority.ExecutionConfigJSON), &execution); err != nil {
			return floretEffectRequest{}, err
		}
	}
	// A receipt cannot restore a shell. Only an existing task of this Turn
	// can continue its still-authorized terminal after a question.
	interactive, _ := ctx.Value(turnPreparationKey{}).(*interactiveTurn)
	if execution.TerminalShare != nil && (interactive == nil || !s.sharing.ownsTerminalTask(request, &interactive.meta)) {
		return floretEffectRequest{}, ErrTerminalShareUnavailable
	}
	if workspace := execution.Workspace; workspace != nil {
		if workspace.StorageEndpoint != settings.EndpointID || workspace.StorageNamespace != settings.NamespacePublicID || settings.EndpointID != session.LocalEnvironmentEndpoint || settings.NamespacePublicID != session.LocalEnvironmentNamespace || !workspace.Binding.Valid() || authority.EndpointID != workspace.Binding.EnvPublicID || authority.NamespacePublicID != workspace.Binding.NamespacePublicID {
			return floretEffectRequest{}, threadstore.ErrExecutionAuthorityConflict
		}
		meta.CloudBinding, meta.FloeApp, meta.CodeSpaceID, meta.SessionKind = workspace.Binding, workspace.FloeApp, workspace.CodeSpaceID, workspace.SessionKind
		if interactive != nil {
			if interactive.meta.CloudSession == nil || interactive.thread != settings.ThreadID || interactive.turn != request.TurnID.String() || interactive.meta.ChannelID != meta.ChannelID || !interactive.matches(&meta) {
				return floretEffectRequest{}, errRWXPermissionDenied
			}
			meta = interactive.meta
		}
		live, err := s.currentSharedWorkspaceSession(ctx, &meta)
		if err != nil {
			return floretEffectRequest{}, err
		}
		rootID := settings.ThreadID
		if settings.SideOfThreadID != "" {
			if execution.PersonalOwner == nil || *execution.PersonalOwner != live.PersonalOwner() || settings.SideUserPublicID != sideCreator(live) {
				return floretEffectRequest{}, threadstore.ErrExecutionAuthorityConflict
			}
			rootID = settings.SideOfThreadID
		}
		row, err := s.ordinaryLocalRoot(ctx, rootID)
		if err != nil || row == nil || row.EndpointID != settings.EndpointID || row.NamespacePublicID != settings.NamespacePublicID {
			return floretEffectRequest{}, threadstore.ErrExecutionAuthorityConflict
		}
		meta = *live
	} else if authority.EndpointID != settings.EndpointID || authority.NamespacePublicID != settings.NamespacePublicID {
		return floretEffectRequest{}, threadstore.ErrExecutionAuthorityConflict
	} else if interactive != nil {
		if !interactive.meta.LocalAppSession || !interactive.grant.Current() || interactive.thread != settings.ThreadID || interactive.turn != request.TurnID.String() || execution.PersonalOwner == nil {
			return floretEffectRequest{}, errRWXPermissionDenied
		}
		meta.FloeApp, meta.CodeSpaceID = interactive.meta.FloeApp, interactive.meta.CodeSpaceID
		if !interactive.matches(&meta) {
			return floretEffectRequest{}, errRWXPermissionDenied
		}
		live = &interactive.meta
	}
	var receipt *threadstore.ExecutionAuthority
	if execution.Workspace == nil && execution.Plugin == nil && settings.ParentThreadID == "" &&
		!execution.Options.NoUserInteraction && interactiveTurnKind(request.TurnKind) && liveInteractivePrincipal(live) {
		if !matchesExecutionOwner(live, authority, execution) || (authority.ChannelID != live.ChannelID && !live.LocalAppSession) {
			return floretEffectRequest{}, threadstore.ErrExecutionAuthorityConflict
		}
		if authority.RequestKey == request.RequestKey && authority.ChannelID != live.ChannelID {
			receipt = authority
		}
		meta = *live
	}
	if s.automation != nil {
		owner, b, lookupErr := s.automation.AnyThread(ctx, request.ThreadID.String())
		if lookupErr == nil && b.RunID != "" {
			current, readErr := s.automation.Run(ctx, owner, b.RunID)
			if readErr != nil {
				return floretEffectRequest{}, readErr
			}
			delegated, authErr := s.automationMeta(ctx, owner, current)
			if authErr != nil {
				return floretEffectRequest{}, authErr
			}
			meta = *delegated
		} else if lookupErr != nil && !errors.Is(lookupErr, automation.ErrNotFound) {
			return floretEffectRequest{}, lookupErr
		}
	}
	options := RunOptions{NoUserInteraction: strings.TrimSpace(settings.ParentThreadID) != "", PermissionType: authority.PermissionType}
	modelID := execution.Model
	if modelID == "" && request.TurnKind != flruntime.TurnKindHostWorkContinuation {
		modelID = settings.ModelID
	}
	submissionMode := ""
	if authority.ExecutionConfigJSON != "" {
		options = execution.Options
		submissionMode = execution.SubmissionMode
	}
	var canonicalInput RunInput
	if request.TurnKind == "" {
		canonicalInput, err = canonicalRunInputFromFloret(request)
		if err != nil {
			return floretEffectRequest{}, err
		}
	}
	return floretEffectRequest{meta: meta, receipt: receipt, req: SendUserTurnRequest{
		ClientRequestID: request.RequestKey, ThreadID: request.ThreadID.String(), Model: modelID, roleModelSelected: execution.RoleModelSelected,
		Input: canonicalInput, Options: options, SubmissionMode: submissionMode, TerminalShare: execution.TerminalShare, withoutTerminal: execution.WithoutTerminal,
	}}, nil
}

func canonicalRunInputFromFloret(request flruntime.AgentRequest) (RunInput, error) {
	if err := request.CanonicalTurnInput.Validate(); err != nil {
		return RunInput{}, errors.New("Redi canonical turn input is unavailable")
	}
	return runInputFromFloret(request.CanonicalTurnInput), nil
}

func runInputFromFloret(input flruntime.UserInput) RunInput {
	out := RunInput{Text: input.Text}
	for _, attachment := range input.Attachments {
		if uploadID, err := uploadIDFromFloretResourceRef(attachment.ResourceRef); err == nil {
			out.Attachments = append(out.Attachments, RunAttachmentIn{AttachmentID: uploadID})
		}
	}
	return out
}

func (s *Service) executionAuthorityForRequest(ctx context.Context, request flruntime.AgentRequest) (*threadstore.ExecutionAuthority, error) {
	db := s.snapshotThreadStore()
	if db == nil {
		return nil, errors.New("Redi execution authority store is unavailable")
	}
	if key := strings.TrimSpace(request.RequestKey); key != "" {
		if authority, err := db.GetExecutionAuthority(ctxOrBackground(ctx), key); err != nil || authority != nil {
			return authority, err
		}
	}
	if request.TurnID != "" {
		if authority, err := db.GetExecutionAuthorityByTurn(ctxOrBackground(ctx), request.ThreadID.String(), request.TurnID.String()); err != nil || authority != nil {
			return authority, err
		}
	}
	if request.RetrySource != "" {
		return db.GetExecutionAuthorityByTurn(ctxOrBackground(ctx), request.ThreadID.String(), request.RetrySource.String())
	}
	if request.HostWorkSourceTurnID != "" {
		return db.GetExecutionAuthorityByTurn(ctxOrBackground(ctx), request.ThreadID.String(), request.HostWorkSourceTurnID.String())
	}
	return nil, nil
}

func configureFloretRuntime(host *flruntime.Host) (*floretBootstrapResult, error) {
	if host == nil {
		return nil, errors.New("floret runtime Host is required")
	}
	effects := newFloretEffectAdapter()
	threadRuntime, err := host.ThreadService(effects)
	if err != nil {
		return nil, err
	}
	if _, ok := threadRuntime.(flruntime.ThreadUpdateSource); !ok {
		return nil, errors.New("published Floret ThreadUpdateSource contract is unavailable")
	}
	return &floretBootstrapResult{
		suspend:              host.SuspendExecution,
		threadReadiness:      host.Readiness,
		prepareThread:        host.PrepareThread,
		activate:             host.Activate,
		mediaInventory:       host.MediaInventory,
		threadMediaInventory: host.ThreadMediaInventory,
		close:                func() error { return host.Shutdown(context.Background()) },
		threadRuntime:        threadRuntime,
		effects:              effects,
	}, nil
}

func openFloretRuntime(ctx context.Context, storePath string, progress func(FloretStoreStartupPhase), logger *slog.Logger, work ...func(flruntime.StartupWork)) (*floretBootstrapResult, error) {
	return openFloretRuntimeWith(ctx, storePath, progress, logger, flruntime.Open, work...)
}

func openFloretRuntimeWith(ctx context.Context, storePath string, progress func(FloretStoreStartupPhase), logger *slog.Logger, open floretRuntimeOpener, work ...func(flruntime.StartupWork)) (*floretBootstrapResult, error) {
	host, err := openFloretHost(ctx, storePath, progress, logger, open, work...)
	return bootstrapOpenedFloretHost(host, err)
}

func openTemporaryFloretRuntime(ctx context.Context) (*floretBootstrapResult, error) {
	return bootstrapOpenedFloretHost(flruntime.Open(ctx, flruntime.Options{Storage: flstorage.ThreadMemory(), EnableParentEvents: true, DeferExecution: true}))
}

func bootstrapOpenedFloretHost(host *flruntime.Host, err error) (*floretBootstrapResult, error) {
	if err != nil {
		return nil, err
	}
	result, err := configureFloretRuntime(host)
	if err != nil {
		return nil, errors.Join(err, flowerGenerationCloseError(host.Shutdown(context.Background())))
	}
	return result, nil
}
