package ai

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/session"
)

var ErrRunChanged = errors.New("run changed")
var ErrWaitingPromptChanged = errors.New("waiting prompt changed")
var ErrWaitingUserQueueConflict = errors.New("waiting-user queue request conflicts with waiting response")
var ErrTurnIdempotencyConflict = errors.New("turn id conflicts with a different frozen command")
var ErrInitialTurnStateConflict = errors.New("initial turn frozen state conflicts with canonical creation")
var ErrReadOnlyThread = errors.New("thread is read only")
var ErrThreadModelConflict = errors.New("turn model conflicts with persisted thread model")

const (
	LongTextAttachmentRequiredErrorCode = "long_text_attachment_required"
	inlineTurnTextCodePointLimit        = 50_000
)

var ErrLongTextAttachmentRequired = threadstore.ErrLongTextAttachmentRequired

type typedSendOperation struct {
	done chan struct{}
}

type SendUserTurnRequest struct {
	projectAnswer      *flruntime.MessageContextItem // Built only from an owner-scoped committed answer.
	TerminalShare      *TerminalShareIntent          `json:"terminal_share,omitempty"`
	SubmissionMode     string                        `json:"submission_mode,omitempty"`
	roleModelSelected  bool                          // Set by authenticated role admission only.
	automationInternal bool
	withoutTerminal    bool // Explicit Retry without sharing, never a client-supplied option.
	sharedStart        bool // Route idle workspace Steer through Send without changing the submitted intent.
	// Set only by the authenticated product draft route.
	AppDraftID        string               `json:"-"`
	StorageGeneration string               `json:"storage_generation,omitempty"`
	ClientRequestID   string               `json:"client_request_id,omitempty"`
	ThreadID          string               `json:"thread_id"`
	Create            *CreateThreadRequest `json:"create,omitempty"`
	StagingScopeID    string               `json:"staging_scope_id,omitempty"`
	StagingCapability string               `json:"-"`
	Model             string               `json:"model,omitempty"`
	Input             RunInput             `json:"input"`
	Options           RunOptions           `json:"options"`
}

type SendUserTurnResponse struct {
	PublicCurrent         json.RawMessage      `json:"-"`
	ClientRequestID       string               `json:"client_request_id"`
	ThreadID              string               `json:"thread_id"`
	RunID                 string               `json:"run_id"`
	TurnID                string               `json:"turn_id"`
	Kind                  string               `json:"kind"` // "start" | "queued"
	QueueID               string               `json:"queue_id,omitempty"`
	QueuePosition         int                  `json:"queue_position,omitempty"`
	AppliedPermissionType string               `json:"applied_permission_type,omitempty"`
	Current               flruntime.ThreadView `json:"current"`
}

type preparedUserTurn struct {
	UploadIDs             []string
	StagingScope          *threadstore.UploadStagingScope
	AttachmentClaimPolicy threadstore.AttachmentClaimPolicy
}

func validateInlineTurnText(text string) error {
	if !utf8.ValidString(text) {
		return errors.New("invalid text content")
	}
	if utf8.RuneCountInString(text) > inlineTurnTextCodePointLimit {
		return ErrLongTextAttachmentRequired
	}
	return nil
}

func (s *Service) SendUserTurn(ctx context.Context, meta *session.Meta, req SendUserTurnRequest) (SendUserTurnResponse, error) {
	if side, bound := sideSessionFromContext(ctx); bound {
		if s == nil || side.child != req.ThreadID || !side.matches(meta) {
			return SendUserTurnResponse{}, sql.ErrNoRows
		}
		unlock, err := s.lockSideThreadFamily(ctx, side.storageEndpoint, side.parent)
		if err != nil {
			return SendUserTurnResponse{}, err
		}
		defer unlock()
		ctx, err = s.OpenSideThread(ctx, meta, side.parent, side.child)
		if err != nil {
			return SendUserTurnResponse{}, err
		}
	}
	return s.admitScopedUserTurn(ctx, meta, req, strings.TrimSpace(req.ThreadID))
}

func (s *Service) admitScopedUserTurn(ctx context.Context, meta *session.Meta, req SendUserTurnRequest, uploadTargetID string) (SendUserTurnResponse, error) {
	started := time.Now()
	if s == nil {
		return SendUserTurnResponse{}, errors.New("nil service")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if err := requireRWX(meta); err != nil {
		return SendUserTurnResponse{}, err
	}
	switch req.SubmissionMode {
	case "", "queue":
		req.SubmissionMode = ""
	case "steer":
	default:
		return SendUserTurnResponse{}, errors.New("invalid submission_mode")
	}
	if req.StorageGeneration != s.storageGeneration {
		return SendUserTurnResponse{}, ErrFlowerStorageRestored
	}
	if strings.TrimSpace(req.Input.Text) == "/compact" {
		return SendUserTurnResponse{}, errors.New("use the dedicated context compaction operation")
	}
	if text := strings.TrimSpace(req.Input.Text); text == "/goal" || strings.HasPrefix(text, "/goal ") || strings.HasPrefix(text, "/goal\n") || strings.HasPrefix(text, "/goal\t") {
		return SendUserTurnResponse{}, errors.New("use the dedicated goal management operation")
	}
	if err := validateInlineTurnText(req.Input.Text); err != nil {
		return SendUserTurnResponse{}, err
	}
	endpointID := strings.TrimSpace(meta.EndpointID)
	threadID := strings.TrimSpace(req.ThreadID)
	if endpointID == "" {
		return SendUserTurnResponse{}, errors.New("invalid request")
	}
	if err := s.validateTerminalScope(ctx, meta, threadID, req); err != nil {
		return SendUserTurnResponse{}, err
	}
	if threadID != "" && s.automation != nil {
		owner, b, e := s.automation.AnyThread(ctx, threadID)
		if e == nil {
			if req.TerminalShare != nil {
				return SendUserTurnResponse{}, ErrTerminalShareUnavailable
			}
			expected, _ := automationOwnerForContext(ctx, meta)
			if expected != owner {
				return SendUserTurnResponse{}, automation.ErrNotFound
			}
			if b.RunID != "" && !req.automationInternal {
				return SendUserTurnResponse{}, automation.ErrUnauthorized
			}
		} else if !errors.Is(e, automation.ErrNotFound) {
			return SendUserTurnResponse{}, e
		}
	}
	draftID := req.AppDraftID
	if threadID != "" && s.pluginCreation != nil {
		d, owner, e := s.pluginCreation.Store.ForAnyThread(ctx, threadID)
		if e == nil {
			expected, ownerErr := plugincreation.OwnerFromSession(meta)
			if ownerErr != nil || owner != expected {
				return SendUserTurnResponse{}, plugincreation.ErrNotFound
			}
			if draftID != "" && draftID != d.ID {
				return SendUserTurnResponse{}, plugincreation.ErrNotFound
			}
			draftID = d.ID
		} else if !errors.Is(e, plugincreation.ErrNotFound) {
			return SendUserTurnResponse{}, e
		}
	}
	if draftID != "" {
		if s.pluginCreation == nil {
			return SendUserTurnResponse{}, plugincreation.ErrNotFound
		}
		unlock, e := s.pluginCreation.LockDraft(ctx, meta, draftID)
		if e != nil {
			return SendUserTurnResponse{}, e
		}
		defer unlock()
		owner, e := plugincreation.OwnerFromSession(meta)
		if e != nil {
			return SendUserTurnResponse{}, e
		}
		d, e := s.pluginCreation.Store.Get(ctx, owner, draftID)
		if e != nil {
			return SendUserTurnResponse{}, e
		}
		if d.Lifecycle != "active" {
			return SendUserTurnResponse{}, plugincreation.ErrDeleting
		}
	}

	if req.TerminalShare != nil && (req.SubmissionMode != "steer" || !liveInteractivePrincipal(meta) || s.sharing == nil || draftID != "" || req.Input.StructuredResponse != nil || req.automationInternal) {
		return SendUserTurnResponse{}, ErrTerminalShareUnavailable
	}
	if req.Create != nil {
		if err := req.Input.validateAuthoredContent(); err != nil {
			return SendUserTurnResponse{}, err
		}
		if threadID != "" || strings.TrimSpace(req.ClientRequestID) != "" {
			return SendUserTurnResponse{}, errors.New("top-level thread_id and client_request_id must be omitted for thread creation")
		}
		requestID := strings.TrimSpace(req.Create.ClientRequestID)
		if !validClientRequestID(requestID) {
			return SendUserTurnResponse{}, errors.New("invalid client_request_id")
		}
		leaseKey, newlyAdmitted, err := s.admitAIUserTurn(endpointID, "", requestID)
		if err != nil {
			return SendUserTurnResponse{}, err
		}
		response, err := s.sendInitialUserTurn(ctx, meta, req)
		if err != nil {
			s.rejectAIUserTurnLease(leaseKey, newlyAdmitted)
			return SendUserTurnResponse{}, err
		}
		s.acceptAIUserTurnReceipt(ctx, leaseKey, response.ThreadID)
		return response, nil
	}
	if threadID == "" {
		return SendUserTurnResponse{}, errors.New("invalid request")
	}
	endpointID, err := s.writableThreadStorage(ctx, meta, threadID)
	if err != nil {
		return SendUserTurnResponse{}, err
	}
	if err := s.requireEndpointThreadAuthority(ctx, endpointID, threadID); err != nil {
		return SendUserTurnResponse{}, err
	}
	req.ClientRequestID = strings.TrimSpace(req.ClientRequestID)
	if !validClientRequestID(req.ClientRequestID) {
		return SendUserTurnResponse{}, errors.New("invalid client_request_id")
	}
	leaseKey, newlyAdmitted, err := s.admitAIUserTurn(endpointID, threadID, req.ClientRequestID)
	if err != nil {
		return SendUserTurnResponse{}, err
	}
	if response, handled, err := s.sendTypedExistingThread(ctx, meta, req, uploadTargetID, started); handled {
		if err != nil {
			s.rejectAIUserTurnLease(leaseKey, newlyAdmitted)
			return response, err
		}
		s.acceptAIUserTurnReceipt(ctx, leaseKey, response.ThreadID)
		return response, err
	}
	s.rejectAIUserTurnLease(leaseKey, newlyAdmitted)
	return SendUserTurnResponse{}, errors.New("floret thread runtime not ready")
}

// sendTypedExistingThread is the direct Redi command boundary. It is kept
// deliberately small: product authorization and run preparation happen once,
// then Floret owns the thread lifecycle. No Redeven admission/queue row is
// created for this path.
func (s *Service) sendTypedExistingThread(ctx context.Context, meta *session.Meta, req SendUserTurnRequest, uploadTargetID string, started time.Time) (SendUserTurnResponse, bool, error) {
	if s == nil || strings.TrimSpace(req.ClientRequestID) == "" || strings.TrimSpace(req.ThreadID) == "" {
		return SendUserTurnResponse{}, false, nil
	}
	if s.threadRuntime == nil || s.floretEffects == nil {
		return SendUserTurnResponse{}, false, nil
	}
	unlockPlugin, err := s.lockPluginTurnAdmission(ctx, req.ThreadID)
	if err != nil {
		return SendUserTurnResponse{}, true, err
	}
	defer unlockPlugin()
	unlockCanvas, err := s.lockTessivenExecution(ctx, req.ThreadID)
	if err != nil {
		return SendUserTurnResponse{}, true, err
	}
	defer unlockCanvas()
	storageEndpoint, err := s.writableThreadStorage(ctx, meta, req.ThreadID)
	if err != nil {
		return SendUserTurnResponse{}, true, err
	}
	if storageEndpoint != meta.EndpointID && (req.Input.StructuredResponse != nil || len(req.Input.SecretAnswers) != 0) {
		return SendUserTurnResponse{}, true, errRWXPermissionDenied
	}
	// The composer defaults to Steer even on idle threads. A Cloud member
	// can start a turn under their own grant but cannot steer another run.
	req.sharedStart = req.TerminalShare != nil || storageEndpoint != meta.EndpointID && req.SubmissionMode == "steer"
	if _, side := sideSessionFromContext(ctx); side && req.sharedStart {
		return SendUserTurnResponse{}, true, errRWXPermissionDenied
	}
	executionKey := strings.TrimSpace(req.ClientRequestID)
	opKey := runThreadKey(storageEndpoint, strings.TrimSpace(req.ThreadID)) + "\x00" + executionKey
	operation := &typedSendOperation{done: make(chan struct{})}
	for {
		s.typedSendMu.Lock()
		existing := s.typedSendOps[opKey]
		if existing == nil {
			s.typedSendOps[opKey] = operation
			s.typedSendMu.Unlock()
			break
		}
		s.typedSendMu.Unlock()
		select {
		case <-existing.done:
			// Each request validates its own input after the preceding
			// admission settles, including when that request was rejected.
		case <-ctx.Done():
			return SendUserTurnResponse{}, true, ctx.Err()
		}
	}
	finish := func(resp SendUserTurnResponse, err error) (SendUserTurnResponse, bool, error) {
		if err == nil && !req.automationInternal {
			s.recordSidebarInteraction(ctx, storageEndpoint, resp.ThreadID, executionKey, 0)
		}
		s.typedSendMu.Lock()
		close(operation.done)
		delete(s.typedSendOps, opKey)
		s.typedSendMu.Unlock()
		return resp, true, err
	}
	lookupStarted := time.Now()
	if existing, found, viewErr := s.typedSendLookup(ctx, meta, req); viewErr != nil {
		return finish(SendUserTurnResponse{}, viewErr)
	} else if found {
		return finish(existing, nil)
	}
	if err := req.Input.validateAuthoredContent(); err != nil {
		return finish(SendUserTurnResponse{}, err)
	}
	settingsStarted := time.Now()
	_, settings, unlockSettings, err := s.lockWritableThreadSettings(ctx, storageEndpoint, req.ThreadID)
	if err != nil {
		return finish(SendUserTurnResponse{}, err)
	}
	defer unlockSettings()
	if req.sharedStart {
		current, err := s.readCanonicalThreadState(ctx, req.ThreadID)
		if err != nil {
			return finish(SendUserTurnResponse{}, err)
		}
		if current.Activity != flruntime.ThreadActivityIdle || canonicalThreadBusy(current) {
			if req.TerminalShare != nil {
				return finish(SendUserTurnResponse{}, ErrThreadBusy)
			}
			return finish(SendUserTurnResponse{}, errRWXPermissionDenied)
		}
	}
	modelID, err := s.freezeSendSelection(ctx, meta, &req, settings)
	if err != nil {
		return finish(SendUserTurnResponse{}, err)
	}
	req.Model = modelID
	permission, err := threadPermissionType(settings)
	if err != nil {
		return finish(SendUserTurnResponse{}, err)
	}
	req.Options.PermissionType = permissionTypeString(permission)
	if err := s.requireDesktopModelSourceForSend(ctx, meta, req); err != nil {
		return finish(SendUserTurnResponse{}, err)
	}
	inputStarted := time.Now()
	prepared, normalizedInput, err := s.prepareUserTurnForTarget(ctx, meta, meta.EndpointID, uploadTargetID, req.Model, req.Input, req.StagingScopeID, req.StagingCapability)
	if err != nil {
		return finish(SendUserTurnResponse{}, err)
	}
	if len(prepared.UploadIDs) > 0 && prepared.StagingScope == nil && uploadTargetID != req.ThreadID {
		return finish(SendUserTurnResponse{}, errors.New("initial attachments require an upload staging scope"))
	}
	if len(prepared.UploadIDs) > 0 && prepared.StagingScope != nil {
		s.mu.Lock()
		db := s.threadsDB
		s.mu.Unlock()
		if db == nil {
			return finish(SendUserTurnResponse{}, errors.New("threads store not ready"))
		}
		if err := db.ClaimStagedUploadsToThread(ctx, storageEndpoint, req.ThreadID, prepared.UploadIDs, prepared.AttachmentClaimPolicy, *prepared.StagingScope); err != nil {
			return finish(SendUserTurnResponse{}, err)
		}
	}
	req.Input = normalizedInput
	turnInput, simple, err := simpleTypedTurnInput(req.Input)
	if err != nil {
		return finish(SendUserTurnResponse{}, err)
	}
	var effect *threadEffect
	var contextOwner *run
	if simple {
		owner, contextErr := s.workspaceForAdmission(ctx, meta, req)
		if contextErr != nil {
			return finish(SendUserTurnResponse{}, contextErr)
		}
		contextOwner = owner
	} else {
		effect, err = s.prepareThreadEffect(ctx, meta, executionKey, RunStartRequest{
			ThreadID:          strings.TrimSpace(req.ThreadID),
			Model:             strings.TrimSpace(req.Model),
			Input:             req.Input,
			Options:           req.Options,
			StagingScopeID:    req.StagingScopeID,
			StagingCapability: req.StagingCapability,
		})
		if err != nil {
			return finish(SendUserTurnResponse{}, err)
		}
		effect.builder.pluginFlower, err = s.preparePluginFlowerRun(ctx, meta, req.ThreadID, executionKey)
		if err != nil {
			return finish(SendUserTurnResponse{}, err)
		}
		if err := s.authorizeThreadReferences(ctx, meta, effect.req.Input.ContextAction); err != nil {
			return finish(SendUserTurnResponse{}, err)
		}
		projection, projectionErr := floretContextProjectionForInput(effect.req.Input, effect.builder.canonicalReferenceAuthority, tessivenContextResolver(ctx, s.tessiven))
		if projectionErr != nil {
			return finish(SendUserTurnResponse{}, projectionErr)
		}
		contextOwner = effect.builder

		turnInput, err = effect.builder.floretTurnInput(ctx, effect.req.Input, projection.References)
		if err != nil {
			return finish(SendUserTurnResponse{}, err)
		}
		turnInput.Context = projection.Context
	}
	if req.projectAnswer != nil {
		turnInput.Context = append(turnInput.Context, *req.projectAnswer)
	}
	if err := contextOwner.attachTurnRules(ctx, &turnInput); err != nil {
		return finish(SendUserTurnResponse{}, err)
	}
	if err := turnInput.Validate(); err != nil {
		return finish(SendUserTurnResponse{}, err)
	}
	id := identity.ThreadID(req.ThreadID)
	authorityStarted := time.Now()
	var discardWaiting func()
	if req.SubmissionMode == "steer" && !req.sharedStart {
		discardWaiting, err = s.stageWaitingSteer(ctx, id, meta)
		if err != nil {
			return finish(SendUserTurnResponse{}, err)
		}
	}
	pending, err := s.stageThreadRequest(ctx, meta, req, effect, permission)
	if err != nil {
		if discardWaiting != nil {
			discardWaiting()
		}
		return finish(SendUserTurnResponse{}, err)
	}
	authorityReady := time.Now()
	result, err := s.admitTypedUserInput(ctx, req, turnInput)
	if err != nil {
		pending.abort()
		if discardWaiting != nil {
			discardWaiting()
		}
		s.floretEffects.drop(identity.ThreadID(req.ThreadID), executionKey)
		return finish(SendUserTurnResponse{}, err)
	}
	if result.TurnID == "" && (pending != nil || meta.CloudSession != nil || meta.LocalAppSession || liveInteractivePrincipal(meta)) {
		// A command racing with another admission may already be queued by
		// Floret. Keep its actual receipt but never queue the live capability.
		pending.abort()
		s.floretEffects.drop(id, executionKey)
	}
	if req.SubmissionMode == "steer" && !req.sharedStart {
		if !s.steeringStartedTurn(ctx, id, executionKey, result.TurnID, result.RunID) {
			s.floretEffects.drop(id, executionKey)
		}
	}
	// Agent preparation binds the admitted turn to the authority persisted above.
	// A second product write after canonical acceptance must not turn an accepted
	// request into a rejected response, or duplicate that execution-owned write.
	response := sendUserTurnReceipt(req.ClientRequestID, result)
	ackAt := time.Now()
	response, handled, err := finish(response, nil)
	level := slog.LevelDebug
	if time.Since(started) >= time.Second {
		level = slog.LevelInfo
	}
	s.log.Log(ctx, level, "Redi send admission", "started_at", started.UTC(), "thread_id", result.ThreadID, "turn_id", result.TurnID, "run_id", result.RunID,
		"scope_and_lock_ms", lookupStarted.Sub(started).Milliseconds(), "lookup_ms", settingsStarted.Sub(lookupStarted).Milliseconds(),
		"settings_ms", inputStarted.Sub(settingsStarted).Milliseconds(), "input_and_rules_ms", authorityStarted.Sub(inputStarted).Milliseconds(),
		"authority_ms", authorityReady.Sub(authorityStarted).Milliseconds(), "prepare_ms", authorityReady.Sub(started).Milliseconds(),
		"admission_ms", ackAt.Sub(authorityReady).Milliseconds(), "receipt_ms", time.Since(ackAt).Milliseconds())
	return response, handled, err
}

func (s *Service) steeringStartedTurn(ctx context.Context, id identity.ThreadID, key string, turn identity.TurnID, run identity.RunID) bool {
	reader, ok := s.threadRuntime.(flruntime.ThreadSendStateReader)
	if !ok {
		return false
	}
	state, found, err := reader.LookupSendState(context.WithoutCancel(ctx), flruntime.LookupSendInput{ThreadID: id, RequestKey: flruntime.RequestKey(key)})
	return err == nil && found && state.State == flruntime.SendStarted && state.TurnID == turn && state.RunID == run
}

func (s *Service) requireDesktopModelSourceForSend(ctx context.Context, meta *session.Meta, req SendUserTurnRequest) error {
	modelID := strings.TrimSpace(req.Model)
	if modelID == "" {
		return errors.New("thread model is unavailable")
	}
	if !isDesktopModelSourceModelID(modelID) {
		return nil
	}
	allowed, err := s.desktopModelSourceModelAllowed(ctx, modelID)
	if err != nil {
		return err
	}
	if !allowed {
		return errors.New("desktop model is not available")
	}
	return nil
}

func freezeExistingThreadModel(requestedModel string, persistedModel string) (string, error) {
	persistedModel = strings.TrimSpace(persistedModel)
	if persistedModel == "" {
		return "", errors.New("thread model is unavailable")
	}
	requestedModel = strings.TrimSpace(requestedModel)
	if requestedModel != "" && requestedModel != persistedModel {
		return "", ErrThreadModelConflict
	}
	return persistedModel, nil
}

// Native clients assert the displayed thread or live Project role model. A typed
// plugin send instead chooses a model for this request and freezes its effort.
func (s *Service) freezeSendSelection(ctx context.Context, meta *session.Meta, req *SendUserTurnRequest, settings *threadstore.ThreadSettings) (string, error) {
	a, _ := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
	model := settings.ModelID
	if a.Selection == nil {
		scope, project := projectThreadScope(ctx)
		if !project {
			return freezeExistingThreadModel(req.Model, settings.ModelID)
		}
		if s.projectThreads == nil {
			return "", ErrProjectThreadScope
		}
		binding, found, err := s.projectThreads.Thread(ctx, scope.Owner, req.ThreadID)
		if err != nil || !found || binding.ProjectID != scope.ProjectID || binding.Archived || binding.Disabled {
			return "", ErrProjectThreadScope
		}
		// A role preference is the assertion target for ordinary input only. Bound
		// deliveries and specialist assignments keep their admitted thread selection.
		if binding.WorkItemID == "" && !binding.Delivery && binding.ChatModel != "" {
			model = binding.ChatModel
			req.roleModelSelected = true
		}
		if _, err := freezeExistingThreadModel(req.Model, model); err != nil {
			return "", err
		}
	} else if a.Selection.Model != "" {
		model = a.Selection.Model
	}
	reasoning, err := s.freezeThreadReasoning(ctx, meta, settings, model, req.Options.ReasoningSelection)
	if err != nil {
		return "", err
	}
	req.Options.ReasoningSelection = reasoning
	return model, nil
}

func (s *Service) freezeThreadReasoning(ctx context.Context, meta *session.Meta, settings *threadstore.ThreadSettings, model string, requested config.AIReasoningSelection) (config.AIReasoningSelection, error) {
	capability, modelDefault, ok, err := s.threadReasoningDefaults(ctx, meta, model)
	if err != nil {
		return config.AIReasoningSelection{}, err
	}
	if !ok {
		return config.AIReasoningSelection{}, errors.New("selected model is unavailable")
	}
	var threadDefault config.AIReasoningSelection
	if model == settings.ModelID {
		threadDefault, err = parseStoredReasoningSelection(settings.ReasoningSelectionJSON)
		if err != nil {
			return config.AIReasoningSelection{}, err
		}
	}
	reasoning, err := resolveEffectiveReasoning(capability, requested, threadDefault, modelDefault)
	if err != nil {
		return config.AIReasoningSelection{}, reasoningSelectionError(model, err)
	}
	return reasoning.Effective, nil
}

// Receipt identity comes from this request's canonical marker, never the active
// execution of another queued request. Presentation is read independently.
func sendUserTurnReceipt(requestID string, ack flruntime.ThreadCommandAck) SendUserTurnResponse {
	response := SendUserTurnResponse{ClientRequestID: requestID, ThreadID: ack.ThreadID.String(), TurnID: ack.TurnID.String(), RunID: ack.RunID.String(), Kind: "start"}
	if ack.TurnID == "" {
		response.Kind, response.QueueID = "queued", "queue:"+requestID
	}
	return response
}

func queuedInputFor(view flruntime.ThreadView, requestKey string) (flruntime.QueuedInput, bool) {
	for _, queued := range view.Queue {
		if queued.RequestKey == requestKey {
			return queued, true
		}
	}
	return flruntime.QueuedInput{}, false
}

func simpleTypedTurnInput(input RunInput) (flruntime.TurnInput, bool, error) {
	if len(input.Attachments) > 0 || input.ContextAction != nil || input.StructuredResponse != nil || len(input.SecretAnswers) > 0 {
		return flruntime.TurnInput{}, false, nil
	}
	if err := validateAuthoredContent(input.Text, false); err != nil {
		return flruntime.TurnInput{}, true, err
	}
	turnInput := flruntime.TurnInput{Text: input.Text}
	if err := turnInput.Validate(); err != nil {
		return flruntime.TurnInput{}, true, err
	}
	return turnInput, true, nil
}

func (s *Service) workspaceForAdmission(ctx context.Context, meta *session.Meta, req SendUserTurnRequest) (*run, error) {
	endpoint, err := s.writableThreadStorage(ctx, meta, req.ThreadID)
	if err != nil {
		return nil, err
	}
	var settings *threadstore.ThreadSettings
	if _, side := sideSessionFromContext(ctx); side || endpoint == meta.EndpointID {
		settings, err = s.threadSettingsForRead(ctx, meta, req.ThreadID)
	} else {
		settings, err = s.ordinaryLocalRoot(ctx, req.ThreadID)
	}
	if err != nil {
		return nil, err
	}
	if settings == nil {
		return nil, errors.New("thread not found")
	}
	permission, err := parsePermissionType(req.Options.PermissionType)
	if err != nil {
		return nil, err
	}
	workingDir, err := s.executionWorkingDir(ctx, meta, settings, req.ClientRequestID)
	if err != nil {
		return nil, err
	}
	projectDir, err := s.executionProjectDir(ctx, meta, settings)
	if err != nil {
		return nil, err
	}
	metaCopy := *meta
	bind, err := s.runScopeForThread(ctx, meta, settings)
	if err != nil {
		return nil, err
	}
	hostCapabilities, err := s.bindRunHostCapabilities(&metaCopy, settings, bind)
	if err != nil {
		return nil, err
	}
	hostCapabilities.catalogEndpointID = endpoint
	skills, mcp, err := s.threadExtensionManagers(ctx, meta, hostCapabilities.authorityThreadID, settings.ParentThreadID)
	if err != nil {
		return nil, err
	}
	r := newRun(runOptions{
		StateDir: s.stateDir, TaskFiles: &s.taskFiles, HostCapabilities: hostCapabilities,
		PlatformHTTPTransport: s.platformHTTPTransport,
		Log:                   s.log, AgentHomeDir: s.agentHomeDir, WorkingDir: workingDir, ProjectDir: projectDir, FilesystemScope: s.scope, Shell: s.shell,
		SessionMeta: &metaCopy, EndpointID: strings.TrimSpace(meta.EndpointID), ThreadID: strings.TrimSpace(req.ThreadID),
		NoUserInteraction: req.Options.NoUserInteraction, FloretThreadRuntime: s.threadRuntime, SkillManager: skills, MCPManager: mcp,
	})
	if err := r.limitProjectDelivery(ctx); err != nil {
		return nil, err
	}
	if err := r.bindAutomationWorkspace(ctx); err != nil {
		return nil, err
	}
	r.pluginFlower, err = s.preparePluginFlowerRun(ctx, meta, req.ThreadID, req.ClientRequestID)
	if err != nil {
		return nil, err
	}
	r.setPermissionState(permission, PermissionSnapshot{})
	if settings.SideOfThreadID != "" {
		r.allowSubagentDelegate = false
	}
	r.subagentRuntime = newServiceFloretSubagentRuntime(s, r)
	return r, nil
}

func (s *Service) typedSendLookup(ctx context.Context, meta *session.Meta, req SendUserTurnRequest) (SendUserTurnResponse, bool, error) {
	threadID, requestID := strings.TrimSpace(req.ThreadID), strings.TrimSpace(req.ClientRequestID)
	typed, err := s.typedFloretRuntime()
	if err != nil {
		return SendUserTurnResponse{}, false, nil
	}
	// The existing authorization record freezes the submitted routing intent.
	// A transport retry cannot switch an accepted queue command into steering.
	if s.threadsDB != nil {
		authority, readErr := s.threadsDB.GetExecutionAuthority(ctx, requestID)
		if readErr != nil {
			return SendUserTurnResponse{}, false, readErr
		}
		if authority != nil {
			if authority.ThreadID != threadID || authority.EndpointID != meta.EndpointID || authority.NamespacePublicID != meta.NamespacePublicID || authority.UserPublicID != meta.UserPublicID {
				return SendUserTurnResponse{}, true, ErrTurnIdempotencyConflict
			}
			var frozen frozenExecutionConfig
			if authority.ExecutionConfigJSON != "" {
				if err := json.Unmarshal([]byte(authority.ExecutionConfigJSON), &frozen); err != nil {
					return SendUserTurnResponse{}, false, err
				}
			}
			if frozen.SubmissionMode != req.SubmissionMode || !sameTerminalIntent(frozen.TerminalShare, req.TerminalShare) {
				return SendUserTurnResponse{}, true, ErrTurnIdempotencyConflict
			}
			if frozen.Plugin != nil && frozen.Plugin.Selection != nil {
				a, ok := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
				if !ok || a.BindingID != frozen.Plugin.BindingID || a.Selection == nil || *a.Selection != *frozen.Plugin.Selection {
					return SendUserTurnResponse{}, true, ErrTurnIdempotencyConflict
				}
			}
		}
	}
	var original flruntime.UserInput
	var found bool
	if req.SubmissionMode == "steer" && !req.sharedStart {
		reader, ok := typed.(flruntime.ThreadSteeringReader)
		if !ok {
			return SendUserTurnResponse{}, false, errors.New("published Floret steering lookup is unavailable")
		}
		original, found, err = reader.LookupSteer(ctx, flruntime.LookupSteerInput{ThreadID: identity.ThreadID(threadID), RequestKey: flruntime.RequestKey(requestID)})
	} else {
		reader, ok := typed.(flruntime.ThreadSendReader)
		if !ok {
			return SendUserTurnResponse{}, false, errors.New("floret send lookup is unavailable")
		}
		original, found, err = reader.LookupSend(ctx, flruntime.LookupSendInput{ThreadID: identity.ThreadID(threadID), RequestKey: flruntime.RequestKey(requestID)})
	}
	if err != nil || !found {
		return SendUserTurnResponse{}, false, err
	}
	comparison := original
	if req.projectAnswer != nil {
		if len(original.Context) == 0 || original.Context[0] != *req.projectAnswer {
			return SendUserTurnResponse{}, true, ErrTurnIdempotencyConflict
		}
		comparison.Context = original.Context[1:]
	}
	if err := s.validateTypedSendReplay(meta, req.Input, comparison); err != nil {
		return SendUserTurnResponse{}, true, err
	}
	ack, err := s.admitTypedUserInput(ctx, req, original)
	if err != nil {
		return SendUserTurnResponse{}, false, err
	}
	return sendUserTurnReceipt(requestID, ack), true, nil
}

func (s *Service) admitTypedUserInput(ctx context.Context, req SendUserTurnRequest, input flruntime.UserInput) (flruntime.ThreadCommandAck, error) {
	if req.SubmissionMode == "steer" && !req.sharedStart {
		commands, ok := s.threadRuntime.(flruntime.ThreadSteeringCommandService)
		if !ok {
			return flruntime.ThreadCommandAck{}, errors.New("published Floret steering acknowledgment is unavailable")
		}
		return commands.SteerAck(ctx, flruntime.SteerInput{ThreadID: identity.ThreadID(req.ThreadID), RequestKey: flruntime.RequestKey(req.ClientRequestID), Input: input})
	}
	commands, ok := s.threadRuntime.(flruntime.ThreadCommandService)
	if !ok {
		return flruntime.ThreadCommandAck{}, errors.New("published Floret command acknowledgment is unavailable")
	}
	return commands.SendAck(ctx, flruntime.SendInput{ThreadID: identity.ThreadID(req.ThreadID), RequestKey: flruntime.RequestKey(req.ClientRequestID), Input: input})
}

func (s *Service) validateTypedSendReplay(meta *session.Meta, input RunInput, original flruntime.UserInput) error {
	var authority *flowerCanonicalReferenceTargetAuthority
	if flowerContextActionRequiresCanonicalReferenceAuthority(input.ContextAction) {
		resolved, err := resolveFlowerCanonicalReferenceTargetAuthority(meta.EndpointID, s.ToolTargetPolicy())
		if err != nil {
			return err
		}
		authority = &resolved
	}
	projection, err := floretContextProjectionForInput(input, authority, tessivenContextResolver(context.Background(), s.tessiven))
	if err != nil {
		return err
	}
	if len(input.Attachments) != len(original.Attachments) {
		return ErrTurnIdempotencyConflict
	}
	for i, attachment := range input.Attachments {
		id, err := uploadIDFromFloretResourceRef(original.Attachments[i].ResourceRef)
		if err != nil {
			return err
		}
		if strings.TrimSpace(attachment.AttachmentID) != id {
			return ErrTurnIdempotencyConflict
		}
	}
	submittedContext := slices.DeleteFunc(slices.Clone(original.Context), func(item flruntime.MessageContextItem) bool {
		return item.Kind == "runtime_context" || item.Kind == turnRuleKind
	})
	if floretUserInputText(input) != original.Text || !slices.Equal(projection.References, original.References) || !slices.Equal(projection.Context, submittedContext) {
		return ErrTurnIdempotencyConflict
	}
	return nil
}

func (s *Service) SubmitRequestUserInputResponse(ctx context.Context, meta *session.Meta, req SubmitRequestUserInputResponseRequest) (SubmitRequestUserInputResponseResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	receipt, err := s.admitInputResponse(ctx, meta, req)
	if err != nil {
		return SubmitRequestUserInputResponseResponse{}, err
	}
	return s.presentInputReceipt(ctx, meta, receipt), nil
}

func (s *Service) presentInputReceipt(ctx context.Context, meta *session.Meta, receipt SubmitRequestUserInputResponseResponse) SubmitRequestUserInputResponseResponse {
	public, err := s.MarshalFlowerHistoryCurrent(ctx, meta, receipt.Current.ThreadID.String())
	if err != nil {
		if s.log != nil {
			s.log.Warn("ai: input accepted without a reading window", "thread_id", receipt.Current.ThreadID.String(), "invalidated", errors.Is(err, flruntime.ErrThreadUpdateInvalidated))
		}
		receipt.Current = flruntime.ThreadView{}
	} else {
		receipt.PublicCurrent = public
	}
	return receipt
}

func (s *Service) admitInputResponse(ctx context.Context, meta *session.Meta, req SubmitRequestUserInputResponseRequest) (SubmitRequestUserInputResponseResponse, error) {
	if s == nil {
		return SubmitRequestUserInputResponseResponse{}, errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return SubmitRequestUserInputResponseResponse{}, err
	}
	endpointID := strings.TrimSpace(meta.EndpointID)
	threadID := strings.TrimSpace(req.ThreadID)
	if endpointID == "" || threadID == "" {
		return SubmitRequestUserInputResponseResponse{}, errors.New("invalid request")
	}
	storage, err := s.writableThreadStorage(ctx, meta, threadID)
	if err != nil {
		return SubmitRequestUserInputResponseResponse{}, err
	}
	if err := s.requireEndpointThreadAuthority(ctx, storage, threadID); err != nil {
		return SubmitRequestUserInputResponseResponse{}, err
	}
	unlockCanvas, err := s.lockTessivenExecution(ctx, threadID)
	if err != nil {
		return SubmitRequestUserInputResponseResponse{}, err
	}
	defer unlockCanvas()
	_, settings, unlockSettings, err := s.lockCanonicalThreadSettingsMutation(ctx, storage, threadID)
	if err != nil {
		return SubmitRequestUserInputResponseResponse{}, err
	}
	defer unlockSettings()
	if _, err := freezeExistingThreadModel(req.Model, settings.ModelID); err != nil {
		return SubmitRequestUserInputResponseResponse{}, err
	}
	typed, err := s.typedFloretRuntime()
	if err != nil {
		return SubmitRequestUserInputResponseResponse{}, err
	}
	view, err := typed.View(ctx, identity.ThreadID(threadID))
	if err != nil {
		return SubmitRequestUserInputResponseResponse{}, err
	}
	promptID := strings.TrimSpace(req.Response.PromptID)
	if promptID == "" {
		return SubmitRequestUserInputResponseResponse{}, ErrWaitingPromptChanged
	}
	interactionID := ""
	var inputInteraction flruntime.ThreadInteraction
	for _, interaction := range view.Interactions {
		if interaction.Kind != flruntime.ThreadInteractionInput {
			continue
		}
		if strings.TrimSpace(interaction.ID) == promptID || strings.TrimSpace(interaction.ToolCallID) == promptID {
			interactionID = strings.TrimSpace(interaction.ID)
			inputInteraction = interaction
			break
		}
	}
	if interactionID == "" {
		return SubmitRequestUserInputResponseResponse{}, ErrWaitingPromptChanged
	}
	if !s.localTurnOwner(meta, threadID) {
		return SubmitRequestUserInputResponseResponse{}, errRWXPermissionDenied
	}
	if storage != endpointID && (inputInteraction.Resolved || inputInteraction.TurnID != view.TurnID || !s.ownsCloudTurn(ctx, meta, threadID, view.TurnID.String())) {
		return SubmitRequestUserInputResponseResponse{}, errRWXPermissionDenied
	}
	var discard func()
	if !inputInteraction.Resolved {
		if !s.computerUseEnabled() && resolveComputerInputEvidence(view, inputInteraction) != nil {
			return SubmitRequestUserInputResponseResponse{}, errComputerUseDisabled
		}
		authority, err := s.executionAuthorityForRequest(ctx, flruntime.AgentRequest{ThreadID: identity.ThreadID(threadID), TurnID: inputInteraction.TurnID})
		if err != nil {
			return SubmitRequestUserInputResponseResponse{}, err
		}
		if authority == nil {
			return SubmitRequestUserInputResponseResponse{}, errors.New("input continuation execution authority is unavailable")
		}
		if storage == endpointID {
			if err := checkInteractionOwner(meta, authority); err != nil {
				return SubmitRequestUserInputResponseResponse{}, err
			}
		}
		// A local reconnect gets its own receipt when Floret starts the Run.
		// A Cloud response continues under the existing turn grant.
		if storage != endpointID || authority.ChannelID == meta.ChannelID {
			if err := s.persistExecutionAuthorityRecord(ctx, authority, "continue-input:"+interactionID, inputInteraction.TurnID.String()); err != nil {
				return SubmitRequestUserInputResponseResponse{}, err
			}
		}
		discard, err = s.stageInteraction(ctx, view.ThreadID, inputInteraction.TurnID, meta)
		if err != nil {
			return SubmitRequestUserInputResponseResponse{}, err
		}
	}
	answers := make(map[string]string, len(req.Response.Answers))
	for questionID, answer := range req.Response.Answers {
		questionID = strings.TrimSpace(questionID)
		if questionID == "" {
			continue
		}
		value := strings.TrimSpace(answer.ChoiceID)
		if value == "" {
			value = strings.TrimSpace(answer.Text)
		}
		answers[questionID] = value
	}
	respond := func() (flruntime.ThreadView, error) {
		return typed.Respond(ctx, flruntime.RespondInput{
			ThreadID: identity.ThreadID(threadID), InteractionID: interactionID,
			Answers:    []flruntime.InteractionAnswer{{InteractionID: interactionID, Input: answers}},
			RequestKey: flruntime.RequestKey("respond:" + promptID),
		})
	}
	result, err := respond()
	if err != nil {
		if discard != nil {
			discard()
		}
		return SubmitRequestUserInputResponseResponse{}, err
	}
	s.recordSidebarAnswers(ctx, storage, result, []string{interactionID})
	return SubmitRequestUserInputResponseResponse{Kind: "accepted", ConsumedWaitingPromptID: promptID, Current: result}, nil
}

func (s *Service) prepareUserTurnForTarget(ctx context.Context, meta *session.Meta, endpointID string, targetID string, modelID string, input RunInput, stagingScopeID string, stagingCapability string) (preparedUserTurn, RunInput, error) {
	if s == nil {
		return preparedUserTurn{}, input, errors.New("nil service")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	endpointID = strings.TrimSpace(endpointID)
	targetID = strings.TrimSpace(targetID)
	if meta == nil || endpointID == "" || targetID == "" {
		return preparedUserTurn{}, input, errors.New("invalid request")
	}
	if err := validateInlineTurnText(input.Text); err != nil {
		return preparedUserTurn{}, input, err
	}

	owner, err := NewUploadOwner(endpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		return preparedUserTurn{}, input, err
	}
	var stagingScope *threadstore.UploadStagingScope
	stagingScopeID = strings.TrimSpace(stagingScopeID)
	if stagingScopeID != "" {
		scope, authorizeErr := s.authorizeUploadStagingScope(ctx, owner, stagingScopeID, stagingCapability)
		if authorizeErr != nil {
			return preparedUserTurn{}, input, authorizeErr
		}
		if strings.TrimSpace(scope.TargetID) != targetID {
			return preparedUserTurn{}, input, errors.New("upload staging target changed")
		}
		stagingScope = &scope
	}
	input, uploadIDs, attachmentPolicy, err := s.prepareInputAttachmentClaimPolicy(ctx, owner, stagingScope, input)
	if err != nil {
		return preparedUserTurn{}, input, err
	}
	return preparedUserTurn{
		UploadIDs: uploadIDs, StagingScope: stagingScope, AttachmentClaimPolicy: attachmentPolicy,
	}, input, nil
}
