package ai

import (
	"context"
	"errors"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
)

var ErrThreadContinuationRetryUnavailable = errors.New("thread continuation retry unavailable")

func (s *Service) RetryThreadContinuation(ctx context.Context, meta *session.Meta, threadID string) (RetryThreadContinuationResponse, error) {
	return s.continueConversation(ctx, meta, threadID, nil)
}

type ResumeThreadRequest struct {
	TurnID identity.TurnID `json:"turn_id"`
	RunID  identity.RunID  `json:"run_id"`
}

func (s *Service) ResumeThread(ctx context.Context, meta *session.Meta, threadID string, target ResumeThreadRequest) (RetryThreadContinuationResponse, error) {
	if target.TurnID == "" || target.RunID == "" {
		return RetryThreadContinuationResponse{}, ErrRunChanged
	}
	return s.continueConversation(ctx, meta, threadID, &target)
}

func (s *Service) continueConversation(ctx context.Context, meta *session.Meta, threadID string, resume *ResumeThreadRequest) (RetryThreadContinuationResponse, error) {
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
	var sourceTurn identity.TurnID
	var requestID string
	var target flruntime.ResumeThreadInput
	if resume != nil {
		sourceTurn = resume.TurnID
		target = flruntime.ResumeThreadInput{ThreadID: identity.ThreadID(threadID), ExpectedTurnID: sourceTurn, ExpectedRunID: resume.RunID}
		requestID = string(target.RequestKey())
	} else {
		view, err := typed.View(ctx, identity.ThreadID(threadID))
		if err != nil {
			return RetryThreadContinuationResponse{}, err
		}
		if view.LastOutcome == nil || *view.LastOutcome != flruntime.TurnOutcomeFailed || view.TurnID == "" {
			return RetryThreadContinuationResponse{}, ErrThreadContinuationRetryUnavailable
		}
		sourceTurn = view.TurnID
		requestID, err = newProductRequestID("retry_")
		if err != nil {
			return RetryThreadContinuationResponse{}, err
		}
	}
	requestKey := flruntime.RequestKey(requestID)
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return RetryThreadContinuationResponse{}, errors.New("threads store not ready")
	}
	authority, err := db.GetExecutionAuthorityByTurn(ctx, threadID, sourceTurn.String())
	if err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	// Retry is a new explicit admission by the current authenticated caller.
	// Preserve the original model/options, but never restore a disconnected channel
	// as the retry's transport identity or change the source turn's evidence.
	if authority == nil || authority.EndpointID != meta.EndpointID || authority.UserPublicID != meta.UserPublicID || authority.NamespacePublicID != meta.NamespacePublicID {
		return RetryThreadContinuationResponse{}, ErrThreadContinuationRetryUnavailable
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
		if err := s.persistExecutionAuthorityRecord(ctx, authority, requestID, ""); err != nil {
			return RetryThreadContinuationResponse{}, err
		}
		_, err := resumer.Resume(ctx, target)
		if err == nil {
			s.recordSidebarInteraction(ctx, endpointID, threadID, requestID, 0)
		}
		return RetryThreadContinuationResponse{OK: err == nil}, err
	}
	if err := s.persistExecutionAuthorityRecord(ctx, authority, requestID, sourceTurn.String()); err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	retryView, err := typed.Retry(ctx, flruntime.RetryInput{ThreadID: identity.ThreadID(threadID), SourceTurnID: sourceTurn, RequestKey: requestKey})
	if err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	if retryView.TurnID == "" {
		return RetryThreadContinuationResponse{}, errors.New("retry turn authority is unavailable")
	}
	s.recordSidebarInteraction(ctx, endpointID, threadID, requestID, 0)
	persistCtx, cancelPersist := context.WithTimeout(context.Background(), s.persistTimeout())
	defer cancelPersist()
	if err := s.persistExecutionAuthorityRecord(persistCtx, authority, requestID, retryView.TurnID.String()); err != nil {
		return RetryThreadContinuationResponse{}, err
	}
	return RetryThreadContinuationResponse{OK: true}, nil
}
