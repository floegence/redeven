package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

var ErrThreadContinuationRetryUnavailable = errors.New("thread continuation retry unavailable")

func (s *Service) RetryThreadContinuation(ctx context.Context, meta *session.Meta, threadID string) (RetryThreadContinuationResponse, error) {
	return s.RetryThread(ctx, meta, threadID, RetryThreadRequest{})
}

// RetryThreadExecution pins an interactive retry to the failed reply the reader saw.
func (s *Service) RetryThreadExecution(ctx context.Context, meta *session.Meta, threadID string, expected ResumeThreadRequest) (RetryThreadContinuationResponse, error) {
	if expected.TurnID == "" || expected.RunID == "" {
		return RetryThreadContinuationResponse{}, ErrRunChanged
	}
	return s.RetryThread(ctx, meta, threadID, RetryThreadRequest{TurnID: expected.TurnID, RunID: expected.RunID})
}

func (s *Service) RetryThread(ctx context.Context, meta *session.Meta, threadID string, req RetryThreadRequest) (RetryThreadContinuationResponse, error) {
	if !req.Valid() {
		return RetryThreadContinuationResponse{}, ErrRunChanged
	}
	return s.continueConversation(ctx, meta, threadID, nil, req)
}

type ResumeThreadRequest struct {
	TurnID                   identity.TurnID `json:"turn_id"`
	RunID                    identity.RunID  `json:"run_id"`
	ExpectedSettingsRevision *int64          `json:"expected_settings_revision,omitempty"`
}

func (s *Service) ResumeThread(ctx context.Context, meta *session.Meta, threadID string, target ResumeThreadRequest) (RetryThreadContinuationResponse, error) {
	if target.TurnID == "" || target.RunID == "" {
		return RetryThreadContinuationResponse{}, ErrRunChanged
	}
	return s.continueConversation(ctx, meta, threadID, &target, RetryThreadRequest{})
}

func (s *Service) continueConversation(ctx context.Context, meta *session.Meta, threadID string, resume *ResumeThreadRequest, retry RetryThreadRequest) (RetryThreadContinuationResponse, error) {
	if s == nil {
		return RetryThreadContinuationResponse{}, errors.New("nil service")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if err := requireRWX(meta); err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	threadID = strings.TrimSpace(threadID)
	endpointID := ""
	if meta != nil {
		endpointID = strings.TrimSpace(meta.EndpointID)
	}
	if endpointID == "" || threadID == "" {
		return RetryThreadContinuationResponse{}, errors.New("invalid request")
	}
	if err := s.requireInteractiveThreadAuthority(ctx, endpointID, threadID); err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	unlockPlugin, pluginErr := s.lockPluginTurnAdmission(ctx, threadID)
	if pluginErr != nil {
		return RetryThreadContinuationResponse{}, pluginErr
	}
	defer unlockPlugin()
	unlockCanvas, err := s.lockTessivenExecution(ctx, threadID)
	if err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	defer unlockCanvas()
	typed, err := s.typedFloretRuntime()
	if err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	unlock, err := s.lockThreadSettings(ctx, endpointID, threadID)
	if err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	defer unlock()
	var sourceTurn identity.TurnID
	var sourceKind flruntime.TurnKind
	var requestID string
	var target flruntime.ResumeThreadInput
	if resume != nil {
		sourceTurn = resume.TurnID
		target = flruntime.ResumeThreadInput{ThreadID: identity.ThreadID(threadID), ExpectedTurnID: sourceTurn, ExpectedRunID: resume.RunID}
		requestID = string(target.RequestKey())
	} else {
		summary, err := threadSummaryFromRuntime(ctx, typed, identity.ThreadID(threadID))
		if err != nil {
			return RetryThreadContinuationResponse{}, err
		}
		if summary.Activity != flruntime.ThreadActivityIdle || summary.LastOutcome == nil || *summary.LastOutcome != flruntime.TurnOutcomeFailed || summary.TurnID == "" {
			return RetryThreadContinuationResponse{}, ErrThreadContinuationRetryUnavailable
		}
		if retry.TurnID != "" && (summary.TurnID != retry.TurnID || summary.RunID != retry.RunID) {
			return RetryThreadContinuationResponse{}, ErrRunChanged
		}
		if summary.Failure != nil && summary.Failure.Code == flruntime.ThreadTurnFailureEffectOutcomeUnknown ||
			retry.Report != nil && (summary.TurnKind != flruntime.TurnKindHostWorkContinuation || summary.Failure == nil) {
			return RetryThreadContinuationResponse{}, ErrThreadContinuationRetryUnavailable
		}
		sourceTurn, sourceKind = summary.TurnID, summary.TurnKind
		retry.TurnID, retry.RunID = summary.TurnID, summary.RunID
		requestID, err = newProductRequestID("retry_")
		if err != nil {
			return RetryThreadContinuationResponse{}, err
		}
	}
	requestKey := flruntime.RequestKey(requestID)
	db := s.snapshotThreadStore()
	if db == nil {
		return RetryThreadContinuationResponse{}, errors.New("threads store not ready")
	}
	source := flruntime.ThreadExecutionTarget{ThreadID: identity.ThreadID(threadID), TurnID: sourceTurn, RunID: retry.RunID}
	if resume != nil {
		source.RunID = resume.RunID
	}
	authority, err := s.continuationAuthority(ctx, meta, db, source, sourceKind)
	if err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	if authority.TurnID == "" {
		// Repair only a proven orphan on an explicit, freshly authorized retry.
		if err := db.BindExecutionTurn(ctx, *authority, sourceTurn.String()); err != nil {
			return RetryThreadContinuationResponse{}, err
		}
	}
	currentAuthority, err := executionAuthorityFromMeta(meta, threadID, requestID, "", authority.PermissionType)
	if err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	currentAuthority.ExecutionConfigJSON = authority.ExecutionConfigJSON
	authority = &currentAuthority
	if resume != nil {
		resumer, ok := typed.(flruntime.ThreadResumer)
		if !ok {
			return RetryThreadContinuationResponse{}, flruntime.ErrUnsupportedStoreCapability
		}
		discard, err := s.prepareResumeAuthority(ctx, meta, db, typed, target, resume.ExpectedSettingsRevision, currentAuthority)
		if err != nil {
			return RetryThreadContinuationResponse{}, err
		}
		ack, err := resumer.Resume(ctx, target)
		if err != nil {
			discard()
			return RetryThreadContinuationResponse{}, err
		}
		if ack.TurnID == "" || ack.RunID == "" || ack.ThreadID != target.ThreadID || ack.RequestKey != target.RequestKey() {
			discard()
			return RetryThreadContinuationResponse{}, ErrRunChanged
		}
		persistCtx, cancel := context.WithTimeout(context.Background(), s.persistTimeout())
		defer cancel()
		if err := db.BindExecutionTurn(persistCtx, currentAuthority, ack.TurnID.String()); err != nil {
			return RetryThreadContinuationResponse{}, err
		}
		s.recordSidebarInteraction(persistCtx, endpointID, threadID, requestID, 0)
		return RetryThreadContinuationResponse{OK: true}, nil
	}
	commands, ok := typed.(flruntime.ThreadCommandService)
	if !ok {
		return RetryThreadContinuationResponse{}, errors.New("published Floret command acknowledgment is unavailable")
	}
	pending, err := s.stageRetry(ctx, meta, db, authority, retry)
	if err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	if pending == nil && retry.Report == nil {
		s.floretEffects.stageSession(identity.ThreadID(threadID), requestID, meta)
	}
	ack, err := commands.RetryAck(ctx, flruntime.RetryInput{ThreadID: identity.ThreadID(threadID), SourceTurnID: sourceTurn, RequestKey: requestKey})
	if err != nil || ack.TurnID == "" || ack.RunID == "" || ack.ThreadID != identity.ThreadID(threadID) || ack.RequestKey != requestKey {
		s.floretEffects.drop(identity.ThreadID(threadID), requestID)
		pending.abort()
		if err != nil {
			return RetryThreadContinuationResponse{}, err
		}
		return RetryThreadContinuationResponse{}, errors.New("retry turn authority is unavailable")
	}
	s.recordSidebarInteraction(ctx, endpointID, threadID, requestID, 0)
	persistCtx, cancelPersist := context.WithTimeout(context.Background(), s.persistTimeout())
	defer cancelPersist()
	if err := db.BindExecutionTurn(persistCtx, *authority, ack.TurnID.String()); err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	return RetryThreadContinuationResponse{OK: true}, nil
}

func (s *Service) prepareWorkerReportRetry(ctx context.Context, meta *session.Meta, db *threadstore.Store, authority *threadstore.ExecutionAuthority, frozen frozenExecutionConfig, target WorkerReportRetry) error {
	scope, scoped := projectThreadScope(ctx)
	if !scoped || s.projectThreads == nil || scope.Owner != meta.PersonalOwner() || frozen.PersonalOwner != nil && *frozen.PersonalOwner != scope.Owner {
		return ErrProjectThreadScope
	}
	if frozen.Plugin != nil || frozen.Workspace != nil || frozen.TerminalShare != nil || len(frozen.Options.ToolAllowlist) > 0 && !slices.Contains(frozen.Options.ToolAllowlist, "worker_result") && !slices.Contains(frozen.Options.ToolAllowlist, "worker_agent_report") {
		return ErrThreadContinuationRetryUnavailable
	}
	binding, found, err := s.projectThreads.Thread(ctx, scope.Owner, authority.ThreadID)
	if err != nil {
		return err
	}
	if !found || binding.ThreadID != authority.ThreadID || binding.ProjectID != scope.ProjectID || binding.Disabled || binding.Archived {
		return ErrProjectThreadScope
	}
	settings, err := db.GetThreadSettings(ctx, authority.EndpointID, authority.ThreadID)
	if err != nil {
		return err
	}
	if settings == nil || settings.ModelID != target.ModelID || settings.SettingsUpdatedAtUnixMs != target.SettingsRevision {
		return ErrRunChanged
	}
	permission, err := threadPermissionType(settings)
	if err != nil {
		return err
	}
	authority.PermissionType = permissionTypeString(permission)
	frozen.Options.PermissionType = authority.PermissionType
	frozen.Options.ToolAllowlist = []string{"worker_result"}
	return s.bindContinuationModel(ctx, meta, settings, authority, frozen)
}

func (s *Service) prepareResumeAuthority(ctx context.Context, meta *session.Meta, db *threadstore.Store, runtime flruntime.ThreadService, target flruntime.ResumeThreadInput, expectedRevision *int64, authority threadstore.ExecutionAuthority) (func(), error) {
	existing, err := db.GetExecutionAuthority(ctx, authority.RequestKey)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		if existing.ThreadID != authority.ThreadID || checkExecutionOwner(meta, existing) != nil {
			return nil, ErrThreadContinuationRetryUnavailable
		}
		if existing.TurnID != "" {
			return func() {}, nil
		}
	}
	summary, err := threadSummaryFromRuntime(ctx, runtime, target.ThreadID)
	if err != nil {
		return nil, err
	}
	if summary.TurnID != target.ExpectedTurnID || summary.RunID != target.ExpectedRunID {
		if existing != nil {
			return func() {}, nil
		}
		return nil, flruntime.ErrRequestConflict
	}
	facts := flruntime.ThreadRuntimeFacts{Activity: summary.Activity, Attention: summary.Attention, TurnKind: summary.TurnKind, LastOutcome: summary.LastOutcome, Failure: summary.Failure, QueueCount: summary.QueueCount, Cancellation: summary.Cancellation}
	if !facts.CanResume(target.ThreadID, summary.TurnID, summary.RunID) {
		return nil, flruntime.ErrRequestConflict
	}
	settings, err := db.GetThreadSettings(ctx, authority.EndpointID, authority.ThreadID)
	if err != nil {
		return nil, err
	}
	if settings == nil || expectedRevision != nil && *expectedRevision != settings.SettingsUpdatedAtUnixMs {
		return nil, ErrRunChanged
	}
	frozen := frozenExecutionConfig{Options: RunOptions{PermissionType: authority.PermissionType, NoUserInteraction: settings.ParentThreadID != ""}}
	if authority.ExecutionConfigJSON != "" {
		if err := json.Unmarshal([]byte(authority.ExecutionConfigJSON), &frozen); err != nil {
			return nil, err
		}
	}
	// Resume starts a new Turn. The old attachment was scoped to the stopped
	// Turn and must neither be replayed nor block a new interactive session.
	frozen.TerminalShare = nil
	if err := s.bindContinuationModel(ctx, meta, settings, &authority, frozen); err != nil {
		return nil, err
	}
	if err := db.PutExecutionAuthority(ctx, authority); err != nil {
		return nil, err
	}
	return s.floretEffects.stageSession(target.ThreadID, authority.RequestKey, meta), nil
}

func (s *Service) bindContinuationModel(ctx context.Context, meta *session.Meta, settings *threadstore.ThreadSettings, authority *threadstore.ExecutionAuthority, frozen frozenExecutionConfig) error {
	frozen.Model = settings.ModelID
	reasoning, err := s.freezeThreadReasoning(ctx, meta, settings, frozen.Model, config.AIReasoningSelection{})
	if err != nil {
		return err
	}
	frozen.Options.ReasoningSelection = reasoning
	raw, err := json.Marshal(frozen)
	if err != nil {
		return err
	}
	authority.ExecutionConfigJSON = string(raw)
	return nil
}
