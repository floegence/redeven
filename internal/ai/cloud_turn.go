package ai

import (
	"context"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
)

// A client channel can authorize a new root submission. Only the admitted
// Turn may consume this grant, including subsequent Floret preparations.
// No terminal or connected observer is required to own it.
type cloudTurn struct {
	meta         session.Meta
	grant        *session.TurnExecutionGrant
	thread, turn string
	pending      *time.Timer
	settled      chan struct{}
}

type cloudPreparationKey struct{}
type workspaceSettlementKey struct{}

// The transport is interrupted immediately. Let Floret record the exact
// cancellation before the interrupted HTTP request can look like a model
// failure. The cancellation request itself is bounded and does not await the
// HTTP response.
func awaitWorkspaceRevocation(ctx, request context.Context) {
	if context.Cause(request) != errRWXPermissionDenied {
		return
	}
	if done, ok := request.Value(workspaceSettlementKey{}).(<-chan struct{}); ok {
		select {
		case <-ctx.Done():
		case <-done:
		}
	}
}

func (s *Service) reserveCloudTurn(ctx context.Context, meta *session.Meta, thread string) (*cloudTurn, error) {
	if meta.CloudSession == nil || meta.CloudSession.RetainTurn == nil || !s.writesSharedWorkspace(ctx, meta) {
		return nil, nil
	}
	if _, side := sideSessionFromContext(ctx); side {
		return nil, nil
	}
	root, err := s.ordinaryLocalRoot(ctx, thread)
	if err != nil || root == nil {
		return nil, err
	}
	live, err := s.currentSharedWorkspaceSession(ctx, meta)
	if err != nil || live.CloudSession.RetainTurn == nil || meta.RestoredPersonalOwner != nil || live.PersonalOwner().User == "" {
		return nil, errRWXPermissionDenied
	}
	grant := live.CloudSession.RetainTurn(ctx)
	if grant == nil {
		return nil, errRWXPermissionDenied
	}
	// This private copy has no operation to issue another grant. The transport
	// still uses its own lifetime, including when the user reconnects.
	copy := *live
	copy.CloudSession = &session.CloudSessionLease{Lifetime: grant.Lifetime, Issuer: live.CloudSession.Issuer, BindingPublicKey: live.CloudSession.BindingPublicKey}
	t := &cloudTurn{meta: copy, grant: grant, thread: thread}
	t.pending = time.AfterFunc(time.Minute, grant.Release)
	return t, nil
}

func (t *cloudTurn) release() {
	if t != nil {
		t.pending.Stop()
		t.grant.Release()
	}
}

func (s *Service) bindCloudTurn(t *cloudTurn, thread, turn string) error {
	if t.thread != thread || turn == "" || !t.pending.Stop() || !t.grant.Current() {
		t.release()
		return errRWXPermissionDenied
	}
	t.turn = turn
	t.settled = make(chan struct{})
	s.mu.Lock()
	if s.serviceClosing {
		s.mu.Unlock()
		t.release()
		return errRWXPermissionDenied
	}
	if s.cloudTurns == nil {
		s.cloudTurns = make(map[string]*cloudTurn)
	}
	previous := s.cloudTurns[thread]
	if previous != nil && previous.turn == turn {
		s.mu.Unlock()
		t.release()
		return errRWXPermissionDenied
	}
	s.cloudTurns[thread] = t
	s.mu.Unlock()
	previous.release()
	context.AfterFunc(t.grant.Lifetime, func() {
		defer close(t.settled)
		if s.releaseCloudTurn(thread, turn, t) {
			s.cancelAuthorizedTurn(thread, turn, "workspace-revoked")
			s.sharing.release(thread, turn)
		}
	})
	return nil
}

func (s *Service) releaseCloudTurn(thread, turn string, expected *cloudTurn) bool {
	s.mu.Lock()
	t := s.cloudTurns[thread]
	if t == nil || t.turn != turn || expected != nil && t != expected {
		s.mu.Unlock()
		return false
	}
	delete(s.cloudTurns, thread)
	s.mu.Unlock()
	t.release()
	return true
}

func (s *Service) liveCloudTurn(thread, turn string) *cloudTurn {
	s.mu.Lock()
	t := s.cloudTurns[thread]
	s.mu.Unlock()
	if t == nil || t.turn != turn || !t.grant.Current() {
		return nil
	}
	return t
}

func (t *cloudTurn) matches(m *session.Meta) bool {
	return m != nil && m.PersonalOwner() == t.meta.PersonalOwner() && m.UserPublicID == t.meta.UserPublicID && m.EndpointID == t.meta.EndpointID && m.NamespacePublicID == t.meta.NamespacePublicID && m.CloudBinding == t.meta.CloudBinding && m.CodeSpaceID == t.meta.CodeSpaceID && m.FloeApp == t.meta.FloeApp
}

func (t *cloudTurn) bindRun(r *run) error {
	if r == nil || !t.matches(r.sessionMeta) || r.threadID != t.thread || r.turnID != t.turn || r.subagentDepth != 0 || r.host.authorityThreadID != t.thread || r.sessionMeta.ChannelID != t.meta.ChannelID {
		return errRWXPermissionDenied
	}
	r.sessionMeta.CloudSession = t.meta.CloudSession
	r.product.workspaceLifetime = t.grant.Lifetime
	r.product.workspaceSettled = t.settled
	r.product.requireWorkspaceSession = func(context.Context) error {
		if r.sessionMeta.CloudSession != t.meta.CloudSession || !t.matches(r.sessionMeta) || t.thread != r.threadID || r.turnID != t.turn || !t.grant.Current() {
			return errRWXPermissionDenied
		}
		return nil
	}
	return nil
}

// A reconnect has a new channel. Only the original member on a currently
// authorized connection can answer a pending interaction of this exact turn.
func (s *Service) ownsCloudTurn(ctx context.Context, meta *session.Meta, thread, turn string) bool {
	t := s.liveCloudTurn(thread, turn)
	if t == nil || !t.matches(meta) || meta.RestoredPersonalOwner != nil || !s.writesSharedWorkspace(ctx, meta) {
		return false
	}
	live, err := s.currentSharedSession(ctx, meta)
	return err == nil && t.matches(live) && s.writesSharedWorkspace(ctx, live)
}

// Scope cancellation to the exact turn, even if a question just completed and
// installed a successor run. Stale callbacks cannot cancel a newer turn.
func (s *Service) cancelAuthorizedTurn(thread, turn, reason string) {
	reader, ok := s.threadRuntime.(flruntime.ThreadSummaryReader)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	for ctx.Err() == nil {
		v, err := reader.Summary(ctx, identity.ThreadID(thread))
		if err == nil {
			if v.Activity != flruntime.ThreadActivityActive || v.TurnID.String() != turn || v.Cancellation != nil {
				return
			}
			_, err = s.threadRuntime.Cancel(ctx, flruntime.CancelInput{ThreadID: v.ID, ExpectedTurnID: v.TurnID, ExpectedRunID: v.RunID, RequestKey: flruntime.RequestKey(reason + ":" + turn + ":" + v.RunID.String()), Mode: flruntime.CancelModeGraceful})
			if err == nil {
				return
			}
		}
		select {
		case <-ctx.Done():
		case <-time.After(100 * time.Millisecond):
		}
	}
	if s.log != nil {
		s.log.Error("could not settle expired turn", "reason", reason, "thread", thread, "turn", turn)
	}
}
