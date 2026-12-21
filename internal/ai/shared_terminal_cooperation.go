package ai

import (
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
)

// The capability lasts for a turn. A user edit prevents just this shell from
// issuing new input observations, without taking a Floret pause or interrupting
// another terminal. The PTY rechecks the revision again at the write boundary.
func (g *terminalGrant) inputState() (termgo.UserInputState, bool, string) {
	if g.input == nil {
		return termgo.UserInputState{}, false, g.control
	}
	state, err := g.input.State()
	if err != nil || state.Protected {
		return state, false, "user_input"
	}
	return state, true, g.control
}

// Wake the shared UI feed on changes, including preedit and non-echoing input.
// Coalesce bursts. This notification is never used to authorize an input.
func (b *terminalSharing) watchInputLocked(g *terminalGrant) {
	input := g.input
	if input == nil {
		return
	}
	initial, err := input.State()
	if err != nil {
		return
	}
	go func() {
		changed := initial.Changed
		for {
			<-changed
			state, err := input.State()
			if err != nil {
				return
			}
			b.mu.Lock()
			if b.grants[g.shell.ID] != g || g.input != input {
				b.mu.Unlock()
				return
			}
			b.signalLocked()
			b.mu.Unlock()
			changed = state.Changed
			if state.Protected {
				time.Sleep(75 * time.Millisecond)
			}
		}
	}()
}

func (b *terminalSharing) continueInputLocked(g *terminalGrant, req TerminalSharingRequest) error {
	if g.input == nil || !g.keyboard || !g.task.input || req.InputRevision == 0 {
		return ErrTerminalShareUnavailable
	}
	controller := g.shell.Controller()
	if controller.AttachmentID == "" || controller.TransportGeneration != req.Generation || controller.Epoch != req.ControllerEpoch {
		return ErrTerminalShareUnavailable
	}
	if err := g.input.Continue(req.InputRevision, controller); err != nil {
		return err
	}
	g.observation = ""
	b.signalLocked()
	return nil
}
