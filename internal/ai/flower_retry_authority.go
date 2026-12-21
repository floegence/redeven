package ai

import (
	"context"
	"errors"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

// The scoped reader is optional on older Floret releases. Without it only
// already bound requests can be retried. No transcript or audit inference.
type turnRequestReader interface {
	ReadTurnRequest(context.Context, threadquery.Scope, flruntime.ThreadExecutionTarget) (flruntime.RequestKey, error)
}

func matchesExecutionOwner(a *threadstore.ExecutionAuthority, meta *session.Meta, id string) bool {
	return a != nil && meta != nil && a.ThreadID == id && a.EndpointID == meta.EndpointID && a.UserPublicID == meta.UserPublicID && a.NamespacePublicID == meta.NamespacePublicID
}

func (s *Service) continuationAuthority(ctx context.Context, meta *session.Meta, db *threadstore.Store, target flruntime.ThreadExecutionTarget, kind flruntime.TurnKind) (*threadstore.ExecutionAuthority, error) {
	id, turn := target.ThreadID.String(), target.TurnID.String()
	a, err := db.GetExecutionAuthorityByTurn(ctx, id, turn)
	if err != nil {
		return nil, err
	}
	if a == nil && kind == flruntime.TurnKindResume && target.RunID != "" {
		reader, ok := s.threadRuntime.(turnRequestReader)
		if !ok {
			return nil, ErrThreadContinuationRetryUnavailable
		}
		scope, err := s.flowerHistoryScope(ctx, meta, id)
		if err != nil {
			return nil, err
		}
		key, err := reader.ReadTurnRequest(ctx, scope, target)
		if errors.Is(err, threadquery.ErrRecordUnavailable) {
			return nil, ErrThreadContinuationRetryUnavailable
		}
		if err != nil {
			return nil, err
		}
		if key == "" {
			return nil, ErrThreadContinuationRetryUnavailable
		}
		a, err = db.GetExecutionAuthority(ctx, string(key))
		if err != nil {
			return nil, err
		}
		if a == nil || a.TurnID != "" && a.TurnID != turn || a.ExecutionConfigJSON == "" {
			return nil, ErrThreadContinuationRetryUnavailable
		}
	}
	if !matchesExecutionOwner(a, meta, id) {
		return nil, ErrThreadContinuationRetryUnavailable
	}
	return a, nil
}

// A read can advertise an available action, but cannot bind a receipt or start
// work. Only failed replies use this action. Compaction has its own command.
func (s *Service) flowerCanRetry(ctx context.Context, meta *session.Meta, target flruntime.ThreadExecutionTarget, facts flruntime.ThreadRuntimeFacts) *bool {
	if facts.Activity != flruntime.ThreadActivityIdle || facts.LastOutcome == nil || *facts.LastOutcome != flruntime.TurnOutcomeFailed || facts.TurnKind == flruntime.TurnKindContextCompaction {
		return nil
	}
	allowed := false
	if requireRWX(meta) != nil || target.TurnID == "" || target.RunID == "" || facts.Failure != nil && facts.Failure.Code == flruntime.ThreadTurnFailureEffectOutcomeUnknown {
		return &allowed
	}
	if db := s.snapshotThreadStore(); db != nil {
		_, err := s.continuationAuthority(ctx, meta, db, target, facts.TurnKind)
		allowed = err == nil
	}
	return &allowed
}

func (s *Service) flowerViewRetry(ctx context.Context, meta *session.Meta, v flruntime.ThreadView) *bool {
	return s.flowerCanRetry(ctx, meta, flruntime.ThreadExecutionTarget{ThreadID: v.ThreadID, TurnID: v.TurnID, RunID: v.RunID}, flruntime.ThreadRuntimeFacts{Activity: v.Activity, LastOutcome: v.LastOutcome, TurnKind: v.TurnKind, Failure: v.Failure})
}
