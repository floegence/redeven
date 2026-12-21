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
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/terminal"
	"github.com/google/uuid"
)

type SharedShellHost interface {
	SharedTerminalCandidates(context.Context, *session.Meta, string) []terminal.SharedTerminalCandidate
	SharedTerminal(context.Context, *session.Meta, string, string) (*termgo.Session, bool, error)
	CreateSharedShell(context.Context, *session.Meta, string, string, string) (*termgo.Session, error)
}

// Only interactive provider surfaces may become targets of a user's sharing
// action. No task, input handle or observation is reconstructed from history.
type terminalTask struct {
	owner                 session.PersonalDataOwner
	entry                 *session.LocalEntryLease
	cloud                 *session.CloudSessionLease
	continued             *session.CloudTerminalAccess
	thread, turn, project string
	mode                  FlowerPermissionType
	input                 bool
}

type terminalGrant struct {
	control                 string
	handoff                 *terminalHandoff
	changes                 uint64
	keyboard                bool
	app                     termgo.TerminalApplicationInfo
	task                    terminalTask
	shell                   *termgo.Session
	input                   *termgo.CooperativeInput
	history                 bool
	revision, observation   string
	sequence, inputRevision uint64
	ctx                     context.Context
	cancel                  context.CancelFunc
	readCtx                 context.Context
	cancelRead              context.CancelFunc
}

type terminalSharing struct {
	holds       map[string]*terminalHandoff
	changes     map[string][]*terminalChange
	refresh     func(terminalTask, *terminalChange, *terminalHandoff)
	pausing     map[string]bool
	cancelTurn  func(string, string)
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
		changes: map[string][]*terminalChange{}, holds: map[string]*terminalHandoff{}, pausing: map[string]bool{},
		pending: map[string]*terminalStart{}, recent: map[terminalLink]terminalConversations{},
		tasks: map[string]terminalTask{}, grants: map[string]*terminalGrant{},
	}
}

func (t terminalTask) current() bool {
	if t.entry != nil {
		return t.entry.Current != nil && t.entry.Current()
	}
	if t.continued != nil {
		return t.continued.Current()
	}
	return t.cloud != nil && t.cloud.Lifetime != nil && t.cloud.Lifetime.Err() == nil
}

// Only the same admitted root and turn can use the retained terminal grant.
// A new channel may operate the UI but never replaces the submitting identity.
func (r *run) cloudTerminalAccess() *session.CloudTerminalAccess {
	if r == nil || r.host.sharing == nil || r.sessionMeta == nil || r.sessionMeta.CloudSession == nil || r.subagentDepth != 0 || r.threadID != r.host.authorityThreadID {
		return nil
	}
	_, thread, turn := r.floretCanonicalIdentity()
	if thread == "" || turn == "" || thread != r.threadID {
		return nil
	}
	b := r.host.sharing
	b.mu.Lock()
	defer b.mu.Unlock()
	task := b.tasks[thread]
	if task.continued == nil || task.cloud != r.sessionMeta.CloudSession || task.cloud.Lifetime != r.product.workspaceLifetime ||
		task.turn != turn || task.owner != r.sessionMeta.PersonalOwner() || task.mode != r.currentPermissionType() || !task.current() {
		return nil
	}
	return task.continued
}

func continuedTerminalTool(name string) bool {
	return name == floetermObserveScreen || name == floetermSendInput
}

func (r *run) cloudDetached() bool {
	return r != nil && r.product.workspaceLifetime != nil && r.product.workspaceLifetime.Err() != nil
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
		!r.toolTargetPolicy.requiresExplicitTarget() && (liveInteractivePrincipal(r.sessionMeta) || r.cloudTerminalAccess() != nil) &&
		r.sessionMeta.EndpointID == r.endpointID && developmentRequest(r.sessionMeta) == ""
}

func (b *terminalSharing) removeLocked(id string) {
	g := b.grants[id]
	if g == nil {
		return
	}
	delete(b.grants, id)
	b.signalLocked()
	g.cancel()
	if g.input != nil {
		g.input.Release()
	}
	if c := g.task.continued; c != nil {
		for _, other := range b.grants {
			if other.task == g.task {
				return
			}
		}
		c.Release()
		if b.tasks[g.task.thread] == g.task {
			task := g.task
			task.continued = nil
			b.tasks[task.thread] = task
			if !task.current() {
				b.endLocked(task)
			}
		}
	}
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
	delete(b.pausing, t.thread)
	if len(b.changes[t.thread]) > 0 {
		delete(b.changes, t.thread)
		b.signalLocked()
	}
	b.endHandoffsLocked(t)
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
	if !r.canShareTerminal() || request.ThreadID.String() != r.threadID || request.TurnID == "" || !slices.Contains(surface.PermissionSnapshot.VisibleToolNames, floetermObserveScreen) {
		return missing
	}
	task := terminalTask{entry: r.sessionMeta.LocalEntry, cloud: r.sessionMeta.CloudSession, owner: r.sessionMeta.PersonalOwner(), thread: r.threadID, turn: request.TurnID.String(), mode: surface.PermissionType, input: slices.Contains(surface.PermissionSnapshot.VisibleToolNames, floetermSendInput)}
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
	b.mu.Lock()
	defer b.mu.Unlock()
	if previous, ok := b.tasks[r.threadID]; ok {
		task.continued = previous.continued
		if previous != task {
			b.endLocked(previous)
			task.continued = nil
		}
	}
	if !task.current() {
		return missing
	}
	b.tasks[r.threadID] = task
	if err := start.grantLocked(task, target, keyboard); err != nil {
		return err
	}
	task = b.tasks[r.threadID]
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
			b.takeOnApplicationChangeLocked(g)
			_, ready, control := g.inputState()
			line := fmt.Sprintf("terminal_ref=%s input=%t history=%t control=%s handoff_sequence=%d", id, ready, g.history, control, g.changes)
			if g.changes > 0 {
				line += " User intervened. Inspect the current screen before acting. Do not assume completion or replay previous input."
			} else if start != nil && start.retry && start.target == g.shell {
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
		snapshot.Sections = append(snapshot.Sections, flruntime.ModelContextSection{Key: "shared_terminals", Title: "Shared Redeven terminals for this turn (use floeterm_observe_screen with terminal_ref)", Text: strings.Join(lines, "\n")})
	}
	return nil
}

var ErrTerminalShareUnavailable = errors.New("shared terminal unavailable for this turn or permission; do not substitute another terminal")
var errSharedUncertain = errors.New("terminal input delivery uncertain; inspect the terminal and do not replay input")

func (b *terminalSharing) grantLocked(task terminalTask, shell *termgo.Session, write, history, keyboard bool) (*terminalGrant, error) {
	if !task.current() || b.tasks[task.thread] != task || b.pending[shell.ID] != nil || b.grants[shell.ID] != nil || !shell.IsActive() || write && (!task.input || !keyboard) {
		return nil, ErrTerminalShareUnavailable
	}
	g := &terminalGrant{control: "view_only", keyboard: keyboard, app: shell.ToSessionInfo().ExecutionContext.Application, task: task, shell: shell, history: history, revision: uuid.NewString()}
	if write {
		var err error
		g.control = "granted"
		g.input, err = shell.ReserveCooperativeInput(g.app, nil)
		if err != nil {
			return nil, err
		}
	}
	g.ctx, g.cancel = context.WithCancel(context.Background())
	g.resetReadLocked()
	if task.cloud != nil && task.continued == nil && task.cloud.RetainTerminal != nil {
		access := task.cloud.RetainTerminal()
		if access != nil {
			task.continued = access
			b.tasks[task.thread] = task
			g.task = task
			context.AfterFunc(access.Lifetime, func() {
				b.mu.Lock()
				defer b.mu.Unlock()
				if b.tasks[task.thread] == task {
					b.endLocked(task)
				}
			})
		}
	}
	b.grants[g.shell.ID] = g
	b.watchInputLocked(g)
	b.rememberLocked(g)
	for _, c := range b.changes[task.thread] {
		if c.terminal == shell.ID && c.reason == sharingStopped {
			change := b.recordChangeLocked(task, shell.ID, sharedAgain)
			if b.refresh != nil {
				go b.refresh(task, change, nil)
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
	if g == nil || g.task.thread != thread || g.task.turn != turn || g.task.owner != r.sessionMeta.PersonalOwner() || !g.task.current() || g.input == nil || g.observation == "" || g.observation != anyToString(args["observation_ref"]) || b.takeOnApplicationChangeLocked(g) {
		return false
	}
	frame, ok := g.shell.LatestPresentation()
	state, ready, _ := g.inputState()
	return ok && frame.Sequence == g.sequence && ready && state.Revision == g.inputRevision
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
		grantCtx, revision = g.readCtx, g.revision
	}
	for _, h := range b.holds {
		if h.thread == thread && h.turn == turn {
			ok = false
			break
		}
	}
	b.mu.Unlock()
	if !ok || !task.current() || turn == "" || turn != task.turn || thread != r.threadID || task.owner != r.sessionMeta.PersonalOwner() || task.mode != r.currentPermissionType() || sandboxedPermission(task.mode) {
		return nil, ErrTerminalShareUnavailable
	}
	if name == floetermCreateSession {
		if !task.input || r.cloudDetached() || !liveInteractivePrincipal(r.sessionMeta) {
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
	if name == floetermObserveScreen {
		return r.observeShared(ctx, g, grantCtx, revision, args)
	}
	if name != floetermSendInput || !task.input || !writable {
		return nil, ErrTerminalShareUnavailable
	}
	intent, submit, err := sharedIntent(args)
	if err != nil {
		return nil, err
	}
	b.mu.Lock()
	if !task.current() || b.grants[id] != g || g.revision != revision || g.input == nil || g.observation == "" || g.observation != anyToString(args["observation_ref"]) {
		b.mu.Unlock()
		return nil, errors.New("no current input observation or user has control; observe again")
	}
	if b.takeOnApplicationChangeLocked(g) {
		b.mu.Unlock()
		return nil, ErrTerminalShareUnavailable
	}
	input, seq, rev := g.input, g.sequence, g.inputRevision
	g.observation = ""
	b.mu.Unlock()
	err = input.Send(ctx, seq, rev, intent, submit)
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
	var err error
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
	out := sharedScreen(p, frame, offset)
	if current, _, err := r.host.sharing.host.SharedTerminal(ctx, r.sessionMeta, g.task.project, s.ID); err != nil || current != s {
		return nil, ErrTerminalShareUnavailable
	}
	b := r.host.sharing
	b.mu.Lock()
	defer b.mu.Unlock()
	if ctx.Err() != nil || grantCtx.Err() != nil || b.grants[s.ID] != g || g.revision != revision || !g.task.current() {
		return nil, ErrTerminalShareUnavailable
	}
	out["terminal_ref"] = s.ID
	b.takeOnApplicationChangeLocked(g)
	state, ready, control := g.inputState()
	out["input"] = ready
	out["control"] = control
	out["handoff_sequence"] = g.changes
	if g.history {
		out["history_rows"] = p.Frame.History.ScreenStartOffset
	}
	if ms > 0 {
		out["wait_expired"] = expired
		out["wait_ms"] = ms
	}
	g.observation = ""
	if offset < 0 && ready && out["truncated"] != true && out["graphics_omitted"] != true {
		g.sequence = p.Sequence
		g.inputRevision = state.Revision
		g.observation = uuid.NewString()
		out["observation_ref"] = g.observation
	}
	return out, nil
}

func (b *terminalSharing) takeOnApplicationChangeLocked(g *terminalGrant) bool {
	if g.input == nil || g.app == g.shell.ToSessionInfo().ExecutionContext.Application {
		return false
	}
	g.input.Release()
	g.input = nil
	g.control = "application_changed"
	b.rotateLocked(g)
	return true
}

func (b *terminalSharing) signalLocked() {
	close(b.changed)
	b.changed = make(chan struct{})
	b.version = uuid.NewString()
}

type TerminalSharingRequest struct {
	InputRevision   uint64 `json:"input_revision"`
	Wait            string `json:"wait_id"`
	ControllerEpoch uint64 `json:"controller_epoch"`
	Generation      uint64 `json:"generation"`
	After           uint64 `json:"after_sequence,omitempty"`
	Action          string `json:"action"`
	ProjectID       string `json:"project_id"`
	Terminal        string `json:"terminal_ref"`
	Thread          string `json:"thread_id"`
	Turn            string `json:"turn_id"`
	Revision        string `json:"revision"`
}

// TerminalSharing is an authenticated user operation. Model tool input cannot
// create a grant to an existing terminal or regain a relinquished keyboard.
func (s *Service) TerminalSharing(ctx context.Context, meta *session.Meta, req TerminalSharingRequest) (any, error) {
	b := s.sharing
	if b == nil || !liveInteractivePrincipal(meta) {
		return nil, ErrTerminalShareUnavailable
	}
	// Order Pause and Resume for one thread across the intervals where Floret
	// must run outside b.mu. Stop, session exit and cancellation never queue.
	switch req.Action {
	case "take", "give", "readonly", "continue_input":
		unlock, err := s.lockThreadAdmission(ctx, threadSettingsLockKey{terminalHandoff: true, threadID: req.Thread})
		if err != nil {
			return nil, err
		}
		defer unlock()
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if !liveInteractivePrincipal(meta) {
			return nil, ErrTerminalShareUnavailable
		}
	}
	owner := meta.PersonalOwner()
	if req.Action == "extend" {
		return b.extendWait(owner, req)
	}
	if req.Action == "stop" {
		// A disappearing shell or changed foreground program must never prevent revocation.
		b.mu.Lock()
		defer b.mu.Unlock()
		if p := b.pending[req.Terminal]; p != nil && p.revision == req.Revision && p.owner == owner && p.thread == req.Thread && p.intent.Project == req.ProjectID {
			p.removeLocked()
		} else {
			g := b.grants[req.Terminal]
			if g == nil || g.revision != req.Revision || g.task.owner != owner || g.task.project != req.ProjectID || g.task.thread != req.Thread || (req.Turn != "" && g.task.turn != req.Turn) {
				return nil, ErrTerminalShareUnavailable
			}
			b.withdrawLocked(g, sharingStopped)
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
		occupied := b.grants[shell.ID] != nil || b.pending[shell.ID] != nil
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
		if req.Action == "observe" || req.Action == "control" {
			if req.Revision != "" || t.cloud != nil && t.cloud.Lifetime.Err() != nil {
				return nil, ErrTerminalShareUnavailable
			}
			_, err := b.grantLocked(t, shell, req.Action == "control", false, writable)
			if err != nil {
				return nil, err
			}
		} else {
			g := b.grants[req.Terminal]
			if g == nil || g.task != t || g.shell != shell || g.revision != req.Revision {
				return nil, ErrTerminalShareUnavailable
			}
			switch req.Action {
			case "take":
				if !writable || !g.keyboard || g.handoff != nil && g.handoff.hold == nil {
					return nil, ErrTerminalShareUnavailable
				}
				if err := s.takeLocked(g); err != nil {
					return nil, err
				}
			case "continue_input":
				if !writable {
					return nil, ErrTerminalShareUnavailable
				}
				if err := b.continueInputLocked(g, req); err != nil {
					return nil, err
				}
			case "readonly":
				if g.input != nil && g.handoff == nil {
					g.input.Release()
					g.input = nil
					g.control = "view_only"
					b.rotateLocked(g)
					break
				}
				fallthrough
			case "give":
				if !writable {
					return nil, ErrTerminalShareUnavailable
				}
				if err := b.giveLocked(g, req, req.Action == "readonly"); err != nil {
					return nil, err
				}
			default:
				return nil, ErrTerminalShareUnavailable
			}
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
		b.takeOnApplicationChangeLocked(g)
		state, _, _ := g.inputState()
		// The UI distinguishes a turn's permission from the current edit.
		// The model only receives effective availability from inputState.
		sessions[id] = map[string]any{
			"title": g.shell.GetName(), "thread_id": g.task.thread, "turn_id": g.task.turn,
			"input": g.input != nil, "control": g.control, "protected": state.Protected, "input_revision": state.Revision,
			"can_operate": g.keyboard, "can_input": g.task.input && g.keyboard,
			"revision": g.revision, "history": g.history,
		}
	}
	// Only a connected, still-authorized turn may receive a fresh grant.
	stopped := make(map[string]map[string]string)
	for thread, changes := range b.changes {
		t := b.tasks[thread]
		if t.owner != owner || t.project != project || !t.input || (t.cloud != nil && t.cloud.Lifetime.Err() != nil) {
			continue
		}
		for _, c := range changes {
			if c.reason != sharingStopped {
				continue
			}
			if stopped[c.terminal] == nil {
				stopped[c.terminal] = make(map[string]string)
			}
			stopped[c.terminal][thread] = t.turn
		}
	}
	linked := map[string]any{}
	for key, list := range b.recent {
		if key.owner != owner || key.project != project {
			continue
		}
		occupied := b.pending[key.id] != nil || b.grants[key.id] != nil
		link := map[string]any{"threads": slices.Clone(list.threads), "title": list.title, "can_operate": list.keyboard, "occupied": occupied}
		if !occupied && list.keyboard && stopped[key.id] != nil {
			link["stopped"] = stopped[key.id]
		}
		linked[key.id] = link
	}
	return map[string]any{"revision": b.version, "linked": linked, "sessions": sessions, "waits": b.waitsLocked(owner, project)}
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
