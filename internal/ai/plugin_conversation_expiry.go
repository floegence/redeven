package ai

import (
	"context"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
)

// Watches carry only a source deadline and an exact canonical turn selector.
// They never own execution state, renew authority or poll historical threads.
type pluginExecutionWatch struct {
	sharedInstallation string
	validate           func(context.Context) error
	turn               identity.TurnID
	source             string
	stop               context.CancelFunc
}

func (s *Service) bindPluginExecutionExpiry(r *run) error {
	if r.pluginFlower == nil || r.pluginFlower.authority.Source.Quota.ExpiresAt.IsZero() {
		return nil
	}
	expires := r.pluginFlower.authority.Source.Quota.ExpiresAt
	threadID := r.threadID
	ctx, cancel := context.WithCancel(s.lifecycleCtx)
	watch := &pluginExecutionWatch{turn: identity.TurnID(r.turnID), source: r.pluginFlower.authority.Source.InvocationID, stop: cancel}
	if r.pluginFlower.scope.SharedThread != "" {
		watch.sharedInstallation = r.pluginFlower.scope.Owner.Installation
		watch.validate = r.pluginFlower.authorize
	}
	s.mu.Lock()
	if s.serviceClosing {
		s.mu.Unlock()
		cancel()
		return pluginflower.ErrUnavailable
	}
	if s.pluginExecutionWatches == nil {
		s.pluginExecutionWatches = map[string]*pluginExecutionWatch{}
	}
	if old := s.pluginExecutionWatches[threadID]; old != nil {
		old.stop()
	}
	s.pluginExecutionWatches[threadID] = watch
	s.serviceWorkers.Add(1)
	s.mu.Unlock()
	go func() {
		defer s.serviceWorkers.Done()
		defer cancel()
		defer func() {
			s.mu.Lock()
			if s.pluginExecutionWatches[threadID] == watch {
				delete(s.pluginExecutionWatches, threadID)
			}
			s.mu.Unlock()
		}()
		timer := time.NewTimer(time.Until(expires))
		defer timer.Stop()
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		s.expirePluginExecution(ctx, threadID, watch)
	}()
	return nil
}

func (s *Service) expirePluginExecution(ctx context.Context, thread string, watch *pluginExecutionWatch) {
	ctx, cancel := context.WithTimeout(ctx, s.persistTimeout())
	defer cancel()
	// The factory can finish immediately before its admitted turn is published.
	// Wait only for that exact turn, bounded by the persistence deadline. A new
	// watch or service closure cancels this wait; stale expiry never stops a peer.
	for ctx.Err() == nil {
		view, err := s.threadRuntime.View(ctx, identity.ThreadID(thread))
		if err != nil {
			return
		}
		if view.TurnID == watch.turn {
			if view.Activity == flruntime.ThreadActivityIdle && view.Attention.ApprovalCount == 0 && view.Attention.InputCount == 0 {
				return
			}
			_, err := s.threadRuntime.Cancel(ctx, flruntime.CancelInput{ThreadID: view.ThreadID, ExpectedTurnID: watch.turn, ExpectedRunID: view.RunID, RequestKey: flruntime.RequestKey("plugin-expiry:" + watch.source + ":" + watch.turn.String()), Mode: flruntime.CancelModeImmediate, IncludeDescendants: true})
			if err != nil && ctx.Err() == nil && s.log != nil {
				s.log.Warn("ai: expire plugin execution", "thread_id", thread, "error", err)
			}
			return
		}
		timer := time.NewTimer(10 * time.Millisecond)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

func (s *Service) reconcilePluginExecutionExpiry(update flruntime.ThreadUpdate) {
	if update.Facts.Activity != flruntime.ThreadActivityIdle || update.Facts.Attention.ApprovalCount > 0 || update.Facts.Attention.InputCount > 0 {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if watch := s.pluginExecutionWatches[update.ThreadID.String()]; watch != nil && watch.turn == update.TurnID {
		watch.stop()
		delete(s.pluginExecutionWatches, update.ThreadID.String())
	}
}
