package ai

import (
	"context"
	"slices"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/terminal"
)

func (s *Service) installTerminalSharing() {
	b := s.sharing
	if b == nil {
		return
	}
	b.refresh = s.refreshTerminalChange
	b.finishDetached = s.finishDetachedTerminalTurn
	if m, ok := b.host.(*terminal.Manager); ok {
		b.unsubscribe = m.AddSessionLifecycleHook(func(e terminal.SessionLifecycleEvent) {
			b.mu.Lock()
			defer b.mu.Unlock()
			switch e.Lifecycle {
			case terminal.SessionLifecycleClosed:
				b.forgetClosedLocked()
			case terminal.SessionLifecycleCloseFailedHidden:
				if g := b.grants[e.SessionID]; g != nil {
					b.withdrawLocked(g, sharingStopped)
				}
			}
		})
	}
}

const (
	terminalClosed = "closed"
	sharingStopped = "sharing_stopped"
	sharedAgain    = "shared_again"
)

// Only non-secret facts about previously granted terminals enter the next
// provider snapshot. There is no subscription to a shell after revocation.
type terminalChange struct {
	terminal, reason string
	seen             bool
}

// Keep only the latest state of each resource in this turn. Fresh grants
// replace revocation facts and must never resurrect old observations.
func (b *terminalSharing) recordChangeLocked(t terminalTask, id, reason string) *terminalChange {
	change := &terminalChange{terminal: id, reason: reason}
	changes := slices.DeleteFunc(b.changes[t.thread], func(c *terminalChange) bool { return c.terminal == id })
	changes = append(changes, change)
	b.changes[t.thread] = changes[max(0, len(changes)-128):]
	return change
}

func (b *terminalSharing) withdrawLocked(g *terminalGrant, reason string) {
	t := g.task
	if !t.current() {
		b.endLocked(t)
		return
	}
	if !g.shell.IsActive() {
		reason = terminalClosed
	}
	change := b.recordChangeLocked(t, g.shell.ID, reason)
	b.removeLocked(g.shell.ID)
	if b.refresh != nil && b.tasks[t.thread].turn == t.turn {
		go b.refresh(t, change)
	}
}

// Only the last grant of a disconnected Cloud client owns turn lifetime.
// A replacement connection never inherits the original execution principal.
func (s *Service) finishDetachedTerminalTurn(t terminalTask) {
	defer t.continued.Release()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	v, err := s.threadRuntime.View(ctx, identity.ThreadID(t.thread))
	if err != nil || v.TurnID.String() != t.turn || v.Activity != flruntime.ThreadActivityActive || v.Cancellation != nil {
		return
	}
	_, _ = s.threadRuntime.Cancel(ctx, flruntime.CancelInput{
		ThreadID: v.ThreadID, ExpectedTurnID: v.TurnID, ExpectedRunID: v.RunID,
		RequestKey: flruntime.RequestKey("terminal-disconnect:" + t.turn + ":" + v.RunID.String()), Mode: flruntime.CancelModeGraceful,
	})
}

// A stop, exit or explicit re-share can invalidate an in-flight response.
// Ordinary typing never interrupts a turn. Never call Floret under the grant lock.
func (s *Service) refreshTerminalChange(t terminalTask, change *terminalChange) {
	b := s.sharing
	unlock, err := s.lockThreadAdmission(context.Background(), threadSettingsLockKey{terminalRefresh: true, threadID: t.thread})
	if err != nil {
		return
	}
	defer unlock()
	ctrl, ok := s.threadRuntime.(flruntime.ThreadPauseController)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	v, err := s.threadRuntime.View(ctx, identity.ThreadID(t.thread))
	if err != nil || v.Activity != flruntime.ThreadActivityActive || v.TurnID.String() != t.turn || v.Cancellation != nil || v.PauseCount != 0 || v.Attention.InputCount != 0 {
		return
	}
	// A real question or an unrelated approval remains the user's decision.
	for _, i := range v.Interactions {
		if !i.Resolved && i.Approval != nil && (i.Approval.ToolName != floetermSendInput || !slices.Contains(i.Approval.Targets, "terminal_session:"+change.terminal)) {
			return
		}
	}
	b.mu.Lock()
	current := b.tasks[t.thread]
	needed := current.turn == t.turn && current.current() && !change.seen && slices.Contains(b.changes[t.thread], change)
	b.mu.Unlock()
	if needed {
		hold, err := ctrl.Pause(ctx, flruntime.ThreadExecutionTarget{ThreadID: v.ThreadID, TurnID: v.TurnID, RunID: v.RunID})
		if err == nil {
			hold.Resume()
		}
	}
}
