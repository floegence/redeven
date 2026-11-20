package ai

import (
	"context"
	"errors"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
)

type ConfirmTurnFinishRequest struct {
	TurnID string `json:"turn_id"`
	RunID  string `json:"run_id"`
}

func (s *Service) ConfirmTurnFinish(ctx context.Context, meta *session.Meta, threadID string, input ConfirmTurnFinishRequest) error {
	if err := requireRWX(meta); err != nil {
		return err
	}
	thread, err := identity.ParseThreadID(threadID)
	if err != nil {
		return err
	}
	turn, err := identity.ParseTurnID(input.TurnID)
	if err != nil {
		return err
	}
	run, err := identity.ParseRunID(input.RunID)
	if err != nil {
		return err
	}
	if err := s.requireInteractiveThreadAuthority(ctx, meta.EndpointID, thread.String()); err != nil {
		return err
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return errors.New("threads store not ready")
	}
	authority, err := db.GetExecutionAuthorityByTurn(ctx, thread.String(), turn.String())
	if err != nil {
		return err
	}
	if authority == nil || authority.EndpointID != meta.EndpointID || authority.UserPublicID != meta.UserPublicID || authority.NamespacePublicID != meta.NamespacePublicID {
		return flruntime.ErrStaleAuthority
	}
	service, err := s.typedFloretRuntime()
	if err != nil {
		return err
	}
	confirmer, ok := service.(flruntime.ThreadFinishConfirmer)
	if !ok {
		return flruntime.ErrUnsupportedStoreCapability
	}
	return confirmer.ConfirmTurnFinish(ctx, thread, turn, run)
}
