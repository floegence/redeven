package ai

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/toolnames"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/terminal"
	"github.com/google/uuid"
)

type SharedShellHost interface {
	SharedTerminalCandidates(context.Context, *session.Meta, string) []terminal.SharedTerminalCandidate
	SharedTerminal(context.Context, *session.Meta, string, string) (*termgo.Session, bool, error)
	CreateSharedShell(context.Context, *session.Meta, string, string, string) (*termgo.Session, error)
}

// Only a live interactive surface can activate a conversation share.
// No task, input handle or observation is reconstructed from history.
type terminalTask struct {
	owner                 session.PersonalDataOwner
	entry                 *session.LocalEntryLease
	cloud                 *session.CloudSessionLease
	thread, turn, project string
	mode                  FlowerPermissionType
	input                 bool
}

type terminalGrant struct {
	page                  *screenRead
	keyboard              bool
	task                  terminalTask
	shell                 *termgo.Session
	input                 *termgo.InputReservation
	history               bool
	revision, observation string
	sequence              uint64
	ctx                   context.Context
	cancel                context.CancelFunc
}

type terminalSharing struct {
	changes     map[string][]*terminalChange
	refresh     func(terminalTask, *terminalChange)
	unsubscribe func()
	pending     map[string]*terminalStart
	recent      map[terminalLink]terminalConversations
	changed     chan struct{}
	version     string
	mu          sync.Mutex
	host        SharedShellHost
	tasks       map[string]terminalTask
	grants      map[string]*terminalGrant
}

func newTerminalSharing(host SharedShellHost) *terminalSharing {
	if host == nil {
		return nil
	}
	return &terminalSharing{
		host: host, changed: make(chan struct{}), version: uuid.NewString(),
		changes: map[string][]*terminalChange{},
		pending: map[string]*terminalStart{}, recent: map[terminalLink]terminalConversations{},
		tasks: map[string]terminalTask{}, grants: map[string]*terminalGrant{},
	}
}

func (t terminalTask) current() bool {
	if t.entry != nil {
		return t.entry.Current != nil && t.entry.Current()
	}
	return t.cloud != nil && t.cloud.Lifetime != nil && t.cloud.Lifetime.Err() == nil
}

func liveInteractivePrincipal(meta *session.Meta) bool {
	if meta == nil || !meta.CanRead || !session.AllowsProcessLaunch(meta) || meta.PersonalOwner().User == "" || meta.NamespacePublicID == "" || meta.FloeApp != "com.floegence.redeven.agent" || meta.RestoredPersonalOwner != nil {
		return false
	}
	if meta.LocalAppSession || meta.ChannelID == "local-ui" {
		return meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current()
	}
	return meta.CloudSession != nil && meta.CloudSession.Lifetime != nil && meta.CloudSession.Lifetime.Err() == nil
}

func (r *run) canShareTerminal() bool {
	return r != nil && r.host.sharing != nil && r.threadID != "" && r.threadID == r.host.authorityThreadID &&
		r.subagentDepth == 0 && !r.noUserInteraction && !r.isolatedAutomation && r.pluginFlower == nil &&
		!r.toolTargetPolicy.requiresExplicitTarget() && liveInteractivePrincipal(r.sessionMeta) &&
		r.sessionMeta.EndpointID == r.endpointID && developmentRequest(r.sessionMeta) == ""
}

func (b *terminalSharing) removeLocked(id string) {
	g := b.grants[id]
	if g == nil {
		return
	}
	delete(b.grants, id)
	g.page = nil
	g.observation = ""
	b.signalLocked()
	g.cancel()
	if g.input != nil {
		g.input.Release()
	}
}

// An input response can continue a task, but cannot recreate a terminal
// grant from the original share intent. A revoked shell stays revoked.
func (b *terminalSharing) ownsTerminalTask(request flruntime.AgentRequest, meta *session.Meta) bool {
	if b == nil || request.InteractionID == "" || !liveInteractivePrincipal(meta) {
		return false
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	task, ok := b.tasks[request.ThreadID.String()]
	return ok && task.turn == request.TurnID.String() && task.owner == meta.PersonalOwner() && task.entry == meta.LocalEntry && task.cloud == meta.CloudSession && task.current()
}

func (b *terminalSharing) release(thread, turn string) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if thread == "" && turn == "" {
		clear(b.recent)
	}
	for _, p := range b.pending {
		if (thread == "" || p.thread == thread) && (turn == "" || p.turn == turn) {
			p.removeLocked()
		}
	}
	for id, t := range b.tasks {
		if (thread == "" || thread == id) && (turn == "" || turn == t.turn) {
			b.endLocked(t)
		}
	}
}

func (b *terminalSharing) endLocked(t terminalTask) {
	delete(b.tasks, t.thread)
	delete(b.changes, t.thread)
	b.signalLocked()
	for id, g := range b.grants {
		if g.task == t {
			b.removeLocked(id)
		}
	}
}

func (r *run) shareContext(ctx context.Context, request flruntime.ToolSurfaceRequest, surface runToolSurface, snapshot *flruntime.ModelContextSnapshot) (failure error) {
	start := r.terminalStart
	var missing error
	var target *termgo.Session
	var keyboard bool
	if start != nil {
		defer func() {
			if failure != nil {
				start.abort()
			}
		}()
		start.b.mu.Lock()
		consumed := start.consumed
		start.b.mu.Unlock()
		if !consumed {
			missing = ErrTerminalShareUnavailable
			target, keyboard, _ = start.b.host.SharedTerminal(ctx, r.sessionMeta, start.intent.Project, start.intent.Terminal)
		}
	}
	if !r.canShareTerminal() || request.ThreadID.String() != r.threadID || request.TurnID == "" || !slices.Contains(surface.PermissionSnapshot.VisibleToolNames, toolnames.SharedTerminalObserveScreen) {
		return missing
	}
	task := terminalTask{entry: r.sessionMeta.LocalEntry, cloud: r.sessionMeta.CloudSession, owner: r.sessionMeta.PersonalOwner(), thread: r.threadID, turn: request.TurnID.String(), mode: surface.PermissionType, input: slices.Contains(surface.PermissionSnapshot.VisibleToolNames, toolnames.SharedTerminalSendInput)}
	if sandboxedPermission(task.mode) {
		return missing
	}
	if work, err := r.resolveFlowerWork(ctx); err != nil {
		return missing
	} else if work != nil {
		if work.Binding.Kind != "project.role" {
			return missing
		}
		task.project = work.Binding.Scope
	}
	b := r.host.sharing
	var candidates []terminalCandidate
	if r.followTerminalShares {
		candidates = b.candidates(ctx, r.sessionMeta, task, start)
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if previous, ok := b.tasks[r.threadID]; ok && previous != task {
		b.endLocked(previous)
	}
	if !task.current() {
		return missing
	}
	fresh := b.tasks[r.threadID] != task
	b.tasks[r.threadID] = task
	if fresh {
		b.signalLocked()
	}
	if err := start.grantLocked(task, target, keyboard); err != nil {
		return err
	}
	if fresh && ctx.Err() == nil {
		for _, item := range candidates {
			link := b.recent[item.key]
			if link.sharedThread != task.thread || link.revision != item.revision || link.shell != item.shell {
				continue
			}
			// A turn may narrow the standing permission. It can never widen it
			// or carry the creating turn's history or input reference forward.
			if _, err := b.activateLocked(task, item.shell, link.allowInput && task.input && item.keyboard, false, item.keyboard); err != nil {
				// The catalog reports an unavailable share for this turn. Other
				// shells and unrelated tools remain usable.
				continue
			}
		}
	}
	var lines []string
	for id, g := range b.grants {
		if g.task == task {
			if !g.shell.IsActive() {
				b.withdrawLocked(g, terminalClosed)
				if missing != nil {
					return missing
				}
				continue
			}
			line := fmt.Sprintf("terminal_ref=%s input=%t history=%t", id, g.input != nil, g.history)
			if start != nil && start.retry && start.target == g.shell {
				line += " Shared again for this retry. Observe the current screen before acting. Do not replay previous input."
			}
			lines = append(lines, line)
		}
	}
	if changes := b.changes[task.thread]; len(changes) > 0 {
		facts := make([]string, 0, len(changes))
		for _, change := range changes {
			change.seen = true
			facts = append(facts, "terminal_ref="+change.terminal+" status="+change.reason)
		}
		snapshot.Sections = append(snapshot.Sections, flruntime.ModelContextSection{Key: "terminal_changes", Title: "Terminal changes this turn. closed: session ended. sharing_stopped: access revoked. shared_again: use the current grant and observe afresh. Command outcomes are not implied. Reassess without replaying input or substituting a target.", Text: strings.Join(facts, "\n")})
	}
	if len(lines) > 0 {
		sort.Strings(lines)
		snapshot.Sections = append(snapshot.Sections, flruntime.ModelContextSection{Key: "shared_terminals", Title: "Shared Redeven terminals for this turn (use shared_terminal_observe_screen with terminal_ref). Observe afresh before input. Never reuse an earlier observation or replay an earlier command.", Text: strings.Join(lines, "\n")})
	}
	return nil
}

var ErrTerminalShareUnavailable = errors.New("shared terminal unavailable for this turn or permission; do not substitute another terminal")
var errSharedUncertain = errors.New("terminal input delivery uncertain; inspect the terminal and do not replay input")

func (b *terminalSharing) grantLocked(task terminalTask, shell *termgo.Session, write, history, keyboard bool) (*terminalGrant, error) {
	g, err := b.activateLocked(task, shell, write, history, keyboard)
	if err == nil {
		b.rememberLocked(g)
	}
	return g, err
}

func (b *terminalSharing) activateLocked(task terminalTask, shell *termgo.Session, write, history, keyboard bool) (*terminalGrant, error) {
	if !task.current() || b.tasks[task.thread] != task || b.busyLocked(terminalLink{task.owner, task.project, shell.ID}, task.thread) || !shell.IsActive() || write && (!task.input || !keyboard) {
		return nil, ErrTerminalShareUnavailable
	}
	g := &terminalGrant{keyboard: keyboard, task: task, shell: shell, history: history, revision: uuid.NewString()}
	if write {
		var err error
		g.input, err = shell.ShareInput()
		if err != nil {
			return nil, err
		}
	}
	g.ctx, g.cancel = context.WithCancel(context.Background())
	b.grants[g.shell.ID] = g
	for _, c := range b.changes[task.thread] {
		if c.terminal == shell.ID && c.reason == sharingStopped {
			change := b.recordChangeLocked(task, shell.ID, sharedAgain)
			if b.refresh != nil {
				go b.refresh(task, change)
			}
			break
		}
	}
	b.signalLocked()
	return g, nil
}

func (r *run) currentTerminalInput(thread, turn string, args map[string]any) bool {
	b := r.host.sharing
	if b == nil || r.sessionMeta == nil {
		return false
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	g := b.grants[anyToString(args["terminal_ref"])]
	if g == nil || g.task.thread != thread || g.task.turn != turn || g.task.owner != r.sessionMeta.PersonalOwner() || !g.task.current() || g.input == nil || g.observation == "" || g.observation != anyToString(args["observation_ref"]) {
		return false
	}
	return g.shell.IsActive()
}

func (r *run) execSharedTerminal(ctx context.Context, name string, args map[string]any) (any, error) {
	if !r.canShareTerminal() {
		return nil, ErrTerminalShareUnavailable
	}
	_, thread, turn := r.floretCanonicalIdentity()
	b := r.host.sharing
	b.mu.Lock()
	task, ok := b.tasks[thread]
	id := anyToString(args["terminal_ref"])
	g := b.grants[id]
	var grantCtx context.Context
	var revision string
	if g != nil && g.task == task {
		grantCtx, revision = g.ctx, g.revision
	}
	b.mu.Unlock()
	if !ok || !task.current() || turn == "" || turn != task.turn || thread != r.threadID || task.owner != r.sessionMeta.PersonalOwner() || task.mode != r.currentPermissionType() || sandboxedPermission(task.mode) {
		return nil, ErrTerminalShareUnavailable
	}
	if name == toolnames.SharedTerminalCreate {
		if !task.input || !liveInteractivePrincipal(r.sessionMeta) {
			return nil, ErrTerminalShareUnavailable
		}
		title := strings.TrimSpace(anyToString(args["title"]))
		if strings.IndexFunc(title, unicode.IsControl) >= 0 {
			return nil, errors.New("invalid title")
		}
		if title == "" {
			title = "Redi"
		}
		cwd := strings.TrimSpace(anyToString(args["cwd"]))
		if !filepath.IsAbs(cwd) {
			cwd = filepath.Join(r.workingDir, cwd)
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		shell, err := b.host.CreateSharedShell(ctx, r.sessionMeta, task.project, title, cwd)
		if err != nil {
			return nil, err
		}
		b.mu.Lock()
		defer b.mu.Unlock()
		out := map[string]any{"terminal_ref": shell.ID, "created": true, "input": false}
		if ctx.Err() == nil {
			if _, err = b.grantLocked(task, shell, true, true, true); err == nil {
				out["input"] = true
			}
		}
		return out, nil
	}
	if grantCtx == nil {
		return nil, ErrTerminalShareUnavailable
	}
	shell, writable, err := b.host.SharedTerminal(ctx, r.sessionMeta, task.project, id)
	if err != nil || shell != g.shell {
		return nil, ErrTerminalShareUnavailable
	}
	if name == toolnames.SharedTerminalObserveScreen {
		return r.observeShared(ctx, g, grantCtx, revision, args)
	}
	if name != toolnames.SharedTerminalSendInput || !task.input || !writable {
		return nil, ErrTerminalShareUnavailable
	}
	intent, submit, err := sharedIntent(args)
	if err != nil {
		return nil, err
	}
	b.mu.Lock()
	if !task.current() || b.grants[id] != g || g.revision != revision || g.input == nil || g.observation == "" || g.observation != anyToString(args["observation_ref"]) {
		b.mu.Unlock()
		return nil, errors.New("no current input observation; observe again")
	}
	input, seq := g.input, g.sequence
	g.observation = ""
	b.mu.Unlock()
	err = input.Send(ctx, seq, intent, submit)
	if errors.Is(err, termgo.ErrInputUncertain) {
		return nil, errSharedUncertain
	}
	if err != nil {
		return nil, err
	}
	return map[string]any{"terminal_ref": id, "delivered_to_pty": true, "observed_sequence": seq}, nil
}

func (r *run) observeShared(ctx context.Context, g *terminalGrant, grantCtx context.Context, revision string, args map[string]any) (any, error) {
	after, ms := readInt64Field(args, "after_sequence"), readInt64Field(args, "wait_ms")
	if after < 0 || ms < 0 || ms > 60000 || ms > 0 && after == 0 {
		return nil, errors.New("wait_ms requires a positive after_sequence and must be at most 60000")
	}
	s := g.shell
	var p termgo.SemanticPresentation
	b := r.host.sharing
	b.mu.Lock()
	page, window, err := g.detailLocked(args)
	b.mu.Unlock()
	if err != nil {
		return nil, err
	}
	if page != nil {
		p = page.presentation
	}
	expired := false
	if ms > 0 {
		wait, cancel := context.WithTimeout(ctx, time.Duration(ms)*time.Millisecond)
		defer cancel()
		stop := context.AfterFunc(grantCtx, cancel)
		defer stop()
		p, err = s.WaitPresentation(wait, uint64(after))
		expired = errors.Is(err, context.DeadlineExceeded) && ctx.Err() == nil
		if err != nil && !expired {
			return nil, ErrTerminalShareUnavailable
		}
	}
	if p.Sequence == 0 {
		var ok bool
		p, ok = s.LatestPresentation()
		if !ok {
			return nil, ErrTerminalShareUnavailable
		}
	}
	offset := -1
	frame := p.Frame
	if _, has := args["history_offset"]; has {
		offset = int(readInt64Field(args, "history_offset"))
		if !g.history || offset < 0 || offset >= frame.History.ScreenStartOffset {
			return nil, errors.New("history is not shared or offset outside retained scrollback")
		}
		frame, err = s.HistoryRows(p.Sequence, offset, min(64, frame.History.ScreenStartOffset-offset))
		if err != nil {
			return nil, err
		}
	}
	out := projectScreen(p, frame, offset, window)
	shell, writable, err := b.host.SharedTerminal(ctx, r.sessionMeta, g.task.project, s.ID)
	if err != nil || shell != s {
		return nil, ErrTerminalShareUnavailable
	}
	current := true
	if page != nil {
		latest, ok := s.LatestPresentation()
		current = ok && latest.Sequence == p.Sequence
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if page != nil && g.page != page {
		return nil, errors.New("screen_ref expired; observe the live screen again")
	}
	if ctx.Err() != nil || grantCtx.Err() != nil || b.grants[s.ID] != g || g.revision != revision || !g.task.current() {
		return nil, ErrTerminalShareUnavailable
	}
	out["terminal_ref"] = s.ID
	writable = writable && g.input != nil
	out["input"] = writable
	if g.history {
		out["history_rows"] = p.Frame.History.ScreenStartOffset
	}
	if ms > 0 {
		out["wait_expired"] = expired
		out["wait_ms"] = ms
	}
	g.finishObservationLocked(out, p, page, current, writable)
	return out, nil
}

func (b *terminalSharing) signalLocked() {
	close(b.changed)
	b.changed = make(chan struct{})
	b.version = uuid.NewString()
}

type TerminalSharingRequest struct {
	After     uint64 `json:"after_sequence,omitempty"`
	Action    string `json:"action"`
	ProjectID string `json:"project_id"`
	Terminal  string `json:"terminal_ref"`
	Thread    string `json:"thread_id"`
	Turn      string `json:"turn_id"`
	Revision  string `json:"revision"`
}

// TerminalSharing is an authenticated user operation. Model tool input cannot
// create a grant to an existing terminal.
func (s *Service) TerminalSharing(ctx context.Context, meta *session.Meta, req TerminalSharingRequest) (any, error) {
	b := s.sharing
	if b == nil || !liveInteractivePrincipal(meta) {
		return nil, ErrTerminalShareUnavailable
	}
	owner := meta.PersonalOwner()
	if req.Action == "stop" {
		// A disappearing shell or changed foreground program must never prevent revocation.
		b.mu.Lock()
		defer b.mu.Unlock()
		key := terminalLink{owner, req.ProjectID, req.Terminal}
		link := b.recent[key]
		// A Stop from the idle view may race with a new turn. Honor it only
		// for this exact relationship, never for a later explicit share.
		if req.Turn == "" && req.Revision != "" && link.revision == req.Revision && link.sharedThread == req.Thread && req.Thread != "" {
			b.unshareLocked(key, req.Thread)
			if g := b.grants[req.Terminal]; g != nil && g.shell == link.shell && g.task.thread == req.Thread && g.task.owner == owner && g.task.project == req.ProjectID {
				b.withdrawLocked(g, sharingStopped)
			}
			if p := b.pending[req.Terminal]; p != nil && p.target == link.shell && p.owner == owner && p.thread == req.Thread && p.intent.Project == req.ProjectID {
				p.removeLocked()
			}
		} else if p := b.pending[req.Terminal]; p != nil && p.revision == req.Revision && p.owner == owner && p.thread == req.Thread && p.intent.Project == req.ProjectID {
			p.removeLocked()
			b.unshareLocked(key, req.Thread)
		} else {
			g := b.grants[req.Terminal]
			if g == nil || g.revision != req.Revision || g.task.owner != owner || g.task.project != req.ProjectID || g.task.thread != req.Thread || (req.Turn != "" && g.task.turn != req.Turn) {
				return nil, ErrTerminalShareUnavailable
			}
			b.withdrawLocked(g, sharingStopped)
		}
		return b.snapshotLocked(owner, req.ProjectID), nil
	}
	if req.Action == "share" || req.Action == "transfer" {
		// Explicit consent in the status panel can only target a previously
		// linked conversation. No active grant or pending send can be displaced.
		shell, keyboard, err := b.host.SharedTerminal(ctx, meta, req.ProjectID, req.Terminal)
		if err != nil || !keyboard {
			return nil, ErrTerminalShareUnavailable
		}
		b.mu.Lock()
		defer b.mu.Unlock()
		b.forgetClosedLocked()
		key := terminalLink{owner, req.ProjectID, req.Terminal}
		link := b.recent[key]
		if link.shell != shell || req.Revision == "" || link.revision != req.Revision || req.Thread == "" || !slices.Contains(link.threads, req.Thread) ||
			(req.Action == "transfer") != (link.sharedThread != "") || link.sharedThread == req.Thread || b.busyLocked(key, link.sharedThread) || ctx.Err() != nil || !liveInteractivePrincipal(meta) {
			return nil, ErrTerminalShareUnavailable
		}
		if t, active := b.tasks[req.Thread]; active && t.owner == owner && t.project == req.ProjectID {
			if t.turn != req.Turn || !t.input || !t.current() {
				return nil, ErrTerminalShareUnavailable
			}
			// Roll back the old association if the live grant cannot be issued.
			previous := link
			link.sharedThread = ""
			b.recent[key] = link
			if _, err := b.grantLocked(t, shell, true, false, keyboard); err != nil {
				b.recent[key] = previous
				return nil, err
			}
		} else {
			if req.Turn != "" {
				return nil, ErrTerminalShareUnavailable
			}
			link.share(req.Thread, true)
			b.recent[key] = link
			b.signalLocked()
		}
		return b.snapshotLocked(owner, req.ProjectID), nil
	}
	if req.Action == "screen" || req.Action == "linked_screen" {
		return b.preview(ctx, meta, req)
	}
	if req.Action == "inspect" {
		shell, keyboard, err := b.host.SharedTerminal(ctx, meta, req.ProjectID, req.Terminal)
		if err != nil {
			return nil, ErrTerminalShareUnavailable
		}
		b.mu.Lock()
		b.forgetClosedLocked()
		link := b.recent[terminalLink{owner, req.ProjectID, shell.ID}]
		thread, title := "", ""
		if link.shell == shell && len(link.threads) > 0 {
			thread = link.threads[0]
		}
		occupied := b.busyLocked(terminalLink{owner, req.ProjectID, shell.ID}, thread)
		b.mu.Unlock()
		// A navigation hint is never a source of authority or conversation content.
		if reader, ok := s.threadRuntime.(flruntime.ThreadSummaryReader); ok && thread != "" {
			if summary, e := reader.Summary(ctx, identity.ThreadID(thread)); e == nil && liveInteractivePrincipal(meta) {
				title = summary.Title
			} else {
				thread = ""
			}
		} else {
			thread = ""
		}
		return map[string]any{"can_input": keyboard, "thread_id": thread, "title": title, "occupied": occupied}, nil
	}
	if req.Action == "watch" {
		b.mu.Lock()
		version, changed := b.version, b.changed
		b.mu.Unlock()
		if req.Revision == version {
			timer := time.NewTimer(20 * time.Second)
			defer timer.Stop()
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-timer.C:
			case <-changed:
			}
		}
		if !liveInteractivePrincipal(meta) {
			return nil, ErrTerminalShareUnavailable
		}
	} else if req.Action == "choices" {
		reader, ok := s.threadRuntime.(flruntime.ThreadSummaryReader)
		if !ok {
			return nil, ErrTerminalShareUnavailable
		}
		var tasks []terminalTask
		b.mu.Lock()
		for _, t := range b.tasks {
			if t.owner == owner && t.project == req.ProjectID && t.current() && (t.cloud == nil || t.cloud.Lifetime.Err() == nil) {
				tasks = append(tasks, t)
			}
		}
		b.mu.Unlock()
		sort.Slice(tasks, func(i, j int) bool { return tasks[i].thread < tasks[j].thread })
		out := []map[string]any{}
		for _, t := range tasks {
			sum, err := reader.Summary(ctx, identity.ThreadID(t.thread))
			if err == nil && sum.TurnID.String() == t.turn && sum.Activity != flruntime.ThreadActivityIdle && sum.Cancellation == nil {
				out = append(out, map[string]any{"thread_id": t.thread, "turn_id": t.turn, "title": sum.Title, "can_input": t.input})
			}
		}
		return out, nil
	} else {
		shell, writable, err := b.host.SharedTerminal(ctx, meta, req.ProjectID, req.Terminal)
		if err != nil {
			return nil, err
		}
		b.mu.Lock()
		defer b.mu.Unlock()
		t, ok := b.tasks[req.Thread]
		if !ok || !t.current() || t.owner != owner || t.project != req.ProjectID || t.turn != req.Turn || ctx.Err() != nil {
			return nil, ErrTerminalShareUnavailable
		}
		if (req.Action != "control" && req.Action != "observe") || req.Revision != "" || t.cloud != nil && t.cloud.Lifetime.Err() != nil {
			return nil, ErrTerminalShareUnavailable
		}
		if _, err := b.grantLocked(t, shell, req.Action == "control", false, writable); err != nil {
			return nil, err
		}
		return b.snapshotLocked(owner, req.ProjectID), nil
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.snapshotLocked(owner, req.ProjectID), nil
}

func (b *terminalSharing) snapshotLocked(owner session.PersonalDataOwner, project string) any {
	for _, task := range b.tasks {
		if !task.current() {
			b.endLocked(task)
		}
	}
	b.forgetClosedLocked()
	sessions := map[string]any{}
	for id, p := range b.pending {
		if p.owner == owner && p.intent.Project == project {
			sessions[id] = map[string]any{"thread_id": p.thread, "turn_id": p.turn, "revision": p.revision, "pending": true}
		}
	}
	for id, g := range b.grants {
		if g.task.owner != owner || g.task.project != project {
			continue
		}
		if !g.shell.IsActive() {
			b.withdrawLocked(g, terminalClosed)
			continue
		}
		sessions[id] = map[string]any{
			"title": g.shell.GetName(), "thread_id": g.task.thread, "turn_id": g.task.turn,
			"input":       g.input != nil,
			"can_operate": g.keyboard, "can_input": g.task.input && g.keyboard,
			"revision": g.revision, "history": g.history,
		}
	}
	linked := map[string]any{}
	for key, list := range b.recent {
		if key.owner != owner || key.project != project {
			continue
		}
		occupied := b.busyLocked(key, list.sharedThread)
		link := map[string]any{"threads": slices.Clone(list.threads), "title": list.title, "can_operate": list.keyboard, "occupied": occupied,
			"shared_thread": list.sharedThread, "revision": list.revision}
		if t, active := b.tasks[list.sharedThread]; !occupied && active && t.owner == owner && t.project == project {
			link["unavailable"] = true
		}
		if !occupied && list.keyboard {
			stopped := map[string]string{}
			for _, thread := range list.threads {
				if t, ok := b.tasks[thread]; ok && t.owner == owner && t.project == project && t.input && t.current() && thread != list.sharedThread {
					stopped[thread] = t.turn
				}
			}
			if len(stopped) > 0 {
				link["stopped"] = stopped
			}
		}
		linked[key.id] = link
	}
	return map[string]any{"revision": b.version, "linked": linked, "sessions": sessions}
}

// preview returns a Floeterm wire frame to the user without attaching another
// viewport, negotiating geometry, or issuing a model input reference.
func (b *terminalSharing) preview(ctx context.Context, meta *session.Meta, req TerminalSharingRequest) (string, error) {
	shell, _, err := b.host.SharedTerminal(ctx, meta, req.ProjectID, req.Terminal)
	if err != nil {
		return "", ErrTerminalShareUnavailable
	}
	b.mu.Lock()
	g := b.grants[req.Terminal]
	// A user may revisit an idle shell through its live catalog entry. Never
	// downgrade a stale grant request to this path or cross an active grant.
	valid := func() bool {
		if req.Action == "linked_screen" {
			link := b.recent[terminalLink{meta.PersonalOwner(), req.ProjectID, req.Terminal}]
			return req.Revision == "" && req.Turn == "" && b.grants[req.Terminal] == nil && b.pending[req.Terminal] == nil && link.shell == shell && slices.Contains(link.threads, req.Thread)
		}
		return g != nil && b.grants[req.Terminal] == g && g.shell == shell && g.revision == req.Revision && g.task.owner == meta.PersonalOwner() && g.task.thread == req.Thread && g.task.turn == req.Turn && g.task.project == req.ProjectID && g.task.current()
	}
	if !valid() {
		b.mu.Unlock()
		return "", ErrTerminalShareUnavailable
	}
	lifetime := ctx
	if g != nil {
		lifetime = g.ctx
	}
	b.mu.Unlock()
	wait, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	stop := context.AfterFunc(lifetime, cancel)
	defer stop()
	frame, err := shell.WaitPresentation(wait, req.After)
	if errors.Is(err, context.DeadlineExceeded) && ctx.Err() == nil {
		return "", nil
	}
	if err != nil {
		return "", ErrTerminalShareUnavailable
	}
	encoded, err := shell.EncodeSemanticPresentation(frame)
	if err != nil {
		return "", err
	}
	current, _, err := b.host.SharedTerminal(ctx, meta, req.ProjectID, req.Terminal)
	b.mu.Lock()
	defer b.mu.Unlock()
	if err != nil || ctx.Err() != nil || current != shell || !liveInteractivePrincipal(meta) || lifetime.Err() != nil || !valid() {
		return "", ErrTerminalShareUnavailable
	}
	return string(encoded), nil
}
