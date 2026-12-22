package ai

import (
	"context"
	"slices"
	"strings"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/floret/v7/identity"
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
	retry                  bool
}

// Navigation can outlive consent. Only sharedThread names a continuing
// share, scoped by the owner's terminalLink and this exact live instance.
// No turn keys, frames, input handles or observation references survive.
type terminalConversations struct {
	shell                  *termgo.Session
	threads                []string
	sharedThread, revision string
	allowInput             bool
	keyboard               bool
	title                  string
}

func (list *terminalConversations) share(thread string, input bool) {
	list.threads = append([]string{thread}, slices.DeleteFunc(list.threads, func(id string) bool { return id == thread })...)
	list.sharedThread, list.allowInput, list.revision = thread, input, uuid.NewString()
}

func (b *terminalSharing) rememberLocked(g *terminalGrant) {
	key := terminalLink{g.task.owner, g.task.project, g.shell.ID}
	list := b.recent[key]
	if list.shell != g.shell {
		list = terminalConversations{shell: g.shell}
	}
	list.share(g.task.thread, g.input != nil)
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
		if list.sharedThread == thread {
			list.sharedThread, list.revision = "", uuid.NewString()
		}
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

// A shell may have one Redi conversation, even between turns. Other
// conversations must explicitly transfer the share or wait for a stop.
func (b *terminalSharing) busyLocked(key terminalLink, thread string) bool {
	if b.pending[key.id] != nil || b.grants[key.id] != nil {
		return true
	}
	for k, link := range b.recent {
		if k.id == key.id && link.sharedThread != "" && (k != key || link.sharedThread != thread) {
			return true
		}
	}
	return false
}

func (b *terminalSharing) unshareLocked(key terminalLink, thread string) {
	link, ok := b.recent[key]
	if ok && link.sharedThread == thread {
		link.sharedThread, link.revision = "", uuid.NewString()
		b.recent[key] = link
		b.signalLocked()
	}
}

// Resolve candidates outside the sharing lock. A concurrent stop, transfer,
// replacement or close must win over the result of any catalog lookup.
type terminalCandidate struct {
	key      terminalLink
	revision string
	shell    *termgo.Session
	keyboard bool
}

func (b *terminalSharing) candidates(ctx context.Context, meta *session.Meta, t terminalTask, explicit *terminalStart) []terminalCandidate {
	b.mu.Lock()
	var list []terminalCandidate
	if b.tasks[t.thread] != t {
		for key, l := range b.recent {
			if key.owner == t.owner && key.project == t.project && l.sharedThread == t.thread && (explicit == nil || explicit.target != l.shell) {
				list = append(list, terminalCandidate{key: key, revision: l.revision, shell: l.shell})
			}
		}
	}
	b.mu.Unlock()
	valid := list[:0]
	for _, item := range list {
		shell, keyboard, err := b.host.SharedTerminal(ctx, meta, t.project, item.key.id)
		if err == nil && shell == item.shell {
			item.keyboard = keyboard
			valid = append(valid, item)
		}
	}
	return valid
}

func (b *terminalSharing) prepare(ctx context.Context, meta *session.Meta, req SendUserTurnRequest, mode FlowerPermissionType) (*terminalStart, error) {
	intent := *req.TerminalShare
	if !liveInteractivePrincipal(meta) || sandboxedPermission(mode) || intent.Terminal == "" || intent.Input && mode == FlowerPermissionReadonly {
		return nil, ErrTerminalShareUnavailable
	}
	target, keyboard, err := b.host.SharedTerminal(ctx, meta, intent.Project, intent.Terminal)
	if err != nil || intent.Input && !keyboard {
		return nil, ErrTerminalShareUnavailable
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.forgetClosedLocked()
	if b.busyLocked(terminalLink{meta.PersonalOwner(), intent.Project, target.ID}, req.ThreadID) {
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

// Called under the same lock as transfer, stop and the provider snapshot. Exactly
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
	for _, g := range b.grants {
		if !g.task.current() {
			b.endLocked(g.task)
		} else if !g.shell.IsActive() {
			b.withdrawLocked(g, terminalClosed)
		}
	}
	for _, p := range b.pending {
		if !p.target.IsActive() {
			p.removeLocked()
		}
	}
}

func (s *Service) validateTerminalScope(ctx context.Context, meta *session.Meta, threadID string, req SendUserTurnRequest) error {
	if share := req.TerminalShare; share != nil {
		project, _ := ProjectScope(ctx)
		_, plugin := pluginScope(ctx)
		_, side := sideSessionFromContext(ctx)
		if share.Project != project || share.Terminal == "" || side || plugin || req.AppDraftID != "" || len(req.Input.SecretAnswers) > 0 || developmentRequest(meta) != "" || s.ToolTargetPolicy().requiresExplicitTarget() {
			return ErrTerminalShareUnavailable
		}
	}
	if threadID != "" && s.projectThreads != nil {
		if scope, scoped := projectThreadScope(ctx); scoped {
			binding, found, err := s.projectThreads.Thread(ctx, meta.PersonalOwner(), threadID)
			if err != nil {
				return err
			}
			if req.TerminalShare != nil && !found {
				return ErrProjectThreadScope
			}
			if found && (scope.Owner != meta.PersonalOwner() || scope.ProjectID != binding.ProjectID || binding.Disabled || binding.Archived) {
				return ErrProjectThreadScope
			}
		}
	}
	return nil
}

// Stage live authority before Floret can request the Agent. The request key
// binds a single reservation to one Send, idle Steer or explicit Retry.
func (s *Service) stageThreadRequest(ctx context.Context, meta *session.Meta, req SendUserTurnRequest, effect *threadEffect, mode FlowerPermissionType) (*terminalStart, error) {
	var pending *terminalStart
	if req.TerminalShare != nil {
		if s.sharing == nil {
			return nil, ErrTerminalShareUnavailable
		}
		var err error
		pending, err = s.sharing.prepare(ctx, meta, req, mode)
		if err != nil {
			return nil, err
		}
	}
	key := strings.TrimSpace(req.ClientRequestID)
	if err := s.persistExecutionAuthority(ctx, meta, req.ThreadID, key, "", req.Options.PermissionType, req); err != nil {
		pending.abort()
		return nil, err
	}
	interactive, err := s.reserveInteractiveTurn(ctx, meta, req.ThreadID)
	if err != nil {
		pending.abort()
		return nil, err
	}
	s.floretEffects.put(identity.ThreadID(req.ThreadID), key, floretEffectRequest{
		userMessage: !req.automationInternal && req.AppDraftID == "" && req.Input.StructuredResponse == nil,
		interactive: interactive, meta: *meta, req: req, effect: effect, terminal: pending,
	})
	return pending, nil
}
