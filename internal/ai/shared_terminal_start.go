package ai

import (
	"context"
	"slices"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

// TerminalShareIntent freezes the requested target for request deduplication.
// This value is never sufficient to acquire or restore access.
type TerminalShareIntent struct {
	Terminal string `json:"terminal_ref"`
	Project  string `json:"project_id,omitempty"`
	Input    bool   `json:"input,omitempty"`
}

func sameTerminalIntent(a, b *TerminalShareIntent) bool {
	return a == b || a != nil && b != nil && *a == *b
}

type terminalStart struct {
	b                      *terminalSharing
	target                 *termgo.Session
	owner                  session.PersonalDataOwner
	intent                 TerminalShareIntent
	thread, turn, revision string
	timer                  *time.Timer
	consumed               bool
}

// A live shell can appear in several conversations. Keep only navigation
// metadata, most recent first. No turn keys, model frames or input handles.
type terminalConversations struct {
	shell    *termgo.Session
	threads  []string
	keyboard bool
	title    string
}

func (b *terminalSharing) rememberLocked(g *terminalGrant) {
	key := terminalLink{g.task.owner, g.task.project, g.shell.ID}
	list := b.recent[key]
	if list.shell != g.shell {
		list = terminalConversations{shell: g.shell}
	}
	list.threads = append([]string{g.task.thread}, slices.DeleteFunc(list.threads, func(id string) bool { return id == g.task.thread })...)
	list.title, list.keyboard = g.shell.GetName(), g.keyboard
	b.recent[key] = list
}

func (b *terminalSharing) forgetThread(thread string) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	for key, list := range b.recent {
		idx := slices.Index(list.threads, thread)
		if idx < 0 {
			continue
		}
		list.threads = slices.Delete(list.threads, idx, idx+1)
		if len(list.threads) == 0 {
			delete(b.recent, key)
		} else {
			b.recent[key] = list
		}
		b.signalLocked()
	}
}

type terminalLink struct {
	owner       session.PersonalDataOwner
	project, id string
}

func (b *terminalSharing) prepare(ctx context.Context, meta *session.Meta, req SendUserTurnRequest, mode FlowerPermissionType) (*terminalStart, error) {
	intent := *req.TerminalShare
	if !terminalPrincipal(meta) || sandboxedPermission(mode) || intent.Terminal == "" || intent.Input && mode == FlowerPermissionReadonly {
		return nil, ErrTerminalShareUnavailable
	}
	target, keyboard, err := b.host.SharedTerminal(ctx, meta, intent.Project, intent.Terminal)
	if err != nil || intent.Input && !keyboard {
		return nil, ErrTerminalShareUnavailable
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.forgetClosedLocked()
	if b.pending[target.ID] != nil || b.grants[target.ID] != nil {
		return nil, ErrTerminalShareUnavailable
	}
	start := &terminalStart{b: b, target: target, intent: intent, owner: meta.PersonalOwner(), thread: req.ThreadID, revision: uuid.NewString()}
	b.pending[target.ID] = start
	start.timer = time.AfterFunc(time.Minute, start.abort)
	b.signalLocked()
	return start, nil
}

func (p *terminalStart) abort() {
	if p == nil {
		return
	}
	p.b.mu.Lock()
	defer p.b.mu.Unlock()
	p.removeLocked()
}

func (p *terminalStart) removeLocked() {
	if p.b.pending[p.target.ID] == p {
		p.timer.Stop()
		delete(p.b.pending, p.target.ID)
		p.b.signalLocked()
	}
}

func (p *terminalStart) bind(turn string) error {
	if p == nil {
		return nil
	}
	p.b.mu.Lock()
	defer p.b.mu.Unlock()
	if p.b.pending[p.target.ID] != p || turn == "" {
		return ErrTerminalShareUnavailable
	}
	p.turn = turn
	p.b.signalLocked()
	return nil
}

// Called under the same lock as take, stop and the provider snapshot. Exactly
// one live admission can consume a start, even if its HTTP receipt is lost.
func (p *terminalStart) grantLocked(task terminalTask, shell *termgo.Session, keyboard bool) error {
	if p == nil || p.consumed {
		return nil
	}
	if p.b.pending[p.target.ID] != p || shell != p.target || task.thread != p.thread || task.turn != p.turn || task.project != p.intent.Project || task.owner != p.owner || p.intent.Input && !keyboard {
		return ErrTerminalShareUnavailable
	}
	p.removeLocked()
	g, err := p.b.grantLocked(task, shell, p.intent.Input, false, keyboard)
	if err != nil {
		return err
	}
	// A stop sent while connecting still targets this exact grant.
	g.revision = p.revision
	p.consumed = true
	return nil
}

func (b *terminalSharing) forgetClosedLocked() {
	for link, g := range b.recent {
		if !g.shell.IsActive() {
			delete(b.recent, link)
			b.signalLocked()
		} else if title := g.shell.GetName(); title != g.title {
			g.title = title
			b.recent[link] = g
			b.signalLocked()
		}
	}
	for id, g := range b.grants {
		if !g.shell.IsActive() || !g.task.current() {
			b.removeLocked(id)
		}
	}
	for _, p := range b.pending {
		if !p.target.IsActive() {
			p.removeLocked()
		}
	}
}
