package ai

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/logsafe"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/tessiven"
)

func newProductRequestID(prefix string) (string, error) {
	b := make([]byte, 18)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return strings.TrimSpace(prefix) + base64.RawURLEncoding.EncodeToString(b), nil
}

func validClientRequestID(clientRequestID string) bool {
	clientRequestID = strings.TrimSpace(clientRequestID)
	_, err := identity.ParseLogicalRequestID(clientRequestID)
	return err == nil
}

func threadPermissionType(th *threadstore.ThreadSettings) (FlowerPermissionType, error) {
	if th == nil {
		return "", errors.New("thread permission settings are missing")
	}
	raw := strings.TrimSpace(th.PermissionType)
	if raw == "" {
		return "", errors.New("thread permission setting is empty")
	}
	permissionType, err := parsePermissionType(raw)
	if err != nil {
		return "", fmt.Errorf("parse thread permission setting: %w", err)
	}
	return permissionType, nil
}

func (s *Service) threadViewFromRecord(ctx context.Context, meta *session.Meta, th *threadstore.ThreadSettings, current flruntime.ThreadView, summary *flruntime.ThreadSummary) (ThreadView, error) {
	view, err := s.threadViewFromRuntimeCurrent(ctx, th, current, summary)
	if err != nil {
		return ThreadView{}, err
	}
	view.WaitingPrompt = requestUserInputPromptFromCurrent(current)
	children, err := s.listFlowerSubagentsForParent(ctx, current.ThreadID)
	if err != nil {
		return ThreadView{}, err
	}
	view.Subagents = children
	view.StopScope, err = s.flowerStopScope(ctx, meta, current.ThreadID)
	return view, err
}

func (s *Service) threadSettingsView(ctx context.Context, th *threadstore.ThreadSettings) (ThreadView, error) {
	if th == nil {
		return ThreadView{}, errors.New("thread settings are missing")
	}
	permissionType, err := threadPermissionType(th)
	if err != nil {
		return ThreadView{}, err
	}
	workingDir, err := s.threadWorkspacePath(th.ThreadID)
	if err != nil {
		return ThreadView{}, err
	}
	projectDir := th.WorkingDir
	workingDir = th.EffectiveWorkingDir(workingDir)
	w, _, err := workspaceForAutomationThread(ctx, s.automation, th.ThreadID)
	if err != nil {
		return ThreadView{}, err
	}
	if w != nil {
		projectDir = ""
		if w.attempt != "" {
			workingDir = w.attempt
		}
	}
	reasoningSelection, err := parseStoredReasoningSelection(th.ReasoningSelectionJSON)
	if err != nil {
		return ThreadView{}, err
	}
	canvasID, err := s.tessivenThreadCanvas(ctx, th.ThreadID)
	if err != nil {
		return ThreadView{}, err
	}
	var sideMode string
	if w == nil && canvasID == "" {
		sideMode, err = s.sideCapability(ctxOrBackground(ctx), th)
		if err != nil {
			return ThreadView{}, err
		}
	}
	return ThreadView{
		catalogEndpointID:     th.EndpointID,
		TessivenCanvasID:      canvasID,
		ThreadID:              strings.TrimSpace(th.ThreadID),
		ModelID:               strings.TrimSpace(th.ModelID),
		PermissionType:        permissionTypeString(permissionType),
		WorkingDir:            workingDir,
		ProjectDir:            projectDir,
		RunStatus:             string(RunStateIdle),
		ReasoningSelection:    reasoningSelection,
		PersistentSideThreads: sideMode,
		SideContextOnly:       sideMode == "create",
		// Model capability is live catalog state. Read projections preserve the
		// stored selection and let the current model catalog decorate it in UI.
		ReasoningCapability: config.AIReasoningCapability{},
		PinnedAtUnixMs:      th.PinnedAtUnixMs,
		PinRank:             th.PinRank,
		SettingsRevision:    th.SettingsUpdatedAtUnixMs,
		InteractionAtUnixMs: th.InteractionAtUnixMs,
	}, nil
}

func applyThreadSummaryPresentation(view *ThreadView, summary *flruntime.ThreadSummary) {
	if view == nil || summary == nil {
		return
	}
	view.Title = strings.TrimSpace(summary.Title)
	view.TitleStatus = strings.TrimSpace(string(summary.TitleStatus))
	view.TitleGeneration = summary.TitleGeneration
	if !summary.CreatedAt.IsZero() {
		view.CreatedAtUnixMs = summary.CreatedAt.UnixMilli()
	}
	if !summary.UpdatedAt.IsZero() {
		view.UpdatedAtUnixMs = summary.UpdatedAt.UnixMilli()
		view.RunUpdatedAtUnixMs = view.UpdatedAtUnixMs
	}
	view.LastMessagePreview = strings.TrimSpace(summary.LastItemPreview)
	if !summary.LastItemAt.IsZero() {
		view.LastMessageAtUnixMs = summary.LastItemAt.UnixMilli()
	} else if view.LastMessagePreview != "" {
		view.LastMessageAtUnixMs = view.UpdatedAtUnixMs
	}
}

// flowerThreadRuntimeProjection is the common lifecycle projection input for
// both Floret summaries and complete current views. Keeping this shape small
// prevents either source from growing a second Redi-specific state machine.
type flowerThreadRuntimeProjection struct {
	PauseCount   int
	Cancellation *flruntime.ThreadCancellation
	QueueCount   int
	Activity     flruntime.ThreadActivity
	Attention    flruntime.AttentionSummary
	LastOutcome  *flruntime.TurnOutcome
	Failure      *flruntime.ThreadTurnFailure
	RunID        identity.RunID
	TurnID       identity.TurnID
	RunProgress  *flruntime.ThreadRunProgress
}

func flowerThreadRuntimeProjectionFromSummary(summary flruntime.ThreadSummary) flowerThreadRuntimeProjection {
	return flowerThreadRuntimeProjection{
		PauseCount: summary.PauseCount, QueueCount: summary.QueueCount,
		Cancellation: summary.Cancellation,
		Activity:     summary.Activity,
		Attention:    summary.Attention,
		LastOutcome:  summary.LastOutcome,
		Failure:      summary.Failure,
		RunID:        summary.RunID,
		TurnID:       summary.TurnID,
		RunProgress:  summary.RunProgress,
	}
}

func flowerThreadRuntimeProjectionFromCurrent(current flruntime.ThreadView) flowerThreadRuntimeProjection {
	return flowerThreadRuntimeProjection{
		PauseCount: current.PauseCount, QueueCount: len(current.Queue),
		Cancellation: current.Cancellation,
		Activity:     current.Activity,
		Attention:    current.Attention,
		LastOutcome:  current.LastOutcome,
		Failure:      current.Failure,
		RunID:        current.RunID,
		TurnID:       current.TurnID,
		RunProgress:  current.RunProgress,
	}
}

func applyFlowerThreadRuntimeProjection(view *ThreadView, projection flowerThreadRuntimeProjection) {
	if view == nil {
		return
	}
	view.Cancellation = cloneFlowerCancellation(projection.Cancellation)
	view.QueuedTurnCount = projection.QueueCount
	view.RunErrorCode = ""
	view.RunError = ""
	view.RunErrorDetail = ""
	approvalCount := projection.Attention.ApprovalCount
	pending := approvalCount > 0
	view.ApprovalPending = &pending
	view.ApprovalPendingCount = approvalCount
	lifecycle := projectFlowerThreadLifecycle(projection.Activity, projection.Attention, projection.LastOutcome, projection.Failure)
	view.RunStatus, view.RunErrorCode, view.RunError = lifecycle.RunStatus, lifecycle.RunErrorCode, lifecycle.RunError
	if projection.PauseCount > 0 && projection.Activity == flruntime.ThreadActivityActive && approvalCount == 0 {
		view.RunStatus = "waiting_user"
	}
	if view.RunErrorCode != "" {
		view.RunErrorDetail = scopedFailureDetail(projection.Failure, view.ThreadID, projection.TurnID.String(), projection.RunID.String())
	}
	if projection.Activity == flruntime.ThreadActivityActive && projection.RunID != "" {
		view.ActiveRunID = projection.RunID.String()
	} else {
		view.ActiveRunID = ""
	}
	view.RunProgress = flowerRunProgress(projection.RunID, projection.TurnID, projection.RunProgress)
}

func finalizeFlowerThreadView(view *ThreadView) {
	if view == nil {
		return
	}
	view.FlowerActivity = FlowerThreadReadSnapshot{
		ActivityRevision: max(view.UpdatedAtUnixMs, view.LastMessageAtUnixMs),
	}
}

func (s *Service) threadViewFromSummary(ctx context.Context, th *threadstore.ThreadSettings, summary flruntime.ThreadSummary) (ThreadView, error) {
	if th == nil {
		return ThreadView{}, errors.New("thread settings are missing")
	}
	threadID := strings.TrimSpace(th.ThreadID)
	summaryID := strings.TrimSpace(summary.ID.String())
	if threadID == "" || summaryID == "" || threadID != summaryID {
		return ThreadView{}, errors.New("thread identity differs between settings and canonical summary")
	}
	view, err := s.threadSettingsView(ctx, th)
	if err != nil {
		return ThreadView{}, err
	}
	applyThreadSummaryPresentation(&view, &summary)
	applyFlowerThreadRuntimeProjection(&view, flowerThreadRuntimeProjectionFromSummary(summary))
	finalizeFlowerThreadView(&view)
	return view, nil
}

func (s *Service) readCanonicalThreadState(ctx context.Context, threadID string) (flruntime.ThreadView, error) {
	typed, err := s.typedFloretRuntime()
	if err != nil {
		return flruntime.ThreadView{}, err
	}
	return typed.View(ctxOrBackground(ctx), identity.ThreadID(strings.TrimSpace(threadID)))
}

// requireEndpointThreadAuthority is the single product authorization boundary
// before a handler may mutate a canonical Floret thread. The product catalog is
// authoritative for endpoint ownership; a missing scoped row must fail closed
// before the process-wide thread runtime sees the thread ID.
func (s *Service) requireEndpointThreadAuthority(ctx context.Context, endpointID string, threadID string) error {
	if s == nil {
		return errors.New("nil service")
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	if endpointID == "" || threadID == "" {
		return errors.New("invalid thread identity")
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return errors.New("threads store not ready")
	}
	if err := s.requirePluginThreadWritable(ctx, threadID); err != nil {
		return err
	}
	return db.RequireThreadSettingsWritable(ctxOrBackground(ctx), endpointID, threadID)
}

func (s *Service) lockCanonicalThreadSettingsMutation(ctx context.Context, endpointID string, threadID string) (*threadstore.Store, *threadstore.ThreadSettings, func(), error) {
	db, settings, unlock, err := s.lockWritableThreadSettings(ctx, endpointID, threadID)
	if err != nil {
		return nil, nil, nil, err
	}
	if _, err := threadSummaryFromRuntime(ctxOrBackground(ctx), s.threadRuntime, identity.ThreadID(settings.ThreadID)); err != nil {
		unlock()
		return nil, nil, nil, err
	}
	return db, settings, unlock, nil
}

func (s *Service) lockWritableThreadSettings(ctx context.Context, endpointID string, threadID string) (*threadstore.Store, *threadstore.ThreadSettings, func(), error) {
	if s == nil {
		return nil, nil, nil, errors.New("nil service")
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	if endpointID == "" || threadID == "" {
		return nil, nil, nil, errors.New("invalid thread identity")
	}
	unlock, err := s.lockThreadSettings(ctxOrBackground(ctx), endpointID, threadID)
	if err != nil {
		return nil, nil, nil, err
	}
	fail := func(err error) (*threadstore.Store, *threadstore.ThreadSettings, func(), error) {
		unlock()
		return nil, nil, nil, err
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return fail(errors.New("threads store not ready"))
	}
	if err := s.requireEndpointThreadAuthority(ctxOrBackground(ctx), endpointID, threadID); err != nil {
		return fail(err)
	}
	settings, err := db.GetThreadSettings(ctxOrBackground(ctx), endpointID, threadID)
	if err != nil {
		return fail(err)
	}
	if settings == nil {
		return fail(sql.ErrNoRows)
	}
	return db, settings, unlock, nil
}

func threadViewRunState(current flruntime.ThreadView) (string, string, string) {
	lifecycle := projectFlowerThreadLifecycle(current.Activity, current.Attention, current.LastOutcome, current.Failure)
	return lifecycle.RunStatus, lifecycle.RunErrorCode, lifecycle.RunError
}

type flowerThreadLifecycleProjection struct {
	RunStatus    string
	RunErrorCode string
	RunError     string
}

func projectFlowerThreadLifecycle(activity flruntime.ThreadActivity, attention flruntime.AttentionSummary, lastOutcome *flruntime.TurnOutcome, failure *flruntime.ThreadTurnFailure) flowerThreadLifecycleProjection {
	projection := flowerThreadLifecycleProjection{RunStatus: string(RunStateIdle)}
	switch {
	case attention.InputCount > 0:
		projection.RunStatus = string(RunStateWaitingUser)
	case attention.ApprovalCount > 0:
		projection.RunStatus = string(RunStateWaitingApproval)
	case activity == flruntime.ThreadActivityActive:
		projection.RunStatus = string(RunStateRunning)
	case lastOutcome == nil:
	case *lastOutcome == flruntime.TurnOutcomeCompleted:
		projection.RunStatus = string(RunStateSuccess)
	case *lastOutcome == flruntime.TurnOutcomeCancelled:
		projection.RunStatus = string(RunStateCanceled)
	case *lastOutcome == flruntime.TurnOutcomeInterrupted:
		projection.RunStatus = string(RunStateFailed)
		projection.RunErrorCode, projection.RunError = projectFloretTurnFailure(failure, "floret_turn_interrupted")
	default:
		projection.RunStatus = string(RunStateFailed)
		projection.RunErrorCode, projection.RunError = projectFloretTurnFailure(failure, "floret_turn_failed")
	}
	return projection
}

func currentThreadPreview(current flruntime.ThreadView) (int64, string) {
	for index := len(current.Items) - 1; index >= 0; index-- {
		if text := strings.TrimSpace(current.Items[index].Text); text != "" {
			return 0, truncateRunes(text, 160)
		}
	}
	return 0, ""
}

func requestUserInputPromptFromCurrent(current flruntime.ThreadView) *RequestUserInputPrompt {
	for index := len(current.Interactions) - 1; index >= 0; index-- {
		interaction := current.Interactions[index]
		if interaction.Resolved || interaction.Kind != flruntime.ThreadInteractionInput || interaction.Input == nil {
			continue
		}
		questions := make([]RequestUserInputQuestion, 0, len(interaction.Input.Questions))
		containsSecret := false
		for _, source := range interaction.Input.Questions {
			choices := make([]RequestUserInputChoice, 0, len(source.Options))
			if len(source.Choices) > 0 {
				for _, choice := range source.Choices {
					// This existing DTO encodes the submitted value as ChoiceID.
					// Original display identity remains available on Current.
					choices = append(choices, RequestUserInputChoice{ChoiceID: choice.Value, Label: choice.Label, Description: choice.Description, Kind: "choice"})
				}
			} else {
				for _, option := range source.Options {
					option = strings.TrimSpace(option)
					if option != "" {
						choices = append(choices, RequestUserInputChoice{ChoiceID: option, Label: option, Kind: "choice"})
					}
				}
			}
			mode := strings.TrimSpace(source.Kind)
			if mode == "" {
				mode = "write"
			}
			questions = append(questions, RequestUserInputQuestion{
				ID: source.ID, Header: source.Header, Question: source.Prompt, IsSecret: source.Secret,
				ResponseMode: mode, WriteLabel: source.WriteLabel, WritePlaceholder: source.WritePlaceholder, ChoicesExhaustive: source.ChoicesExhaustive, Choices: choices,
			})
			containsSecret = containsSecret || source.Secret
		}
		toolName := "user_ask"
		for _, item := range current.Items {
			if item.TurnID == interaction.TurnID && item.RunID == interaction.RunID && item.Activity != nil && item.Activity.ToolID == interaction.ToolCallID {
				toolName = item.Activity.ToolName
				break
			}
		}
		assistance := computerAssistanceFromEvidence(current, interaction)
		return &RequestUserInputPrompt{
			ComputerAssistance: assistance, ReasonCode: interaction.Input.ReasonCode,
			RequiredFromUser: append([]string(nil), interaction.Input.RequiredFromUser...), EvidenceRefs: append([]string(nil), interaction.Input.EvidenceRefs...),
			PromptID: interaction.ID, MessageID: interaction.TurnID.String(), ToolID: interaction.ToolCallID,
			ToolName: toolName, Questions: questions, PublicSummary: interaction.Input.Summary, ContainsSecret: containsSecret,
		}
	}
	return nil
}

func (s *Service) threadReasoningDefaults(ctx context.Context, meta *session.Meta, modelID string) (config.AIReasoningCapability, config.AIReasoningSelection, bool, error) {
	modelID = strings.TrimSpace(modelID)
	if modelID == "" || s == nil {
		return config.AIReasoningCapability{}, config.AIReasoningSelection{}, false, nil
	}
	s.mu.Lock()
	cfg := s.cfg
	s.mu.Unlock()
	var catalogErr error
	cfg, catalogErr = s.sessionConfigForModel(ctx, meta, cfg, modelID)
	if catalogErr != nil {
		return config.AIReasoningCapability{}, config.AIReasoningSelection{}, false, catalogErr
	}
	cfg = s.modelCatalogs.resolve(cfg)
	if capability, selection, ok := modelReasoningDefaultsFromConfig(cfg, modelID); ok {
		return capability, selection, true, nil
	}
	if isDesktopModelSourceModelID(modelID) {
		model, ok, err := s.desktopModelSourceModel(ctx, modelID)
		if err != nil {
			return config.AIReasoningCapability{}, config.AIReasoningSelection{}, false, err
		}
		if ok {
			capability := desktopModelSourceModelCapability(model).ReasoningCapability
			if capability.IsZero() {
				return capability, config.AIReasoningSelection{}, true, nil
			}
			if strings.TrimSpace(capability.DefaultLevel) != "" {
				return capability, config.AIReasoningSelection{Level: config.AIReasoningLevel(capability.DefaultLevel)}, true, nil
			}
			return capability, config.AIReasoningSelection{}, true, nil
		}
	}
	return config.AIReasoningCapability{}, config.AIReasoningSelection{}, false, nil
}

// GetThreadSummary reads canonical activity without loading conversation bodies.
func (s *Service) GetThreadSummary(ctx context.Context, meta *session.Meta, threadID string) (*ThreadView, error) {
	settings, err := s.historySettingsForRead(ctx, meta, threadID)
	if err != nil || settings == nil {
		return nil, err
	}
	summary, err := threadSummaryFromRuntime(ctxOrBackground(ctx), s.threadRuntime, identity.ThreadID(settings.ThreadID))
	if err != nil {
		return nil, err
	}
	view, err := s.threadViewFromSummary(ctx, settings, summary)
	if err != nil {
		return nil, err
	}
	if settings.EndpointID != meta.EndpointID {
		limitSharedThreadMetadata(&view, s.writesSharedWorkspace(ctx, meta))
	}
	return &view, nil
}

func (s *Service) GetThread(ctx context.Context, meta *session.Meta, threadID string) (*ThreadView, error) {
	th, err := s.threadSettingsForRead(ctx, meta, threadID)
	if err != nil || th == nil {
		return nil, err
	}
	threadID = strings.TrimSpace(threadID)
	typed, err := s.typedFloretRuntime()
	if err != nil {
		return nil, err
	}
	summary, err := threadSummaryFromRuntime(ctxOrBackground(ctx), typed, identity.ThreadID(threadID))
	if err != nil {
		return nil, err
	}
	if summary.QueueCount == 0 && summary.Attention.InputCount == 0 && summary.PendingInput == nil && strings.TrimSpace(summary.LastItemPreview) != "" {
		view, err := s.threadViewFromSummary(ctx, th, summary)
		if err != nil {
			return nil, err
		}
		view.Subagents, err = s.listFlowerSubagentsForParent(ctx, summary.ID)
		if err != nil {
			return nil, err
		}
		view.QueuedTurns = []QueuedTurnView{}
		view.StopScope, err = s.flowerStopScope(ctx, meta, summary.ID)
		return &view, err
	}
	current, err := typed.View(ctxOrBackground(ctx), identity.ThreadID(threadID))
	if err != nil {
		return nil, fmt.Errorf("read canonical Floret thread %s: %w", threadID, err)
	}
	view, err := s.threadViewFromRecord(ctx, meta, th, current, &summary)
	if err != nil {
		return nil, err
	}
	view.QueuedTurns = make([]QueuedTurnView, 0, len(current.Queue))
	for _, queued := range current.Queue {
		view.QueuedTurns = append(view.QueuedTurns, queuedInputView(threadID, queued))
	}
	return &view, nil
}

func (s *Service) threadSettingsForRead(ctx context.Context, meta *session.Meta, threadID string) (*threadstore.ThreadSettings, error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return nil, errors.New("threads store not ready")
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return nil, errors.New("missing thread_id")
	}
	if err := s.requirePluginThreadScope(ctx, threadID); err != nil {
		return nil, err
	}

	if s.automation != nil {
		owner, _, e := s.automation.AnyThread(ctx, threadID)
		if e == nil {
			expected, _ := automationOwnerForContext(ctx, meta)
			if owner != expected {
				return nil, automation.ErrNotFound
			}
		} else if !errors.Is(e, automation.ErrNotFound) {
			return nil, e
		}
	}
	endpointID := strings.TrimSpace(meta.EndpointID)
	namespace := strings.TrimSpace(meta.NamespacePublicID)
	if side, scoped := sideSessionFromContext(ctx); scoped && side.child == threadID {
		if !side.matches(meta) {
			return nil, sql.ErrNoRows
		}
		p, err := s.sideThreadParent(ctx, meta, side.parent)
		if err != nil || p.EndpointID != side.storageEndpoint || p.NamespacePublicID != side.storageNamespace {
			return nil, sql.ErrNoRows
		}
		endpointID, namespace = p.EndpointID, p.NamespacePublicID
	}
	th, err := db.GetThreadSettings(ctx, endpointID, threadID)
	if err != nil {
		return nil, err
	}
	if th == nil {
		return nil, nil
	}
	if namespace == "" || th.NamespacePublicID != namespace {
		return nil, sql.ErrNoRows
	}
	if s.projectThreads != nil {
		projectScope, projectScoped := projectThreadScope(ctx)
		if projectScoped && projectScope.Owner != meta.PersonalOwner() {
			return nil, sql.ErrNoRows
		}
		lookup := func(id string) (projects.ThreadBinding, bool, error) {
			if projectScoped {
				return s.projectThreads.Thread(ctx, meta.PersonalOwner(), id)
			}
			assigned, err := s.projectThreads.ThreadAssignments(ctx, []string{id})
			binding, found := assigned[id]
			return binding, found, err
		}
		binding, found, err := lookup(threadID)
		if err != nil {
			return nil, err
		}
		projectOwned := found && projectScoped && projectScope.ProjectID == binding.ProjectID
		rootThreadID := threadID
		if !found {
			root, rootErr := db.OwnerRoot(ctx, threadID)
			if rootErr == nil && root != threadID {
				rootThreadID = root
				binding, found, err = lookup(root)
				if err != nil {
					return nil, err
				}
				projectOwned = found && projectScoped && projectScope.ProjectID == binding.ProjectID
			} else if rootErr != nil && !errors.Is(rootErr, sql.ErrNoRows) {
				return nil, rootErr
			}
		}
		if !found && projectScoped && s.automation != nil {
			owner, _, automationErr := s.automation.AnyThread(ctx, rootThreadID)
			if automationErr == nil {
				expected, ownerErr := automationOwnerForContext(ctx, meta)
				projectOwned = ownerErr == nil && owner == expected
			} else if !errors.Is(automationErr, automation.ErrNotFound) {
				return nil, automationErr
			}
		}
		if found && (!projectScoped || projectScope.ProjectID != binding.ProjectID) || projectScoped && (!projectOwned || projectScope.ProjectID == "") {
			return nil, sql.ErrNoRows
		}
	} else if projectScope, projectScoped := projectThreadScope(ctx); projectScoped {
		if s.automation == nil {
			return nil, sql.ErrNoRows
		}
		rootThreadID := threadID
		if root, rootErr := db.OwnerRoot(ctx, threadID); rootErr == nil {
			rootThreadID = root
		} else if !errors.Is(rootErr, sql.ErrNoRows) {
			return nil, rootErr
		}
		owner, _, automationErr := s.automation.AnyThread(ctx, rootThreadID)
		expected, ownerErr := automationOwnerForContext(ctx, meta)
		if automationErr != nil || ownerErr != nil || owner != expected || owner.ProjectID != projectScope.ProjectID {
			return nil, sql.ErrNoRows
		}
	}
	return th, nil
}

// GetFlowerThreadDetail provides a complete canonical view for internal
// inspection. Product transports use GetFlowerThreadHistory to keep reading
// bounded. Redeven owns product metadata; Floret owns the current view.
func (s *Service) GetFlowerThreadDetail(ctx context.Context, meta *session.Meta, threadID string) (*FlowerThreadDetail, error) {
	settings, err := s.threadSettingsForRead(ctx, meta, threadID)
	if err != nil || settings == nil {
		return nil, err
	}
	runtime, err := s.typedFloretRuntime()
	if err != nil {
		return nil, err
	}
	// Read activity before the body so a concurrent update cannot attach a
	// newer acknowledgement watermark to an older rendered view.
	id := identity.ThreadID(strings.TrimSpace(threadID))
	summary, err := threadSummaryFromRuntime(ctxOrBackground(ctx), runtime, id)
	if err != nil {
		return nil, err
	}
	current, err := runtime.View(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("read thread runtime view: %w", err)
	}
	current.Items, err = s.hydrateActivityTargets(ctx, meta, current.ThreadID.String(), current.Items)
	if err != nil {
		return nil, err
	}
	thread, err := s.threadViewFromRecord(ctx, meta, settings, current, &summary)
	if err != nil {
		return nil, err
	}
	thread.QueuedTurns = make([]QueuedTurnView, 0, len(current.Queue))
	for _, queued := range current.Queue {
		thread.QueuedTurns = append(thread.QueuedTurns, queuedInputView(strings.TrimSpace(threadID), queued))
	}
	contextProjection, err := flowerCurrentContextProjection(current)
	if err != nil {
		return nil, err
	}
	thread.ModelContext = contextProjection.ModelContext
	thread.ContextUsage = contextProjection.Usage
	thread.ContextCompactions = contextProjection.Compactions
	thread.TimelineDecorations = contextProjection.Decorations
	return &FlowerThreadDetail{Thread: thread, Current: current}, nil
}

func (s *Service) ListThreads(ctx context.Context, meta *session.Meta, limit int, cursor string) (*ListThreadsResponse, error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return nil, errors.New("threads store not ready")
	}

	return s.sidebarPage(ctx, meta, limit, cursor)
}

func (s *Service) ListProjectThreads(ctx context.Context, meta *session.Meta, projectID string, limit int, cursor string) (*ListThreadsResponse, error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	if s.projectThreads == nil {
		return nil, errors.New("project Redi ownership is unavailable")
	}
	scope, scoped := projectThreadScope(ctx)
	owner := meta.PersonalOwner()
	if !scoped || scope.ProjectID != projectID || scope.Owner != owner {
		return nil, ErrProjectThreadScope
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return nil, errors.New("threads store not ready")
	}
	page, err := s.projectThreads.ThreadPage(ctx, owner, projectID, limit, cursor)
	if err != nil {
		return nil, err
	}
	threadIDs := make([]string, 0, len(page.Threads))
	for _, binding := range page.Threads {
		if binding.ProjectID != projectID || binding.Namespace != owner.Namespace || binding.Environment != owner.Environment || binding.Actor != owner.User {
			return nil, ErrProjectThreadScope
		}
		threadIDs = append(threadIDs, binding.ThreadID)
	}
	settings, err := db.ProjectRootSettings(ctx, meta.EndpointID, meta.NamespacePublicID, threadIDs)
	if err != nil {
		return nil, err
	}
	return s.threadListFromSettings(ctx, settings, page.NextCursor, meta)
}

// A settings-only placeholder never invents canonical facts. The explicit
// discriminator permits a local unavailable row in both baseline and live lists.
func (s *Service) unavailableThreadSummary(ctx context.Context, settings *threadstore.ThreadSettings, cause error) (ThreadView, error) {
	view, err := s.threadSettingsView(ctx, settings)
	if err != nil {
		return ThreadView{}, err
	}
	view.RunStatus = "read_only"
	view.PersistentSideThreads = ""
	view.SideContextOnly = false
	code := "summary_read_failed"
	if errors.Is(cause, flruntime.ErrAuthorityCorrupt) {
		code = "authority_corrupt"
	}
	view.SummaryUnavailable = &ThreadSummaryUnavailable{Code: code}
	return view, nil
}

func (s *Service) threadListFromSettings(ctx context.Context, list []threadstore.ThreadSettings, next string, viewer *session.Meta) (*ListThreadsResponse, error) {
	typed, err := s.typedFloretRuntime()
	if err != nil {
		return nil, err
	}
	reader, ok := typed.(flruntime.ThreadSummaryReader)
	if !ok {
		return nil, errors.New("published Floret summary capability is unavailable")
	}
	ids := make([]identity.ThreadID, 0, len(list))
	settings := make(map[identity.ThreadID]*threadstore.ThreadSettings, len(list))
	projectRoles := map[string]projects.ThreadBinding{}
	for index := range list {
		id := identity.ThreadID(list[index].ThreadID)
		ids = append(ids, id)
		settings[id] = &list[index]
	}
	if _, scoped := ProjectScope(ctx); scoped {
		if s.projectThreads == nil {
			return nil, errors.New("project Redi ownership is unavailable")
		}
		threadIDs := make([]string, 0, len(list))
		for index := range list {
			threadIDs = append(threadIDs, list[index].ThreadID)
		}
		projectRoles, err = s.projectThreads.ThreadAssignments(ctx, threadIDs)
		if err != nil {
			return nil, err
		}
	}
	rows, err := flruntime.ReadThreadSummaryPage(ctx, reader, ids, func(ctx context.Context, candidates []identity.ThreadID) ([]identity.ThreadID, error) {
		batch := make([]threadstore.ThreadSettings, 0, len(candidates))
		for _, id := range candidates {
			batch = append(batch, *settings[id])
		}
		visible, err := s.visibleThreadSettings(ctx, batch)
		if err != nil {
			return nil, err
		}
		grants := make([]identity.ThreadID, 0, len(visible))
		for _, item := range visible {
			grants = append(grants, identity.ThreadID(item.ThreadID))
		}
		return grants, nil
	})
	if err != nil {
		return nil, err
	}
	out := &ListThreadsResponse{Threads: make([]ThreadView, 0, len(list)), NextCursor: strings.TrimSpace(next)}
	sharedWritable := viewer != nil && s.writesSharedWorkspace(ctx, viewer)
	if _, plugin := pluginScope(ctx); !plugin {
		ctx = context.WithValue(ctxOrBackground(ctx), ordinaryCatalogPageKey{}, true)
	}
	for _, row := range rows {
		t := settings[row.ThreadID]
		threadID := t.ThreadID
		summary, err := row.Summary, row.Err
		if err != nil {
			if errors.Is(err, flruntime.ErrThreadNotFound) || errors.Is(err, flruntime.ErrThreadDeleted) {
				continue
			}
			if !errors.Is(err, flruntime.ErrHostClosed) {
				view, settingsErr := s.unavailableThreadSummary(ctx, t, err)
				if settingsErr != nil {
					return nil, settingsErr
				}
				if viewer != nil && t.EndpointID != viewer.EndpointID {
					limitSharedThreadMetadata(&view, sharedWritable)
				}
				out.Threads = append(out.Threads, view)
				continue
			}
			return nil, fmt.Errorf("read canonical Floret thread %s summary: %w", threadID, err)
		}
		view, err := s.threadViewFromSummary(ctx, t, summary)
		if err != nil {
			return nil, fmt.Errorf("build thread %s summary: %w", threadID, err)
		}
		if binding, ok := projectRoles[threadID]; ok {
			view.ProjectWorkItemID = binding.WorkItemID
			view.ProjectRoleID = binding.RoleID
			view.ProjectRoleName = binding.RoleName
			view.ProjectRoleVersion = binding.RoleVersion
			if CanAccessProjectQuestions(viewer) {
				view.projectTurnID = summary.TurnID.String()
				view.projectInputTitle = projectInputTitle(summary.PendingInput)
			}
		}
		if viewer != nil && t.EndpointID != viewer.EndpointID {
			limitSharedThreadMetadata(&view, sharedWritable)
		}
		out.Threads = append(out.Threads, view)
	}
	return out, nil
}

func flowerRunProgress(runID identity.RunID, turnID identity.TurnID, progress *flruntime.ThreadRunProgress) *FlowerRunProgress {
	if progress == nil || strings.TrimSpace(runID.String()) == "" || strings.TrimSpace(turnID.String()) == "" {
		return nil
	}
	return &FlowerRunProgress{RunID: runID.String(), TurnID: turnID.String(), ThreadRunProgress: *progress, SampledAtMS: time.Now().UnixMilli()}
}

func (s *Service) CreateThread(ctx context.Context, meta *session.Meta, title string, modelID string, permissionType string, workingDir string) (*ThreadView, error) {
	clientRequestID, err := newProductRequestID("create_")
	if err != nil {
		return nil, err
	}
	return s.CreateThreadWithOptions(ctx, meta, CreateThreadRequest{
		ClientRequestID: clientRequestID,
		Title:           title,
		ModelID:         modelID,
		PermissionType:  strings.TrimSpace(permissionType),
		WorkingDir:      new(workingDir),
	})
}

func (s *Service) buildThreadCreateSettings(ctx context.Context, meta *session.Meta, req CreateThreadRequest) (threadstore.ThreadSettings, error) {
	if err := s.validateTessivenCreate(ctx, req); err != nil {
		return threadstore.ThreadSettings{}, err
	}
	s.mu.Lock()
	cfg := s.cfg
	s.mu.Unlock()
	preferences, err := s.conversationPreferencesForCreate(ctx, meta)
	if err != nil {
		return threadstore.ThreadSettings{}, err
	}
	modelID := strings.TrimSpace(req.ModelID)
	if modelID == "" {
		modelID = preferences.ModelID
	}
	defaultPermission := FlowerPermissionApprovalRequired
	if cfg != nil {
		configured, err := permissionTypeOrDefault(cfg.EffectivePermissionType(), defaultPermission)
		if err != nil {
			return threadstore.ThreadSettings{}, fmt.Errorf("invalid configured permission type: %w", err)
		}
		defaultPermission = configured
	}
	permissionType, err := permissionTypeOrDefault(req.PermissionType, defaultPermission)
	if err != nil {
		return threadstore.ThreadSettings{}, err
	}
	if modelID == "" {
		if selected := s.sessionSelectedModel(meta, cfg); strings.HasPrefix(selected, "platform/") {
			modelID = selected
		}
	}
	if modelID == "" {
		if candidate, ok := s.resolvedDesktopModelSourceOverrideModel(ctx); ok {
			modelID = candidate
		}
	}
	if modelID == "" {
		if candidate, ok := s.resolvedDesktopModelSourceDefaultModel(ctx); ok {
			modelID = candidate
		}
	}
	cfg, catalogErr := s.sessionConfigForModel(ctx, meta, cfg, modelID)
	if catalogErr != nil {
		return threadstore.ThreadSettings{}, catalogErr
	}
	if modelID == "" && cfg != nil && cfg.HasModelProfile() {
		if candidate := strings.TrimSpace(cfg.CurrentModelID); candidate != "" {
			modelID = candidate
		}
	}
	cfg = s.modelCatalogs.resolve(cfg)

	if modelID != "" {
		if _, _, ok := strings.Cut(modelID, "/"); !ok && !isDesktopModelSourceModelID(modelID) {
			return threadstore.ThreadSettings{}, errors.New("invalid model")
		}
		if cfg != nil && cfg.HasModelProfile() && cfg.IsAllowedModelID(modelID) {
		} else if ok, allowErr := s.desktopModelSourceModelAllowed(ctx, modelID); allowErr != nil {
			return threadstore.ThreadSettings{}, allowErr
		} else if !ok {
			return threadstore.ThreadSettings{}, fmt.Errorf("model not allowed: %s", modelID)
		}
	}
	reasoningCapability, modelDefaultReasoning, _, err := s.threadReasoningDefaults(ctx, meta, modelID)
	if err != nil {
		return threadstore.ThreadSettings{}, err
	}
	requestedReasoning := req.ReasoningSelection
	if requestedReasoning.IsZero() {
		requestedReasoning = preferences.ReasoningByModel[modelID]
	}
	reasoningSelection, err := config.CanonicalAIReasoningSelection(reasoningCapability, requestedReasoning)
	if err != nil {
		return threadstore.ThreadSettings{}, reasoningSelectionError(modelID, err)
	}
	if reasoningSelection.IsZero() {
		reasoningSelection = modelDefaultReasoning
	}
	if err := config.ValidateAIReasoningSelection(reasoningCapability, reasoningSelection); err != nil {
		return threadstore.ThreadSettings{}, reasoningSelectionError(modelID, err)
	}
	reasoningSelectionJSON, err := marshalReasoningSelection(reasoningSelection)
	if err != nil {
		return threadstore.ThreadSettings{}, err
	}
	workingDir := ""
	if req.WorkingDir != nil {
		workingDir = strings.TrimSpace(*req.WorkingDir)
	}
	if req.TessivenCanvasID != "" {
		workingDir = ""
	}
	if req.WorkingDir == nil && req.TessivenCanvasID == "" && req.automationWork == nil && req.appDraftID == "" {
		workingDir = preferences.WorkingDir
	}
	if req.managedSource != nil {
		_, workingDir, err = withDraftSource(s.scope, *req.managedSource)
	} else if workingDir != "" {
		workingDir, err = validateThreadWorkingDir(workingDir, s.scope)
	}
	if err != nil {
		return threadstore.ThreadSettings{}, err
	}
	now := time.Now().UnixMilli()
	endpoint, namespace := strings.TrimSpace(meta.EndpointID), strings.TrimSpace(meta.NamespacePublicID)
	_, projectScoped := projectThreadScope(ctx)
	if !projectScoped && req.pluginConversationID == "" && req.automationWork == nil && req.TessivenCanvasID == "" && req.managedSource == nil && req.appDraftID == "" && s.writesSharedWorkspace(ctx, meta) {
		endpoint, namespace = session.LocalEnvironmentEndpoint, session.LocalEnvironmentNamespace
	}
	return threadstore.ThreadSettings{
		EndpointID: endpoint, NamespacePublicID: namespace,
		ModelID: modelID, ReasoningSelectionJSON: reasoningSelectionJSON, PermissionType: permissionTypeString(permissionType), WorkingDir: workingDir,
		WorkingDirBound:         workingDir != "" && req.automationWork == nil && req.appDraftID == "" && req.managedSource == nil && req.pluginConversationID == "",
		SettingsCreatedAtUnixMs: now, SettingsUpdatedAtUnixMs: now,
	}, nil
}

func (s *Service) CreateThreadWithOptions(ctx context.Context, meta *session.Meta, req CreateThreadRequest) (*ThreadView, error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	if _, scoped := pluginScope(ctx); scoped && req.pluginConversationID == "" {
		return nil, pluginflower.ErrUnavailable
	}
	projectID, projectScoped := ProjectScope(ctx)
	projectCreation, hasProjectCreation := projectThreadCreation(ctx)
	if projectScoped && hasProjectCreation {
		if projectCreation.ProjectID != projectID || projectCreation.RequestID != strings.TrimSpace(req.ClientRequestID) || !validClientRequestID(projectCreation.RequestID) || s.projectThreads == nil {
			return nil, ErrProjectThreadScope
		}
		scope, _ := projectThreadScope(ctx)
		if scope.Owner != meta.PersonalOwner() {
			return nil, ErrProjectThreadScope
		}
		if err := s.projectThreads.PrepareThread(ctx, scope.Owner, projectID, projectCreation.RoleID, projectCreation.RoleVersion, projectCreation.RequestID, projectCreation.Digest); err != nil {
			return nil, err
		}
	} else if projectScoped {
		if req.automationWork == nil || s.automation == nil {
			return nil, ErrProjectThreadScope
		}
		owner, err := automationOwnerForContext(ctx, meta)
		if err != nil {
			return nil, ErrProjectThreadScope
		}
		if _, err := s.automation.Get(ctx, owner, req.automationWork.WorkflowID); err != nil {
			return nil, ErrProjectThreadScope
		}
	}
	if hasProjectCreation && (!projectScoped || projectCreation.ProjectID != projectID || s.projectThreads == nil) {
		return nil, ErrProjectThreadScope
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return nil, errors.New("threads store not ready")
	}

	clientRequestID := strings.TrimSpace(req.ClientRequestID)
	if !validClientRequestID(clientRequestID) {
		return nil, errors.New("invalid client_request_id")
	}
	t, err := s.buildThreadCreateSettings(ctxOrBackground(ctx), meta, req)
	if err != nil {
		return nil, err
	}
	runtime, err := s.typedFloretRuntime()
	if err != nil {
		return nil, err
	}
	unlockCanvas, err := s.lockTessivenCanvas(ctx, req.TessivenCanvasID)
	if err != nil {
		return nil, err
	}
	defer unlockCanvas()
	if err := s.validateTessivenCreate(ctx, req); err != nil {
		return nil, err
	}
	current, err := runtime.Create(ctxOrBackground(ctx), flruntime.CreateThreadInput{RequestKey: flruntime.RequestKey(clientRequestID)})
	if err != nil {
		return nil, fmt.Errorf("create thread: %w", err)
	}
	t.ThreadID = current.ThreadID.String()
	// Canonical create identities are process-wide. The empty endpoint key
	// serializes their initial ownership admission across product endpoints.
	unlockCreate, err := s.lockThreadSettings(ctxOrBackground(ctx), "", t.ThreadID)
	if err != nil {
		return nil, err
	}
	defer unlockCreate()
	existingWorkspace, err := db.GetThreadSettingsByCanonicalThreadID(ctxOrBackground(ctx), t.ThreadID)
	if err != nil {
		return nil, err
	}
	if hasProjectCreation && existingWorkspace != nil {
		binding, found, err := s.projectThreads.Thread(ctx, meta.PersonalOwner(), t.ThreadID)
		if err != nil {
			return nil, err
		}
		if !found || binding.ProjectID != projectID || binding.RoleID != projectCreation.RoleID || binding.RoleVersion != projectCreation.RoleVersion {
			return nil, threadstore.ErrCanonicalThreadSettingsConflict
		}
	} else if !hasProjectCreation && s.projectThreads != nil {
		assigned, err := s.projectThreads.ThreadAssignments(ctxOrBackground(ctx), []string{t.ThreadID})
		if err != nil {
			return nil, err
		}
		if _, found := assigned[t.ThreadID]; found {
			return nil, threadstore.ErrCanonicalThreadSettingsConflict
		}
	}
	if err := s.admitPluginConversation(ctx, meta, req, t.ThreadID); err != nil {
		return nil, err
	}
	if s.pluginCreation != nil {
		draft, owner, lookupErr := s.pluginCreation.Store.ForAnyThread(ctxOrBackground(ctx), t.ThreadID)
		if lookupErr != nil && !errors.Is(lookupErr, plugincreation.ErrNotFound) {
			return nil, lookupErr
		}
		if lookupErr == nil {
			expected, ownerErr := plugincreation.OwnerFromSession(meta)
			if ownerErr != nil || owner != expected || draft.ID != req.appDraftID || draft.LaunchRequestID != clientRequestID {
				return nil, threadstore.ErrCanonicalThreadSettingsConflict
			}
		} else if req.appDraftID != "" && existingWorkspace != nil {
			return nil, threadstore.ErrCanonicalThreadSettingsConflict
		}
	}
	if s.automation != nil {
		owner, binding, lookupErr := s.automation.AnyThread(ctx, t.ThreadID)
		expected, ownerErr := automationOwnerForContext(ctx, meta)
		if lookupErr == nil && (ownerErr != nil || owner != expected || req.automationWork == nil || binding != *req.automationWork) {
			return nil, threadstore.ErrCanonicalThreadSettingsConflict
		}
		if lookupErr != nil && !errors.Is(lookupErr, automation.ErrNotFound) {
			return nil, lookupErr
		}
		if req.automationWork != nil {
			if existingWorkspace != nil && lookupErr != nil {
				return nil, threadstore.ErrCanonicalThreadSettingsConflict
			}
			b := req.automationWork
			if err := s.automation.BindThread(ctx, expected, b.WorkflowID, b.RunID, b.AttemptID, t.ThreadID); err != nil {
				return nil, err
			}
		}
	}
	// Persist project ownership before publishing a root settings row. A list
	// or runtime summary racing first creation can never see a temporary chat.
	if req.appDraftID != "" {
		if s.pluginCreation == nil || req.managedSource == nil {
			return nil, plugincreation.ErrNotFound
		}
		owner, err := plugincreation.OwnerFromSession(meta)
		if err != nil {
			return nil, err
		}
		if _, err := s.pluginCreation.Store.BindThread(ctx, owner, req.appDraftID, clientRequestID, t.ThreadID); err != nil {
			return nil, err
		}
	}
	if hasProjectCreation {
		if err := s.projectThreads.BindThread(ctx, meta.PersonalOwner(), projectCreation.ProjectID, projectCreation.RoleID, projectCreation.RoleVersion, projectCreation.RequestID, t.ThreadID); err != nil {
			return nil, err
		}
	}
	if err := s.admitTessivenThread(ctxOrBackground(ctx), t.ThreadID, req.TessivenCanvasID); err != nil {
		return nil, err
	}
	if existingWorkspace == nil {
		if err := s.prepareThreadWorkspace(&t); err != nil {
			return nil, err
		}
	} else {
		t.WorkspaceReady = existingWorkspace.WorkspaceReady
		t.WorkingDirBound = existingWorkspace.WorkingDirBound
	}
	if err := db.AdoptCanonicalRootSettings(ctxOrBackground(ctx), t); err != nil {
		return nil, err
	}
	title := strings.TrimSpace(req.Title)
	if title != "" {
		current, err = runtime.SetTitle(ctxOrBackground(ctx), flruntime.SetTitleInput{
			ThreadID: current.ThreadID, Title: title, RequestKey: flruntime.RequestKey(clientRequestID + ":title"),
		})
		if err != nil {
			return nil, err
		}
	}
	summary, err := threadSummaryFromRuntime(ctxOrBackground(ctx), runtime, current.ThreadID)
	if err != nil {
		return nil, err
	}
	view, err := s.threadViewFromRuntimeCurrent(ctx, &t, current, &summary)
	if err != nil {
		return nil, err
	}
	return &view, nil
}

func threadSummaryFromRuntime(ctx context.Context, runtime flruntime.ThreadService, threadID identity.ThreadID) (flruntime.ThreadSummary, error) {
	reader, ok := runtime.(flruntime.ThreadSummaryReader)
	if !ok {
		return flruntime.ThreadSummary{}, errors.New("published Floret thread summary reader is unavailable")
	}
	return reader.Summary(ctxOrBackground(ctx), threadID)
}

// threadViewFromRuntimeCurrent shares settings, lifecycle, and activity projection
// between detail responses and live summaries. Settings never supply activity time.
func (s *Service) threadViewFromRuntimeCurrent(ctx context.Context, settings *threadstore.ThreadSettings, current flruntime.ThreadView, summary *flruntime.ThreadSummary) (ThreadView, error) {
	if settings == nil {
		return ThreadView{}, errors.New("thread settings are missing")
	}
	threadID := strings.TrimSpace(settings.ThreadID)
	currentID := strings.TrimSpace(current.ThreadID.String())
	if threadID == "" || currentID == "" || threadID != currentID {
		return ThreadView{}, errors.New("thread identity differs between settings and canonical current")
	}
	if summary != nil && summary.ID != "" && strings.TrimSpace(summary.ID.String()) != currentID {
		return ThreadView{}, errors.New("thread identity differs between summary and canonical current")
	}
	view, err := s.threadSettingsView(ctx, settings)
	if err != nil {
		return ThreadView{}, err
	}
	applyThreadSummaryPresentation(&view, summary)
	applyFlowerThreadRuntimeProjection(&view, flowerThreadRuntimeProjectionFromCurrent(current))
	if view.LastMessagePreview == "" {
		_, view.LastMessagePreview = currentThreadPreview(current)
	}
	finalizeFlowerThreadView(&view)
	return view, nil
}

func (s *Service) ValidateWorkingDir(workingDir string) (string, error) {
	if s == nil {
		return "", errors.New("nil service")
	}
	workingDir = strings.TrimSpace(workingDir)
	if workingDir == "" {
		return "", nil
	}
	return validateThreadWorkingDir(workingDir, s.scope)
}

func validateThreadWorkingDir(workingDir string, scope *filesystemscope.Registry) (string, error) {
	if strings.TrimSpace(workingDir) == "" {
		return "", errors.New("missing working_dir")
	}
	resolved, err := scope.Resolve(workingDir, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true})
	if err != nil {
		msg := strings.TrimSpace(err.Error())
		switch {
		case msg == "path must be absolute":
			return "", errors.New("working_dir must be absolute")
		case errors.Is(err, filesystemscope.ErrPathOutsideScope):
			return "", errors.New("working_dir is outside the configured filesystem roots")
		case errors.Is(err, os.ErrNotExist):
			return "", errors.New("working_dir does not exist")
		case errors.Is(err, filesystemscope.ErrPathNotDirectory):
			return "", errors.New("working_dir must be a directory")
		default:
			return "", errors.New("working_dir is not accessible")
		}
	}
	return resolved.RealAbs, nil
}

func (s *Service) RenameThread(ctx context.Context, meta *session.Meta, threadID string, title string) error {
	if s == nil {
		return errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return err
	}
	threadID = strings.TrimSpace(threadID)
	endpointID, err := s.writableThreadStorage(ctx, meta, threadID)
	if err != nil {
		return err
	}
	if threadID == "" {
		return errors.New("missing thread_id")
	}
	if endpointID == "" {
		return errors.New("invalid request")
	}
	db, _, unlockLifecycle, err := s.lockCanonicalThreadSettingsMutation(ctx, endpointID, threadID)
	if err != nil {
		return err
	}
	defer unlockLifecycle()
	runtime, err := s.typedFloretRuntime()
	if err != nil {
		return err
	}
	requestID, err := newProductRequestID("title_")
	if err != nil {
		return err
	}
	if _, err := runtime.SetTitle(ctxOrBackground(ctx), flruntime.SetTitleInput{
		ThreadID: identity.ThreadID(threadID), Title: title, RequestKey: flruntime.RequestKey(requestID),
	}); err != nil {
		return err
	}
	_ = db
	s.requestCanonicalThreadSummary(endpointID, threadID)
	return nil
}

func (s *Service) SetThreadPinned(ctx context.Context, meta *session.Meta, threadID string, pinned bool) (*threadstore.ThreadPinUpdate, error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return nil, errors.New("missing thread_id")
	}
	endpointID, err := s.writableThreadStorage(ctx, meta, threadID)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return nil, errors.New("threads store not ready")
	}
	if err := s.requireEndpointThreadAuthority(ctx, endpointID, threadID); err != nil {
		return nil, err
	}
	pinnedState, err := db.SetThreadPinnedInScope(ctx, endpointID, threadID, pinned, s.workspacePinFilter(ctx, meta, endpointID))
	if err != nil {
		return nil, err
	}
	// Summary delivery is owned by the lifecycle-bound publisher so metadata
	// changes remain responsive without starting an untracked goroutine.
	for _, pin := range pinnedState.Pins {
		s.requestCanonicalThreadSummary(endpointID, pin.ThreadID)
	}
	// Pinning is product metadata, independent of the active run lifecycle.
	// Return a receipt instead of waiting for a canonical transcript read.
	return pinnedState, nil
}

// MovePinnedThread changes only Redeven navigation metadata, including during an active Turn.
func (s *Service) MovePinnedThread(ctx context.Context, meta *session.Meta, threadID, anchorID, placement string) ([]threadstore.ThreadPinMetadata, error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	threadID, anchorID = strings.TrimSpace(threadID), strings.TrimSpace(anchorID)
	if threadID == "" || anchorID == "" || threadID == anchorID || (placement != "before" && placement != "after") {
		return nil, errors.New("invalid pinned conversation position")
	}
	endpointID, err := s.writableThreadStorage(ctx, meta, threadID)
	if err != nil {
		return nil, err
	}
	for _, id := range []string{threadID, anchorID} {
		other, err := s.writableThreadStorage(ctx, meta, id)
		if err != nil || other != endpointID {
			return nil, threadstore.ErrPinPositionConflict
		}
		if err := s.requireEndpointThreadAuthority(ctx, endpointID, id); err != nil {
			return nil, err
		}
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return nil, errors.New("threads store not ready")
	}
	changes, err := db.MovePinnedThreadInScope(ctx, endpointID, threadID, anchorID, placement, s.workspacePinFilter(ctx, meta, endpointID))
	if err != nil {
		return nil, err
	}
	for _, change := range changes {
		s.requestCanonicalThreadSummary(endpointID, change.ThreadID)
	}
	return changes, nil
}

func (s *Service) ForkThread(ctx context.Context, meta *session.Meta, sourceThreadID string, title string) (*ThreadView, error) {
	clientRequestID, err := newProductRequestID("fork_")
	if err != nil {
		return nil, err
	}
	return s.ForkThreadWithOptions(ctx, meta, sourceThreadID, ForkThreadRequest{ClientRequestID: clientRequestID, Title: title})
}

func (s *Service) ForkThreadWithOptions(ctx context.Context, meta *session.Meta, sourceThreadID string, req ForkThreadRequest) (_ *ThreadView, resultErr error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	if _, scoped := pluginScope(ctx); scoped && req.pluginConversationID == "" {
		return nil, pluginflower.ErrUnavailable
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return nil, errors.New("threads store not ready")
	}
	sourceThreadID = strings.TrimSpace(sourceThreadID)
	if s.automation != nil {
		if _, _, err := s.automation.AnyThread(ctx, sourceThreadID); err == nil {
			return nil, automation.ErrConflict
		} else if !errors.Is(err, automation.ErrNotFound) {
			return nil, err
		}
	}
	if sourceThreadID == "" {
		return nil, errors.New("missing thread_id")
	}
	endpointID, err := s.writableThreadStorage(ctx, meta, sourceThreadID)
	if err != nil {
		return nil, err
	}
	if endpointID == "" {
		return nil, errors.New("invalid request")
	}
	clientRequestID := strings.TrimSpace(req.ClientRequestID)
	if !validClientRequestID(clientRequestID) {
		return nil, errors.New("invalid client_request_id")
	}
	if err := s.requireEndpointThreadAuthority(ctx, endpointID, sourceThreadID); err != nil {
		return nil, err
	}
	if s.pluginCreation != nil {
		if _, _, err := s.pluginCreation.Store.ForAnyThread(ctx, sourceThreadID); err == nil {
			return nil, ErrPluginDraftFork
		} else if !errors.Is(err, plugincreation.ErrNotFound) {
			return nil, err
		}
	}
	title := strings.TrimSpace(req.Title)
	source, err := db.GetThreadSettings(ctxOrBackground(ctx), endpointID, sourceThreadID)
	if err != nil {
		return nil, err
	}
	if source == nil {
		return nil, sql.ErrNoRows
	}
	if endpointID != meta.EndpointID {
		view, err := s.readCanonicalThreadState(ctx, sourceThreadID)
		if err != nil {
			return nil, err
		}
		if canonicalThreadBusy(view) || len(view.RestoredInputs) != 0 {
			return nil, ErrThreadBusy
		}
	}
	if source.SideOfThreadID != "" {
		return nil, sql.ErrNoRows
	}
	if req.sideThread {
		if _, err := s.sideThreadParentForWrite(ctx, meta, sourceThreadID); err != nil {
			return nil, err
		}
	}
	canvasID, err := s.tessivenThreadCanvas(ctxOrBackground(ctx), sourceThreadID)
	if err != nil {
		return nil, err
	}
	unlockCanvas, err := s.lockTessivenCanvas(ctx, canvasID)
	if err != nil {
		return nil, err
	}
	defer unlockCanvas()
	if err := s.requireTessivenActivationIdle(ctx, canvasID, ""); err != nil {
		return nil, err
	}
	runtime, err := s.typedFloretRuntime()
	if err != nil {
		return nil, err
	}
	// Serialize fork preparation with source filesystem effects and cleanup.
	if req.sideThread {
		// Parent edits take this lock as well. A selection version is a guard
		// on a new fork, never the item at which to cut reference history.
		var unlock func()
		_, source, unlock, err = s.lockCanonicalThreadSettingsMutation(ctx, endpointID, sourceThreadID)
		if err != nil {
			return nil, err
		}
		defer unlock()
	} else {
		releaseFiles, err := s.taskFiles.freeze(ctxOrBackground(ctx), sourceThreadID)
		if err != nil {
			return nil, err
		}
		defer releaseFiles()
	}
	project, err := s.prepareProjectFork(ctx, meta, db, source, req)
	if err != nil {
		return nil, err
	}
	input := flruntime.ForkThreadInput{
		ReferenceHistory: req.sideThread,
		SourceThreadID:   identity.ThreadID(sourceThreadID), SourceItemID: strings.TrimSpace(req.SourceItemID), RequestKey: flruntime.RequestKey(clientRequestID),
	}
	reader, ok := runtime.(flruntime.ThreadForkReader)
	if !ok {
		return nil, flruntime.ErrUnsupportedStoreCapability
	}
	_, found, err := reader.LookupFork(ctxOrBackground(ctx), input)
	if err != nil {
		return nil, err
	}
	if req.sideThread && !found && !s.sideCreationEnabled() {
		return nil, ErrSideCreationDisabled
	}
	releaseStage, err := s.taskFiles.freeze(ctxOrBackground(ctx), forkTaskStagingName(sourceThreadID, clientRequestID))
	if err != nil {
		return nil, err
	}
	defer releaseStage()
	var stagedRoot *os.Root
	var staging string
	origin := taskForkSource{ThreadID: sourceThreadID, SourceItemID: input.SourceItemID}
	if req.sideThread {
		origin.SideRequestKey = clientRequestID
		origin.SideUserHash = sideUserHash(sideCreator(meta))
		origin.ContextOnly = req.sideContextOnly
	}
	if !found {
		if err := s.checkSidePassages(ctx, meta, sourceThreadID, req.sidePassages); err != nil {
			return nil, err
		}
		if req.validateSideDraft != nil {
			if err := req.validateSideDraft(); err != nil {
				return nil, err
			}
		}
		// The family and edit locks serialize side admission. Only a new copy
		// needs the parent's files. Replays use their original staged workspace.
		if req.sideThread && !origin.ContextOnly {
			release, idle := s.taskFiles.tryFreeze(sourceThreadID)
			if !idle {
				return nil, ErrSideParentWorkspaceBusy
			}
			defer release()
			if s.taskFilesProcessesBusy(endpointID, sourceThreadID) {
				return nil, ErrSideParentWorkspaceBusy
			}
		} else if !req.sideThread && s.taskFilesProcessesBusy(endpointID, sourceThreadID) {
			return nil, ErrThreadBusy
		}
		var discard func()
		stagedRoot, staging, discard, err = stageForkSnapshot(ctxOrBackground(ctx), s.stateDir, clientRequestID, origin, source.WorkspaceReady)
		if err != nil {
			// The exact key was absent under the admission lock and Fork has not run.
			// A later recovery/receipt failure must never release the frozen draft.
			if req.sideThread {
				return nil, fmt.Errorf("%w: %w", ErrSideWorkingFilesNotPrepared, err)
			}
			return nil, err
		}
		if req.sideThread {
			// An unknown Fork outcome may own this exact copy. The sweeper
			// checks the canonical request before discarding it.
			defer stagedRoot.Close()
		} else {
			defer discard()
		}
	}
	current, err := runtime.Fork(ctxOrBackground(ctx), input)
	if err != nil {
		return nil, err
	}
	// A published side replay only reads membership under the family lock.
	// Its child may already be running a tool. An unpublished child has no
	// file users yet, but still needs exclusion against cleanup and rename.
	requireIdle := !req.sideThread || !found
	releaseTarget, err := s.taskFiles.reserve(ctxOrBackground(ctx), current.ThreadID.String(), requireIdle)
	if err != nil {
		return nil, err
	}
	defer releaseTarget()
	existing, err := db.GetThreadSettingsByCanonicalThreadID(ctxOrBackground(ctx), current.ThreadID.String())
	if err != nil {
		return nil, err
	}
	if existing != nil && (existing.EndpointID != endpointID || existing.NamespacePublicID != source.NamespacePublicID || (req.sideThread && existing.SideOfThreadID != sourceThreadID) || (!req.sideThread && existing.SideOfThreadID != "")) {
		return nil, threadstore.ErrCanonicalThreadSettingsConflict
	}
	if existing == nil {
		defer func() {
			if resultErr != nil {
				// Publication can fail after rename or after cancellation. Recheck
				// durable ownership before removing only unadmitted working files.
				cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				defer cancel()
				resultErr = errors.Join(resultErr, s.removeUnpublishedForkFiles(cleanupCtx, current.ThreadID.String()))
			}
		}()
		// Canonical identity is idempotent; settings publish only after file preparation.
		// A failed preparation stays unadmitted and the same request can finish it.
		if req.sideThread {
			err = publishSideForkSnapshot(ctxOrBackground(ctx), s.stateDir, current.ThreadID.String(), origin)
		} else if stagedRoot != nil {
			err = publishForkTaskFiles(ctxOrBackground(ctx), stagedRoot, staging, sourceThreadID, current.ThreadID.String(), input.SourceItemID)
		} else if s.taskFilesProcessesBusy(endpointID, sourceThreadID) {
			return nil, ErrThreadBusy
		} else {
			err = inheritForkTaskFiles(ctxOrBackground(ctx), s.stateDir, sourceThreadID, current.ThreadID.String(), clientRequestID, input.SourceItemID, source.WorkspaceReady)
		}
		if err != nil {
			return nil, err
		}
	}

	now := time.Now().UnixMilli()
	forked := *source
	forked.ThreadID = current.ThreadID.String()
	if req.sideThread {
		if req.sideContextOnly {
			forked.WorkingDir, forked.WorkingDirBound = "", false
		}
		forked.SideOfThreadID = sourceThreadID
		forked.SideUserPublicID = sideCreator(meta)
		forked.InteractionAtUnixMs = 0
		if existing != nil {
			return &ThreadView{ThreadID: forked.ThreadID}, nil
		}
	}
	if existing == nil {
		if err := s.prepareThreadWorkspace(&forked); err != nil {
			return nil, err
		}
	} else {
		forked.WorkspaceReady = existing.WorkspaceReady
	}
	forked.PinnedAtUnixMs = 0
	forked.PinRank = 0
	forked.SettingsCreatedAtUnixMs = now
	forked.SettingsUpdatedAtUnixMs = now
	if req.sideThread {
		uploads, err := s.sideForkUploads(ctx, meta, source, forked.ThreadID)
		if err != nil {
			return nil, err
		}
		if err := db.AdoptCanonicalFork(ctx, forked, sourceThreadID, uploads); err != nil {
			return nil, err
		}
		return &ThreadView{ThreadID: forked.ThreadID}, nil
	}
	uploads, err := forkUploadDescriptors(canonicalViewAttachments(current))
	if err != nil {
		return nil, err
	}
	if err := s.admitTessivenThread(ctxOrBackground(ctx), forked.ThreadID, canvasID); err != nil {
		return nil, err
	}
	if err := s.admitPluginFork(ctxOrBackground(ctx), meta, req, forked.ThreadID); err != nil {
		return nil, err
	}
	if project != nil {
		if err := s.projectThreads.BindThread(projects.WithConversationFork(ctx, sourceThreadID), meta.PersonalOwner(), project.ProjectID, project.RoleID, project.RoleVersion, clientRequestID, forked.ThreadID); err != nil {
			return nil, err
		}
	}
	if err := db.AdoptCanonicalFork(ctxOrBackground(ctx), forked, sourceThreadID, uploads); err != nil {
		return nil, err
	}
	if title != "" {
		current, err = runtime.SetTitle(ctxOrBackground(ctx), flruntime.SetTitleInput{
			ThreadID: current.ThreadID, Title: title, RequestKey: flruntime.RequestKey(clientRequestID + ":title"),
		})
		if err != nil {
			return nil, err
		}
	}
	summary, err := threadSummaryFromRuntime(ctxOrBackground(ctx), runtime, current.ThreadID)
	if err != nil {
		return nil, err
	}
	view, err := s.threadViewFromRuntimeCurrent(ctx, &forked, current, &summary)
	if err != nil {
		return nil, err
	}
	s.requestCanonicalThreadSummary(endpointID, forked.ThreadID)
	return &view, nil
}

func canonicalThreadBusy(current flruntime.ThreadView) bool {
	if current.Activity == flruntime.ThreadActivityActive || len(current.Queue) > 0 {
		return true
	}
	for _, interaction := range current.Interactions {
		if !interaction.Resolved {
			return true
		}
	}
	return false
}

func (s *Service) threadPreferenceChangeBlocked(ctx context.Context, threadID string) (bool, error) {
	if s.automation != nil {
		_, b, err := s.automation.AnyThread(ctx, threadID)
		if err == nil && b.RunID != "" {
			return true, nil
		}
		if err != nil && !errors.Is(err, automation.ErrNotFound) {
			return true, err
		}
	}
	current, err := s.readCanonicalThreadState(ctx, threadID)
	if err != nil {
		return false, err
	}
	return canonicalThreadBusy(current), nil
}

func (s *Service) SetThreadModel(ctx context.Context, meta *session.Meta, threadID string, modelID string) error {
	return s.setThreadModel(ctx, meta, threadID, modelID, nil)
}

func (s *Service) setThreadModel(ctx context.Context, meta *session.Meta, threadID string, modelID string, expectedRevision *int64) error {
	if s == nil {
		return errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return err
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return errors.New("missing thread_id")
	}
	endpointID := strings.TrimSpace(meta.EndpointID)
	if endpointID == "" {
		return errors.New("invalid request")
	}

	modelID = strings.TrimSpace(modelID)
	if modelID == "" {
		return errors.New("missing model_id")
	}
	if _, _, ok := strings.Cut(modelID, "/"); !ok && !isDesktopModelSourceModelID(modelID) {
		return errors.New("invalid model")
	}

	s.mu.Lock()
	cfg := s.cfg
	s.mu.Unlock()
	var catalogErr error
	cfg, catalogErr = s.sessionConfigForModel(ctx, meta, cfg, modelID)
	if catalogErr != nil {
		return catalogErr
	}
	cfg = s.modelCatalogs.resolve(cfg)
	if !cfg.HasModelProfile() && !isDesktopModelSourceModelID(modelID) {
		return ErrNotConfigured
	}
	if cfg.HasModelProfile() && cfg.IsAllowedModelID(modelID) {
		// The model is provided by the runtime config.
	} else if ok, err := s.desktopModelSourceModelAllowed(ctx, modelID); err != nil {
		return err
	} else if !ok {
		return fmt.Errorf("model not allowed: %s", modelID)
	}
	db, th, unlockLifecycle, err := s.lockCanonicalThreadSettingsMutation(ctx, endpointID, threadID)
	if err != nil {
		return err
	}
	defer unlockLifecycle()
	if expectedRevision != nil && *expectedRevision != th.SettingsUpdatedAtUnixMs {
		return pluginflower.ErrConflict
	}
	currentModelID := strings.TrimSpace(th.ModelID)
	preferenceBlocked, err := s.threadPreferenceChangeBlocked(ctx, threadID)
	if err != nil {
		return err
	}
	if preferenceBlocked {
		return ErrThreadBusy
	}
	if currentModelID == modelID {
		return nil
	}

	reasoningCapability, modelDefaultReasoning, _, err := s.threadReasoningDefaults(ctx, meta, modelID)
	if err != nil {
		return err
	}
	storedReasoning, err := parseStoredReasoningSelection(th.ReasoningSelectionJSON)
	if err != nil {
		return err
	}
	normalizedReasoning, _, err := normalizeReasoningForModelSwitch(reasoningCapability, storedReasoning, modelDefaultReasoning)
	if err != nil {
		return reasoningSelectionError(modelID, err)
	}
	if err := config.ValidateAIReasoningSelection(reasoningCapability, normalizedReasoning); err != nil {
		return reasoningSelectionError(modelID, err)
	}
	normalizedReasoningJSON, err := marshalReasoningSelection(normalizedReasoning)
	if err != nil {
		return err
	}
	if err := db.UpdateThreadModelAndReasoningSelection(ctx, endpointID, threadID, modelID, normalizedReasoningJSON); err != nil {
		return err
	}
	s.requestCanonicalThreadSummary(endpointID, threadID)
	return nil
}

func (s *Service) SetThreadReasoningSelection(ctx context.Context, meta *session.Meta, threadID string, selection config.AIReasoningSelection) error {
	if s == nil {
		return errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return err
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return errors.New("missing thread_id")
	}
	endpointID := strings.TrimSpace(meta.EndpointID)
	if endpointID == "" {
		return errors.New("invalid request")
	}
	db, th, unlockLifecycle, err := s.lockCanonicalThreadSettingsMutation(ctx, endpointID, threadID)
	if err != nil {
		return err
	}
	defer unlockLifecycle()
	preferenceBlocked, err := s.threadPreferenceChangeBlocked(ctx, threadID)
	if err != nil {
		return err
	}
	if preferenceBlocked {
		return ErrThreadBusy
	}
	capability, modelDefault, _, err := s.threadReasoningDefaults(ctx, meta, strings.TrimSpace(th.ModelID))
	if err != nil {
		return err
	}
	normalized, err := config.CanonicalAIReasoningSelection(capability, selection)
	if err != nil {
		return reasoningSelectionError(th.ModelID, err)
	}
	if normalized.IsZero() {
		normalized = modelDefault
	}
	if err := config.ValidateAIReasoningSelection(capability, normalized); err != nil {
		return reasoningSelectionError(th.ModelID, err)
	}
	normalizedJSON, err := marshalReasoningSelection(normalized)
	if err != nil {
		return err
	}
	if err := db.UpdateThreadReasoningSelection(ctx, endpointID, threadID, normalizedJSON); err != nil {
		return err
	}
	s.requestCanonicalThreadSummary(endpointID, threadID)
	return nil
}

func (s *Service) ClearThreadReasoningSelection(ctx context.Context, meta *session.Meta, threadID string) error {
	if s == nil {
		return errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return err
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return errors.New("missing thread_id")
	}
	endpointID := strings.TrimSpace(meta.EndpointID)
	if endpointID == "" {
		return errors.New("invalid request")
	}
	db, _, unlockLifecycle, err := s.lockCanonicalThreadSettingsMutation(ctx, endpointID, threadID)
	if err != nil {
		return err
	}
	defer unlockLifecycle()
	preferenceBlocked, err := s.threadPreferenceChangeBlocked(ctx, threadID)
	if err != nil {
		return err
	}
	if preferenceBlocked {
		return ErrThreadBusy
	}
	if err := db.UpdateThreadReasoningSelection(ctx, endpointID, threadID, ""); err != nil {
		return err
	}
	s.requestCanonicalThreadSummary(endpointID, threadID)
	return nil
}

func (s *Service) SetThreadPermissionType(ctx context.Context, meta *session.Meta, threadID string, permissionType string) error {
	return s.SetThreadPermissionWithProcessStop(ctx, meta, threadID, permissionType, false)
}

func (s *Service) SetThreadPermissionWithProcessStop(ctx context.Context, meta *session.Meta, threadID, permissionType string, stop bool) error {
	return s.setThreadPermissionType(ctx, meta, threadID, permissionType, nil, stop)
}

func (s *Service) setThreadPermissionType(ctx context.Context, meta *session.Meta, threadID string, permissionType string, expectedRevision *int64, stop bool) error {
	if s == nil {
		return errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return err
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return errors.New("missing thread_id")
	}
	endpointID := strings.TrimSpace(meta.EndpointID)
	if endpointID == "" {
		return errors.New("invalid request")
	}

	normalizedPermissionType, err := parsePermissionType(permissionType)
	if err != nil {
		return err
	}
	db, th, unlockLifecycle, err := s.lockCanonicalThreadSettingsMutation(ctx, endpointID, threadID)
	if err != nil {
		return err
	}
	defer unlockLifecycle()
	currentPermissionType, err := threadPermissionType(th)
	if err != nil {
		return err
	}
	if expectedRevision != nil && *expectedRevision != th.SettingsUpdatedAtUnixMs {
		return pluginflower.ErrConflict
	}
	if currentPermissionType == normalizedPermissionType {
		return nil
	}
	var boundary *workspaceBoundary
	if th.ParentThreadID != "" || sandboxedPermission(currentPermissionType) || sandboxedPermission(normalizedPermissionType) {
		boundary = s.workspaceGrants.boundary(firstNonEmptyString(th.ParentThreadID, threadID))
		if !boundary.TryLock() {
			return ErrThreadBusy
		}
		defer boundary.Unlock()
		if sandboxedPermission(normalizedPermissionType) {
			if err := s.settleWorkspaceProcesses(ctx, threadID, nil, nil, stop); err != nil {
				return err
			}
		}
	}
	s.sharing.release(threadID, "")
	if err := db.UpdateThreadPermissionType(ctx, endpointID, threadID, permissionTypeString(normalizedPermissionType)); err != nil {
		return err
	}
	s.workspaceGrants.clear(threadID)
	if boundary != nil {
		boundary.revision.Add(1)
	}
	s.requestCanonicalThreadSummary(endpointID, threadID)
	return nil
}

func (s *Service) CancelThread(meta *session.Meta, threadID string) error {
	if s == nil {
		return errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return err
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return errors.New("missing thread_id")
	}
	endpointID := strings.TrimSpace(meta.EndpointID)
	if endpointID == "" {
		return errors.New("invalid request")
	}

	_, err := s.StopThread(context.Background(), meta, threadID)
	return err
}

func (s *Service) DeleteThread(ctx context.Context, meta *session.Meta, threadID string, force bool) error {
	return s.deleteThread(ctx, meta, threadID, force, false, "")
}

// ResumePluginDraft reconciles a previously frozen canonical create. It never
// starts or replays a user turn, and never chooses a different launch identity.
func (s *Service) ResumePluginDraft(ctx context.Context, meta *session.Meta, id string) (plugincreation.Draft, error) {
	if err := requireRWX(meta); err != nil {
		return plugincreation.Draft{}, err
	}
	if s.pluginCreation == nil {
		return plugincreation.Draft{}, plugincreation.ErrNotFound
	}
	owner, err := plugincreation.OwnerFromSession(meta)
	if err != nil {
		return plugincreation.Draft{}, err
	}
	unlock, err := s.pluginCreation.LockDraft(ctx, meta, id)
	if err != nil {
		return plugincreation.Draft{}, err
	}
	defer unlock()
	d, err := s.pluginCreation.Store.Get(ctx, owner, id)
	if err != nil {
		return d, err
	}
	if d.Lifecycle != "active" {
		return d, plugincreation.ErrDeleting
	}
	return s.resumeAppDraftThread(ctx, meta, owner, d)
}

// Recover the narrow ownership-before-settings crash boundary through the same
// canonical request. Existing settings (including later model changes) win.
func (s *Service) resumeAppDraftThread(ctx context.Context, meta *session.Meta, owner plugincreation.Owner, d plugincreation.Draft) (plugincreation.Draft, error) {
	if d.LaunchRequestID == "" || d.Lifecycle == "deleted" || d.Lifecycle == "deleting" && d.CleanupStage != "thread" {
		return d, nil
	}
	if d.ThreadID != "" {
		settings, err := s.threadsDB.GetThreadSettings(ctx, meta.EndpointID, d.ThreadID)
		if err != nil {
			return d, err
		}
		if settings != nil {
			return d, nil
		}
		if d.Lifecycle == "deleting" {
			_, err := s.readCanonicalThreadState(ctx, d.ThreadID)
			if errors.Is(err, flruntime.ErrThreadDeleted) || errors.Is(err, flruntime.ErrThreadNotFound) {
				return d, nil
			}
			if err != nil {
				return d, err
			}
		}
	}
	var creation CreateThreadRequest
	if d.LaunchSnapshot == "" || json.Unmarshal([]byte(d.LaunchSnapshot), &creation) != nil {
		return d, plugincreation.ErrConflict
	}
	source, err := s.pluginCreation.SourceScope(ctx, meta, d.ID)
	if err != nil {
		return d, err
	}
	creation.managedSource = &source
	creation.appDraftID = d.ID
	if _, err := s.CreateThreadWithOptions(ctx, meta, creation); err != nil {
		return d, err
	}
	return s.pluginCreation.Store.Get(ctx, owner, d.ID)
}

func (s *Service) DeletePluginDraft(ctx context.Context, meta *session.Meta, id string, revision int64) (plugincreation.Draft, error) {
	if err := requireRWX(meta); err != nil {
		return plugincreation.Draft{}, err
	}
	if s.pluginCreation == nil {
		return plugincreation.Draft{}, plugincreation.ErrNotFound
	}
	owner, err := plugincreation.OwnerFromSession(meta)
	if err != nil {
		return plugincreation.Draft{}, err
	}
	unlock, err := s.pluginCreation.LockDraft(ctx, meta, id)
	if err != nil {
		return plugincreation.Draft{}, err
	}
	defer unlock()
	d, err := s.pluginCreation.Store.BeginDelete(ctx, owner, id, revision)
	if err != nil {
		return d, err
	}
	if _, err := s.resumeAppDraftThread(ctx, meta, owner, d); err != nil {
		return d, err
	}
	return s.pluginCreation.ResumeDelete(ctx, meta, id, func(ctx context.Context, thread string) error {
		return s.deleteThread(ctx, meta, thread, true, true, "")
	})
}
func (s *Service) deleteThread(ctx context.Context, meta *session.Meta, threadID string, force, draftCleanup bool, canvasCleanup string) error {
	if s == nil {
		return errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return err
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return errors.New("missing thread_id")
	}
	if err := s.requirePluginThreadScope(ctx, threadID); err != nil {
		return err
	}
	if _, scoped := pluginScope(ctx); scoped {
		if cleanup, _ := ctx.Value(pluginConversationCleanupKey{}).(bool); !cleanup {
			return pluginflower.ErrConflict
		}
	}
	endpointID, err := s.writableThreadStorage(ctx, meta, threadID)
	if err != nil {
		return err
	}
	if endpointID == "" {
		return errors.New("invalid request")
	}
	if s.automation != nil {
		if _, _, err := s.automation.AnyThread(ctx, threadID); err == nil {
			return automation.ErrConflict
		} else if !errors.Is(err, automation.ErrNotFound) {
			return err
		}
	}
	if s.pluginCreation != nil && !draftCleanup {
		if d, _, e := s.pluginCreation.Store.ForAnyThread(ctx, threadID); e == nil && d.Lifecycle != "deleted" {
			return plugincreation.ErrThreadReferenced
		} else if e != nil && !errors.Is(e, plugincreation.ErrNotFound) {
			return e
		}
	}
	if s.tessiven != nil {
		referenced, referenceErr := s.tessiven.FlowerThreadReferenced(ctxOrBackground(ctx), threadID)
		if referenceErr != nil {
			return referenceErr
		}
		if referenced {
			owner, e := s.tessiven.FlowerThreadCanvas(ctx, threadID)
			if e != nil {
				return e
			}
			state, e := s.tessiven.DeletionState(ctx, owner)
			if e != nil {
				return e
			}
			if canvasCleanup == "" || owner != canvasCleanup || state != "deleting" {
				return tessiven.ErrFlowerThreadReferenced
			}
		}
	}

	s.mu.Lock()
	db := s.threadsDB
	readStateCleaner := s.flowerReadStateCleaner
	s.mu.Unlock()
	if db == nil {
		return errors.New("threads store not ready")
	}
	settings, err := db.GetThreadSettings(ctxOrBackground(ctx), endpointID, threadID)
	if err != nil {
		return err
	}
	// Absence is an idempotent product result. It also prevents a foreign
	// endpoint from probing or deleting the process-wide canonical thread.
	if settings == nil {
		return nil
	}
	if settings.ParentThreadID == "" && settings.SideOfThreadID == "" {
		if !sideFamilyLocked(ctx, s, endpointID, threadID) {
			unlock, err := s.lockSideThreadFamily(ctxOrBackground(ctx), endpointID, threadID)
			if err != nil {
				return err
			}
			defer unlock()
		}
		if _, _, err := s.classifyRootInventory(ctx, threadID, nil); err != nil {
			return err
		}
	}
	runtime, err := s.typedFloretRuntime()
	if err != nil {
		return err
	}
	view, err := runtime.View(ctxOrBackground(ctx), identity.ThreadID(threadID))
	canonicalDeleted := errors.Is(err, flruntime.ErrThreadNotFound) || errors.Is(err, flruntime.ErrThreadDeleted)
	if err != nil && !canonicalDeleted {
		return err
	}
	if !canonicalDeleted && view.Activity == flruntime.ThreadActivityActive && !force {
		return ErrThreadBusy
	}
	if !canonicalDeleted && meta.EndpointID != endpointID && canonicalThreadBusy(view) {
		return ErrThreadBusy
	}
	requestKey := flruntime.RequestKey("delete:" + threadID)
	transportThreadIDs := []identity.ThreadID{identity.ThreadID(threadID)}
	if !canonicalDeleted {
		for index := 0; index < len(transportThreadIDs); index++ {
			parentID := transportThreadIDs[index]
			children, listErr := runtime.List(ctxOrBackground(ctx), flruntime.ThreadScope{ParentID: &parentID})
			if listErr != nil {
				return listErr
			}
			for _, child := range children {
				transportThreadIDs = append(transportThreadIDs, child.ID)
			}
		}
	}
	if !force {
		for _, id := range transportThreadIDs {
			if s.taskFilesBusy(endpointID, id.String()) {
				return ErrThreadBusy
			}
		}
	}
	// Serialize with fork publication. Forced deletion admits one canonical
	// command; Floret fences and joins execution before local file cleanup.
	reserve := s.taskFiles.freeze
	if force {
		reserve = s.taskFiles.reserveDeletion
	}
	releaseFiles, err := reserve(ctxOrBackground(ctx), threadID)
	if err != nil {
		return err
	}
	defer releaseFiles()
	if !canonicalDeleted {
		if err := runtime.Delete(ctxOrBackground(ctx), flruntime.DeleteThreadInput{
			ThreadID: identity.ThreadID(threadID), RequestKey: requestKey,
		}); err != nil && !errors.Is(err, flruntime.ErrThreadNotFound) && !errors.Is(err, flruntime.ErrThreadDeleted) {
			return err
		}
	}
	releaseFiles()
	s.mu.Lock()
	pool, desktop := s.openAIConnections, s.desktopModelSource
	if settings.SideOfThreadID != "" {
		for _, subscriber := range s.flowerLiveSubscribers {
			if side, ok := sideSessionFromContext(subscriber.observerContext); ok && side.storageEndpoint == endpointID && side.child == threadID {
				closeFlowerLiveSubscriberLocked(s, subscriber, flowerLiveSubscriberCloseClient)
			}
		}
	}
	s.mu.Unlock()
	releaseCtx, releaseCancel := context.WithTimeout(ctxOrBackground(ctx), time.Second)
	for _, deletedID := range transportThreadIDs {
		s.workspaceGrants.clear(deletedID.String())
		s.workspaceGrants.mu.Lock()
		delete(s.workspaceGrants.boundaries, deletedID.String())
		s.workspaceGrants.mu.Unlock()
		s.forgetFlowerRuntimeThread(deletedID.String())
		pool.releaseThread(deletedID.String())
		desktop.releaseThreadTransport(releaseCtx, deletedID.String())
	}
	releaseCancel()
	var cleanupErrors []error
	for _, deletedID := range transportThreadIDs {
		s.sharing.release(deletedID.String(), "")
		s.floretEffects.dropThread(deletedID)
		s.sharing.forgetThread(deletedID.String())
		if err := s.deleteThreadFilesAndProductData(ctxOrBackground(ctx), endpointID, deletedID.String()); err != nil {
			cleanupErrors = append(cleanupErrors, err)
		}
	}
	if err := errors.Join(cleanupErrors...); err != nil {
		return err
	}
	if readStateCleaner != nil {
		s.startServiceWorker(func() {
			if err := readStateCleaner.RetireFlowerThreadReadState(context.Background(), endpointID, threadID); err != nil && s.log != nil {
				s.log.Warn("retire Redi thread read state after canonical delete", "thread_id", logsafe.Text(threadID, 256), "error", logsafe.Error(err))
			}
		})
	}
	s.scheduleThreadstoreCompaction("thread_delete")
	if settings.ParentThreadID != "" {
		if err := s.publishFlowerChildChange(ctxOrBackground(ctx), endpointID, settings.ParentThreadID, threadID); err != nil {
			s.handleCanonicalThreadSummaryFailure(endpointID, settings.ParentThreadID, err)
		}
	}
	s.requestMediaSweep("thread_delete")
	return nil
}

func (s *Service) ListThreadMessages(ctx context.Context, meta *session.Meta, threadID string, limit int, beforeID int64) (*ListThreadMessagesResponse, error) {
	if s == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return nil, errors.New("threads store not ready")
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return nil, errors.New("missing thread_id")
	}

	if settings, err := s.threadSettingsForRead(ctx, meta, threadID); err != nil {
		return nil, err
	} else if settings == nil {
		return nil, sql.ErrNoRows
	}
	msgs, nextBeforeID, hasMore, err := s.listThreadTimelineMessages(ctx, meta, threadID, limit, beforeID)
	if err != nil {
		return nil, err
	}
	out := &ListThreadMessagesResponse{
		Messages:            make([]any, 0, len(msgs)),
		TimelineDecorations: make([]FlowerTimelineDecoration, 0),
		NextBeforeID:        nextBeforeID,
		HasMore:             hasMore,
	}
	for _, m := range msgs {
		if m.Decoration != nil {
			out.TimelineDecorations = append(out.TimelineDecorations, *m.Decoration)
			continue
		}
		if len(m.MessageJSON) == 0 {
			continue
		}
		out.Messages = append(out.Messages, m.MessageJSON)
	}
	out.TotalReturned = len(out.Messages)
	return out, nil
}
