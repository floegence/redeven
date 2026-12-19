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
	"github.com/google/uuid"
)

type SharedShellHost interface {
	SharedShell(context.Context, *session.Meta, string, string) (*termgo.Session, error)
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
	changed chan struct{}
	version string
	mu      sync.Mutex
	host    SharedShellHost
	tasks   map[string]terminalTask
	grants  map[string]*terminalGrant
}

func newTerminalSharing(host SharedShellHost) *terminalSharing {
	if host == nil {
		return nil
	}
	return &terminalSharing{changed: make(chan struct{}), version: uuid.NewString(), host: host, tasks: map[string]terminalTask{}, grants: map[string]*terminalGrant{}}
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

func terminalPrincipal(meta *session.Meta) bool {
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
		!r.toolTargetPolicy.requiresExplicitTarget() && (terminalPrincipal(r.sessionMeta) || r.cloudTerminalAccess() != nil) &&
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
	g.input.Release()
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
		}
	}
}

func (b *terminalSharing) release(thread, turn string) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	for id, t := range b.tasks {
		if (thread == "" || thread == id) && (turn == "" || turn == t.turn) {
			b.endLocked(t)
		}
	}
}

func (b *terminalSharing) endLocked(t terminalTask) {
	delete(b.tasks, t.thread)
	for id, g := range b.grants {
		if g.task == t {
			b.removeLocked(id)
		}
	}
}

func (r *run) shareContext(ctx context.Context, request flruntime.ToolSurfaceRequest, surface runToolSurface, snapshot *flruntime.ModelContextSnapshot) {
	if !r.canShareTerminal() || request.ThreadID.String() != r.threadID || request.TurnID == "" || !slices.Contains(surface.PermissionSnapshot.VisibleToolNames, floetermObserveScreen) {
		return
	}
	task := terminalTask{entry: r.sessionMeta.LocalEntry, cloud: r.sessionMeta.CloudSession, owner: r.sessionMeta.PersonalOwner(), thread: r.threadID, turn: request.TurnID.String(), mode: surface.PermissionType, input: slices.Contains(surface.PermissionSnapshot.VisibleToolNames, floetermSendInput)}
	if sandboxedPermission(task.mode) {
		return
	}
	if work, err := r.resolveFlowerWork(ctx); err != nil {
		return
	} else if work != nil {
		if work.Binding.Kind != "project.role" {
			return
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
		return
	}
	b.tasks[r.threadID] = task
	var lines []string
	for id, g := range b.grants {
		if g.task == task {
			if !g.shell.IsActive() {
				b.removeLocked(id)
				continue
			}
			lines = append(lines, fmt.Sprintf("terminal_ref=%s input=%t history=%t", id, g.input != nil, g.history))
		}
	}
	if len(lines) > 0 {
		sort.Strings(lines)
		snapshot.Sections = append(snapshot.Sections, flruntime.ModelContextSection{Key: "shared_terminals", Title: "Shared Redeven terminals for this turn (use floeterm_observe_screen with terminal_ref)", Text: strings.Join(lines, "\n")})
	}
}

var errShareUnavailable = errors.New("shared terminal unavailable for this turn or permission; do not substitute another terminal")
var errSharedUncertain = errors.New("terminal input delivery uncertain; inspect the terminal and do not replay input")

func (b *terminalSharing) grantLocked(task terminalTask, shell *termgo.Session, write, history bool) (*terminalGrant, error) {
	if !task.current() || b.tasks[task.thread] != task || b.grants[shell.ID] != nil || !shell.IsActive() || write && !task.input {
		return nil, errShareUnavailable
	}
	g := &terminalGrant{task: task, shell: shell, history: history, revision: uuid.NewString()}
	if write {
		var err error
		g.input, err = shell.ReserveInput()
		if err != nil {
			return nil, err
		}
	}
	g.ctx, g.cancel = context.WithCancel(context.Background())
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
	b.grants[shell.ID] = g
	b.signalLocked()
	return g, nil
}

func (r *run) execSharedTerminal(ctx context.Context, name string, args map[string]any) (any, error) {
	if !r.canShareTerminal() {
		return nil, errShareUnavailable
	}
	_, thread, turn := r.floretCanonicalIdentity()
	b := r.host.sharing
	b.mu.Lock()
	task, ok := b.tasks[thread]
	b.mu.Unlock()
	if !ok || !task.current() || turn == "" || turn != task.turn || thread != r.threadID || task.owner != r.sessionMeta.PersonalOwner() || task.mode != r.currentPermissionType() || sandboxedPermission(task.mode) {
		return nil, errShareUnavailable
	}
	if name == floetermCreateSession {
		if !task.input || r.cloudDetached() || !terminalPrincipal(r.sessionMeta) {
			return nil, errShareUnavailable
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
			if _, err = b.grantLocked(task, shell, true, true); err == nil {
				out["input"] = true
			}
		}
		return out, nil
	}
	id := anyToString(args["terminal_ref"])
	b.mu.Lock()
	g := b.grants[id]
	if g == nil || g.task != task {
		b.mu.Unlock()
		return nil, errShareUnavailable
	}
	revision := g.revision
	grantCtx := g.ctx
	b.mu.Unlock()
	shell, err := b.host.SharedShell(ctx, r.sessionMeta, task.project, id)
	if err != nil || shell != g.shell {
		return nil, errShareUnavailable
	}
	if name == floetermObserveScreen {
		return r.observeShared(ctx, g, grantCtx, revision, args)
	}
	if name != floetermSendInput || !task.input {
		return nil, errShareUnavailable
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
			return nil, errShareUnavailable
		}
	}
	if p.Sequence == 0 {
		var ok bool
		p, ok = s.LatestPresentation()
		if !ok {
			return nil, errShareUnavailable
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
	if current, err := r.host.sharing.host.SharedShell(ctx, r.sessionMeta, g.task.project, s.ID); err != nil || current != s {
		return nil, errShareUnavailable
	}
	b := r.host.sharing
	b.mu.Lock()
	defer b.mu.Unlock()
	if ctx.Err() != nil || b.grants[s.ID] != g || g.revision != revision || !g.task.current() {
		return nil, errShareUnavailable
	}
	out["terminal_ref"] = s.ID
	out["input"] = g.input != nil
	if g.history {
		out["history_rows"] = p.Frame.History.ScreenStartOffset
	}
	if ms > 0 {
		out["wait_expired"] = expired
		out["wait_ms"] = ms
	}
	g.observation = ""
	if offset < 0 && g.input != nil && out["truncated"] != true && out["graphics_omitted"] != true {
		g.sequence = p.Sequence
		g.observation = uuid.NewString()
		out["observation_ref"] = g.observation
	}
	return out, nil
}

func (b *terminalSharing) signalLocked() {
	close(b.changed)
	b.changed = make(chan struct{})
	b.version = uuid.NewString()
}

type TerminalSharingRequest struct {
	Action    string `json:"action"`
	ProjectID string `json:"project_id"`
	Terminal  string `json:"terminal_ref"`
	Thread    string `json:"thread_id"`
	Turn      string `json:"turn_id"`
	Revision  string `json:"revision"`
}

// TerminalSharing is an authenticated user operation. Model tool input cannot
// create a grant to an existing terminal or regain a relinquished keyboard.
func (s *Service) TerminalSharing(ctx context.Context, meta *session.Meta, req TerminalSharingRequest) (any, error) {
	b := s.sharing
	if b == nil || !terminalPrincipal(meta) {
		return nil, errShareUnavailable
	}
	owner := meta.PersonalOwner()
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
		if !terminalPrincipal(meta) {
			return nil, errShareUnavailable
		}
	} else if req.Action == "choices" {
		reader, ok := s.threadRuntime.(flruntime.ThreadSummaryReader)
		if !ok {
			return nil, errShareUnavailable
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
		shell, err := b.host.SharedShell(ctx, meta, req.ProjectID, req.Terminal)
		if err != nil {
			return nil, err
		}
		b.mu.Lock()
		defer b.mu.Unlock()
		t, ok := b.tasks[req.Thread]
		if !ok || !t.current() || t.owner != owner || t.project != req.ProjectID || t.turn != req.Turn || ctx.Err() != nil {
			return nil, errShareUnavailable
		}
		if req.Action == "observe" || req.Action == "control" {
			if req.Revision != "" || t.cloud != nil && t.cloud.Lifetime.Err() != nil {
				return nil, errShareUnavailable
			}
			if _, err = b.grantLocked(t, shell, req.Action == "control", false); err != nil {
				return nil, err
			}
		} else {
			g := b.grants[req.Terminal]
			if g == nil || g.task != t || g.shell != shell || g.revision != req.Revision {
				return nil, errShareUnavailable
			}
			switch req.Action {
			case "stop":
				b.removeLocked(req.Terminal)
			case "take":
				g.input.Release()
				g.input = nil
			case "give":
				if !t.input || g.input != nil {
					return nil, errShareUnavailable
				}
				g.input, err = g.shell.ReserveInput()
				if err != nil {
					return nil, err
				}
			default:
				return nil, errShareUnavailable
			}
			if req.Action != "stop" {
				g.cancel()
				g.ctx, g.cancel = context.WithCancel(context.Background())
				g.observation = ""
				g.revision = uuid.NewString()
				b.signalLocked()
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
	sessions := map[string]any{}
	for id, g := range b.grants {
		if g.task.owner != owner || g.task.project != project {
			continue
		}
		if !g.shell.IsActive() {
			b.removeLocked(id)
			continue
		}
		sessions[id] = map[string]any{"thread_id": g.task.thread, "turn_id": g.task.turn, "input": g.input != nil, "can_input": g.task.input, "revision": g.revision, "history": g.history}
	}
	return map[string]any{"revision": b.version, "sessions": sessions}
}
