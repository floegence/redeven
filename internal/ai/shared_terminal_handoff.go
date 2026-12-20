package ai

import (
	"context"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/terminal"
	"github.com/google/uuid"
)

const terminalWaitLimit = 30 * time.Minute

// The capability lives only for this turn. Keeping it separate from a grant
// lets the user revoke screen access without silently advancing the task.
type terminalHandoff struct {
	id, thread, turn, terminal, title string
	stopped                           *termgo.Session
	changes                           uint64
	hold                              *flruntime.ThreadPause
	deadline                          time.Time
	timer                             *time.Timer
}

func (s *Service) installHandoff() {
	b := s.sharing
	if b == nil {
		return
	}
	b.cancelTurn = s.cancelHandoffTurn
	if m, ok := b.host.(*terminal.Manager); ok {
		b.unsubscribe = m.AddSessionLifecycleHook(func(e terminal.SessionLifecycleEvent) {
			if e.Lifecycle != terminal.SessionLifecycleClosed {
				return
			}
			b.mu.Lock()
			defer b.mu.Unlock()
			b.forgetClosedLocked()
		})
	}
}

// Scope cancellation to the exact turn, even if a question just completed and
// installed a successor run. Stale callbacks cannot cancel a newer turn.
func (s *Service) cancelHandoffTurn(thread, turn string) {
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
			_, err = s.threadRuntime.Cancel(ctx, flruntime.CancelInput{ThreadID: v.ID, ExpectedTurnID: v.TurnID, ExpectedRunID: v.RunID, RequestKey: flruntime.RequestKey("handoff-stop:" + turn + ":" + v.RunID.String()), Mode: flruntime.CancelModeGraceful})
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
		s.log.Error("could not settle expired terminal hold", "thread", thread, "turn", turn)
	}
}

func (b *terminalSharing) armLocked(h *terminalHandoff) {
	if h.timer != nil {
		h.timer.Stop()
	}
	var next *time.Timer
	next = time.AfterFunc(min(time.Until(h.deadline), 5*time.Second), func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		if h.timer != next || b.holds[h.id] != h {
			return
		}
		t := b.tasks[h.thread]
		if t.turn != h.turn {
			return
		}
		if !time.Now().Before(h.deadline) || !t.current() {
			b.endLocked(t)
			return
		}
		b.armLocked(h)
	})
	h.timer = next
}

func (b *terminalSharing) retireLocked(h *terminalHandoff) {
	delete(b.holds, h.id)
	if h.timer != nil {
		h.timer.Stop()
	}
	b.signalLocked()
}

func (b *terminalSharing) endHandoffsLocked(t terminalTask) {
	stop := false
	for _, h := range b.holds {
		if h.thread == t.thread && h.turn == t.turn {
			b.retireLocked(h)
			stop = true
		}
	}
	if stop && b.cancelTurn != nil {
		go b.cancelTurn(t.thread, t.turn)
	}
}

func (b *terminalSharing) updatePause(f flruntime.ThreadUpdate) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	id := f.ThreadID.String()
	if t, ok := b.tasks[id]; ok && t.turn == f.TurnID.String() && b.pausing[id] != f.Facts.Pausing {
		b.pausing[id] = f.Facts.Pausing
		b.signalLocked()
	}
}

// The model read lifetime is shorter than the viewer's grant. A sibling
// takeover must interrupt a waiting read without closing a user's preview.
func (g *terminalGrant) resetReadLocked() {
	if g.cancelRead != nil {
		g.cancelRead()
	}
	g.readCtx, g.cancelRead = context.WithCancel(g.ctx)
	g.observation = ""
}

func (b *terminalSharing) rotateLocked(g *terminalGrant) {
	g.cancel()
	g.ctx, g.cancel = context.WithCancel(context.Background())
	g.resetReadLocked()
	g.revision = uuid.NewString()
	b.signalLocked()
}

// Never invoke a Floret actor while holding the grant mutex. The provisional
// hold fences competing gives, including while the initiating HTTP call closes.
func (s *Service) takeLocked(g *terminalGrant) error {
	b := s.sharing
	// Moving an existing human keyboard does not add a second hold.
	if g.input == nil {
		b.rotateLocked(g)
		return nil
	}
	g.input.Release()
	g.input = nil
	g.control = "user"
	g.changes++
	t := g.task
	// A takeover interrupts the entire provider turn. Even unchanged siblings
	// need a fresh observation, but their viewer and controller stay intact.
	for _, sibling := range b.grants {
		if sibling != g && sibling.task == t {
			sibling.resetReadLocked()
		}
	}
	h := &terminalHandoff{id: uuid.NewString(), thread: t.thread, turn: t.turn, terminal: g.shell.ID, title: g.shell.GetName(), changes: g.changes, deadline: time.Now().Add(terminalWaitLimit)}
	b.holds[h.id] = h
	g.handoff = h
	b.pausing[t.thread] = true
	b.rotateLocked(g)
	b.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var hold *flruntime.ThreadPause
	reader, canRead := s.threadRuntime.(flruntime.ThreadSummaryReader)
	ctrl, canPause := s.threadRuntime.(flruntime.ThreadPauseController)
	if canRead && canPause {
		v, err := reader.Summary(ctx, identity.ThreadID(t.thread))
		if err == nil && v.TurnID.String() == t.turn {
			hold, _ = ctrl.Pause(ctx, flruntime.ThreadExecutionTarget{ThreadID: v.ID, TurnID: v.TurnID, RunID: v.RunID})
		}
	}
	b.mu.Lock()
	if b.holds[h.id] != h {
		return ErrTerminalShareUnavailable
	}
	if hold == nil {
		b.endLocked(t)
		return ErrTerminalShareUnavailable
	}
	h.hold = hold
	b.armLocked(h)
	b.signalLocked()
	if b.grants[h.terminal] != g {
		return ErrTerminalShareUnavailable
	}
	return nil
}

func (b *terminalSharing) giveLocked(g *terminalGrant, req TerminalSharingRequest, readOnly bool) error {
	if g.input != nil || !g.task.input || !g.keyboard {
		return ErrTerminalShareUnavailable
	}
	h := g.handoff
	if (req.Wait != "" && (h == nil || req.Wait != h.id)) || (h != nil && (h.hold == nil || !time.Now().Before(h.deadline))) {
		return ErrTerminalShareUnavailable
	}
	if !readOnly {
		controller := g.shell.Controller()
		// A closed preview can leave the shell without an attached keyboard.
		// Only an explicit decision on this exact wait can use that path.
		// ReserveInputFrom still compares the full state under the PTY lock.
		unattended := h != nil && req.Wait == h.id && req.Generation == 0 && req.ControllerEpoch == 0 && controller.AttachmentID == ""
		if !unattended && (controller.Epoch != req.ControllerEpoch || controller.TransportGeneration != req.Generation) {
			return ErrTerminalShareUnavailable
		}
		g.app = g.shell.ToSessionInfo().ExecutionContext.Application
		r, err := g.shell.ReserveInputFrom(controller, g.app)
		if err != nil {
			return err
		}
		g.input = r
		g.control = "granted"
	} else if h == nil {
		return ErrTerminalShareUnavailable
	}
	if h != nil {
		g.control = "returned"
		if readOnly {
			g.control = "read_only_continuation"
		}
		g.handoff = nil
		b.retireLocked(h)
	}
	if req.Action == "reshare" {
		g.revision = uuid.NewString()
		b.publishGrantLocked(g)
	} else {
		b.rotateLocked(g)
	}
	if h != nil {
		b.mu.Unlock()
		ok := h.hold.Resume()
		b.mu.Lock()
		if !ok {
			if b.grants[g.shell.ID] == g {
				b.removeLocked(g.shell.ID)
			}
			return ErrTerminalShareUnavailable
		}
	}
	return nil
}

func (b *terminalSharing) resolveWait(owner session.PersonalDataOwner, req TerminalSharingRequest) (any, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	h := b.holds[req.Wait]
	t := b.tasks[req.Thread]
	if h == nil || h.thread != req.Thread || h.turn != req.Turn || h.terminal != req.Terminal || h.hold == nil || t.turn != h.turn || t.owner != owner || t.project != req.ProjectID || !t.current() || !time.Now().Before(h.deadline) {
		return nil, ErrTerminalShareUnavailable
	}
	switch req.Action {
	case "extend":
		h.deadline = time.Now().Add(terminalWaitLimit)
		b.armLocked(h)
		b.signalLocked()
	case "continue":
		if g := b.grants[h.terminal]; g != nil && g.handoff == h {
			return nil, ErrTerminalShareUnavailable
		}
		b.retireLocked(h)
		b.mu.Unlock()
		ok := h.hold.Resume()
		b.mu.Lock()
		if !ok {
			return nil, ErrTerminalShareUnavailable
		}
	default:
		return nil, ErrTerminalShareUnavailable
	}
	return b.snapshotLocked(owner, t.project), nil
}

func (b *terminalSharing) canReshareLocked(t terminalTask, h *terminalHandoff) bool {
	return h.stopped != nil && h.stopped.IsActive() && h.hold != nil && time.Now().Before(h.deadline) &&
		t.input && t.current() && (t.cloud == nil || t.cloud.Lifetime.Err() == nil) &&
		b.grants[h.terminal] == nil && b.pending[h.terminal] == nil
}

func (b *terminalSharing) waitsLocked(owner session.PersonalDataOwner, project string) []map[string]any {
	waits := []map[string]any{}
	for _, h := range b.holds {
		t := b.tasks[h.thread]
		if t.owner != owner || t.project != project || t.turn != h.turn {
			continue
		}
		g := b.grants[h.terminal]
		waits = append(waits, map[string]any{
			"id": h.id, "thread_id": h.thread, "turn_id": h.turn, "terminal_ref": h.terminal, "title": h.title,
			"detached": g == nil || g.handoff != h, "stopped": h.stopped != nil, "can_reshare": b.canReshareLocked(t, h),
			"deadline": h.deadline.UnixMilli(), "pausing": b.pausing[h.thread] || h.hold == nil,
		})
	}
	return waits
}
