//go:build floeterm_native

package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/terminal"
)

func sharedTerminalMeta() *session.Meta {
	meta := testSendTurnMeta()
	meta.ChannelID = "local-ui"
	meta.FloeApp = "com.floegence.redeven.agent"
	meta.LocalEntry = &session.LocalEntryLease{Current: func() bool { return true }}
	return meta
}

func TestSharedTerminalTurn(t *testing.T) {
	for _, tc := range []struct{ mode, action string }{
		{config.AIPermissionFullAccess, "approve"}, {config.AIPermissionApprovalRequired, "approve"},
		{config.AIPermissionApprovalRequired, "take"}, {config.AIPermissionApprovalRequired, "stop"}, {config.AIPermissionApprovalRequired, "close"},
	} {
		t.Run(tc.mode+"/"+tc.action, func(t *testing.T) { exerciseSharedTurn(t, tc.mode, tc.action) })
	}
}

func exerciseSharedTurn(t *testing.T, mode, action string) {
	take := action != "approve"
	var calls atomic.Int32
	var ref atomic.Value
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		done := func() { writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Finished.") }
		tools, _ := body["tools"].([]any)
		if len(tools) == 0 {
			done()
			return
		}
		n := calls.Add(1)
		send := func(name string, args map[string]any) {
			args["description"] = "Shared shell fixture"
			b, _ := json.Marshal(args)
			writeEncodingIntegrationCall(w, name, fmt.Sprintf("shared-%d", n), string(b))
		}
		if n == 1 {
			send("floeterm_create_session", map[string]any{"title": "Shared fixture"})
			return
		}
		if take && n == 4 {
			expected := map[string]string{"take": "control=returned", "stop": "status=sharing_stopped", "close": "status=closed"}[action]
			if !strings.Contains(fmt.Sprint(body["input"]), expected) {
				t.Error("model advanced before handback")
			}
			if !strings.Contains(fmt.Sprint(body["input"]), "Tool call did not complete because the turn was interrupted.") {
				t.Error("missing paired withdrawal confirmation")
			}
			done()
			return
		}
		result := localFeedbackWireResult(t, body, fmt.Sprintf("shared-%d", n-1))
		id, _ := ref.Load().(string)
		data, _ := result["data"].(map[string]any)
		if data == nil {
			t.Errorf("step %d: %v", n, result)
			done()
			return
		}
		switch n {
		case 2:
			id := anyToString(data["terminal_ref"])
			ref.Store(id)
			if id == "" || data["input"] != true {
				t.Errorf("missing terminal: %v", result)
				done()
				return
			}
			time.Sleep(100 * time.Millisecond)
			send("floeterm_observe_screen", map[string]any{"terminal_ref": id})
		case 3:
			if data["cols"] != float64(80) || data["rows"] != float64(24) || data["observation_ref"] == nil {
				t.Errorf("wrong frame %v", result)
			}
			send("floeterm_send_input", map[string]any{"terminal_ref": id, "observation_ref": data["observation_ref"], "text": "printf 'OUT-%s\\n' 7321", "submit": true})
		case 4:
			if data["delivered_to_pty"] != true {
				t.Errorf("delivery: %v", result)
			}
			time.Sleep(100 * time.Millisecond)
			send("floeterm_observe_screen", map[string]any{"terminal_ref": id, "after_sequence": data["observed_sequence"], "wait_ms": 2000})
		case 5:
			if !strings.Contains(fmt.Sprint(data["screen"]), "OUT-7321") {
				t.Errorf("model missed shell output: %v", result)
			}
			done()
		default:
			t.Errorf("unexpected provider step %d", n)
			done()
		}
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	host := terminal.NewManager("/bin/sh", opts.AgentHomeDir, t.TempDir(), opts.Logger)
	defer host.Cleanup()
	opts.SharedShells = host
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := sharedTerminalMeta()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	th, err := svc.CreateThread(ctx, meta, "Shared terminal", "openai/gpt-5-mini", mode, opts.AgentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	_, err = svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: th.ThreadID, ClientRequestID: "shared-terminal", SubmissionMode: "steer", Input: RunInput{Text: "Use a shared terminal"}, Options: RunOptions{ToolAllowlist: []string{"floeterm_create_session", "floeterm_observe_screen", "floeterm_send_input"}, PermissionType: mode, MaxOutputTokens: 8192}})
	if err != nil {
		t.Fatal(err)
	}
	approvals := 0
	for {
		v, err := svc.threadRuntime.View(ctx, identity.ThreadID(th.ThreadID))
		if err != nil {
			t.Fatal(err)
		}
		if v.Failure != nil {
			t.Fatalf("turn failed: %+v", v.Failure)
		}
		for _, i := range v.Interactions {
			if i.Resolved || i.Approval == nil {
				continue
			}
			approvals++
			if mode != config.AIPermissionApprovalRequired {
				t.Fatal("unexpected approval")
			}
			req := SubmitFlowerApprovalRequest{ThreadID: th.ThreadID, InteractionID: i.ID, Approved: true}
			other := *meta
			other.UserPublicID = "different"
			if _, err := svc.SubmitFlowerApproval(&other, req); err == nil {
				t.Fatal("wrong owner approved tool")
			}
			switch i.Approval.ToolName {
			case "floeterm_create_session":
				if approvals != 1 {
					t.Fatal("unexpected create")
				}
			case "floeterm_send_input":
				id := ref.Load().(string)
				targets := strings.Join(i.Approval.Targets, " ")
				if !strings.Contains(targets, "7321") || !strings.Contains(targets, id) {
					t.Fatalf("missing exact approval targets: %s", targets)
				}
				shell, e := host.SharedShell(ctx, meta, "", id)
				if e != nil {
					t.Fatal(e)
				}
				checkNoSharedWrite(t, shell)
				if take {
					svc.sharing.mu.Lock()
					rev := svc.sharing.grants[id].revision
					svc.sharing.mu.Unlock()
					if action != "take" {
						if action == "stop" {
							_, e = svc.TerminalSharing(ctx, meta, TerminalSharingRequest{Action: "stop", Thread: th.ThreadID, Turn: i.TurnID.String(), Terminal: id, Revision: rev})
						} else {
							e = host.DeleteSession(id)
						}
						if e != nil {
							t.Fatal(e)
						}
						for calls.Load() == 3 && ctx.Err() == nil {
							time.Sleep(5 * time.Millisecond)
						}
						if ctx.Err() != nil {
							t.Fatalf("approval blocked after %s, targets %s", action, targets)
						}
						if _, e = svc.SubmitFlowerApproval(meta, req); e == nil {
							t.Fatal("stale approval was accepted")
						}
						continue
					}
					if _, e = svc.TerminalSharing(ctx, meta, TerminalSharingRequest{Action: "take", Thread: th.ThreadID, Turn: i.TurnID.String(), Terminal: id, Revision: rev}); e != nil {
						t.Fatal(e)
					}
					for {
						paused, e := svc.threadRuntime.View(ctx, v.ThreadID)
						if e != nil {
							t.Fatal(e)
						}
						if paused.PauseCount == 1 && !paused.Pausing && paused.Attention.ApprovalCount == 0 {
							break
						}
						if paused.Activity == flruntime.ThreadActivityIdle || ctx.Err() != nil {
							t.Fatal("task did not pause")
						}
						time.Sleep(5 * time.Millisecond)
					}
					if _, e = svc.SubmitFlowerApproval(meta, req); e == nil {
						t.Fatal("stale approval was accepted")
					}
					if calls.Load() != 3 {
						t.Fatal("provider advanced while paused")
					}
					svc.sharing.mu.Lock()
					rev = svc.sharing.grants[id].revision
					svc.sharing.mu.Unlock()
					give := TerminalSharingRequest{Action: "give", Thread: th.ThreadID, Turn: i.TurnID.String(), Terminal: id, Revision: rev, ControllerEpoch: 99}
					if _, e = svc.TerminalSharing(ctx, meta, give); e == nil {
						t.Fatal("stale controller admitted")
					}
					give.ControllerEpoch = 0
					if _, e = svc.TerminalSharing(ctx, meta, give); e != nil {
						t.Fatal(e)
					}
					if _, e = svc.TerminalSharing(ctx, meta, give); e == nil {
						t.Fatal("second resume accepted")
					}
					continue
				}
			default:
				t.Fatalf("unexpected approval %q", i.Approval.ToolName)
			}
			if _, e := svc.SubmitFlowerApproval(meta, req); e != nil {
				t.Fatal(e)
			}
		}
		if v.Activity == flruntime.ThreadActivityIdle {
			if mode == config.AIPermissionApprovalRequired && approvals != 2 {
				t.Fatalf("got %d approvals", approvals)
			}
			if (!take && calls.Load() != 5) || (take && calls.Load() != 4) {
				t.Fatalf("finished after %d requests", calls.Load())
			}
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if action == "close" {
		return
	}
	shell, err := host.SharedShell(ctx, meta, "", ref.Load().(string))
	if err != nil {
		t.Fatal(err)
	}
	for {
		svc.sharing.mu.Lock()
		active := len(svc.sharing.grants)
		svc.sharing.mu.Unlock()
		if active == 0 {
			break
		}
		if ctx.Err() != nil {
			t.Fatal("control survived turn")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if take {
		checkNoSharedWrite(t, shell)
	}
	if err = shell.WriteData("echo human\n"); err != nil {
		t.Fatal(err)
	}
}

func checkNoSharedWrite(t *testing.T, shell *termgo.Session) {
	t.Helper()
	p, ok := shell.LatestPresentation()
	if !ok || strings.Contains(fmt.Sprint(sharedScreen(p, p.Frame, -1)["screen"]), "7321") {
		t.Fatal("unapproved input reached shell")
	}
}

func TestSharedTerminalExplicitSharing(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	meta := sharedTerminalMeta()
	dir := t.TempDir()
	host := terminal.NewManager("/bin/sh", dir, t.TempDir(), nil)
	defer host.Cleanup()
	b := newTerminalSharing(host)
	svc := &Service{sharing: b}
	shell, e := host.CreateSharedShell(ctx, meta, "", "human", dir)
	if e != nil {
		t.Fatal(e)
	}
	task := terminalTask{thread: "thread", turn: "turn", mode: FlowerPermissionFullAccess, owner: meta.PersonalOwner(), input: true, entry: meta.LocalEntry}
	b.tasks[task.thread] = task
	r := &run{sessionMeta: meta, endpointID: meta.EndpointID, threadID: task.thread, host: runHostCapabilities{sharing: b, authorityThreadID: task.thread}, permissionType: task.mode, floretEventIdentity: floretRuntimeEventIdentity{threadID: task.thread, turnID: task.turn}}
	args := map[string]any{"terminal_ref": shell.ID}
	observe := func() (map[string]any, error) {
		v, err := r.execSharedTerminal(ctx, "floeterm_observe_screen", args)
		m, _ := v.(map[string]any)
		return m, err
	}
	deny := func() {
		t.Helper()
		if _, err := observe(); err == nil {
			t.Fatal("unauthorized observation")
		}
	}
	deny()
	req := TerminalSharingRequest{Thread: task.thread, Turn: task.turn, Terminal: shell.ID, Action: "observe"}
	other := *meta
	other.UserPublicID = "other"
	if _, err := svc.TerminalSharing(ctx, &other, req); err == nil {
		t.Fatal("cross-owner grant")
	}
	change := func(action string, allow bool) {
		t.Helper()
		req.Action = action
		_, err := svc.TerminalSharing(ctx, meta, req)
		if (err == nil) != allow {
			t.Fatalf("%s: %v", action, err)
		}
	}
	req.Turn = "stale"
	change("control", false)
	req.Turn = task.turn
	change("observe", true)
	change("control", false)
	data, e := observe()
	if e != nil || data["observation_ref"] != nil || data["history_rows"] != nil || data["input"] != false {
		t.Fatalf("view-only %v %v", data, e)
	}
	args["history_offset"] = 0
	deny()
	delete(args, "history_offset")
	req.Revision = b.grants[shell.ID].revision
	change("take", true)
	change("give", false) // old window cannot give away the current user's keyboard
	req.Revision = b.grants[shell.ID].revision
	change("give", true)
	change("take", false)
	if e := shell.WriteData("human"); e == nil {
		t.Fatal("parallel input allowed")
	}
	r.floretEventIdentity.turnID = "other"
	deny()
	r.floretEventIdentity.turnID = task.turn
	r.subagentDepth = 1
	deny()
	r.subagentDepth = 0
	r.isolatedAutomation = true
	deny()
	r.isolatedAutomation = false
	r.noUserInteraction = true
	deny()
	r.noUserInteraction = false
	r.permissionType = FlowerPermissionWorkspace
	deny()
	r.permissionType = task.mode
	r.sessionMeta = &other
	deny()
	r.sessionMeta = meta
	args["wait_ms"] = 20
	args["after_sequence"] = 1000000
	data, e = observe()
	if e != nil || data["wait_expired"] != true || data["observation_ref"] == nil {
		t.Fatal(data, e)
	}
	old := data["observation_ref"]
	// A user preview is a passive reader. It must not consume or replace
	// the model's observation, or join the PTY geometry negotiation.
	preview := req
	preview.Action = "screen"
	preview.Revision = b.grants[shell.ID].revision
	geometry := shell.CanonicalGeometry()
	wire, err := svc.TerminalSharing(ctx, meta, preview)
	if err != nil {
		t.Fatal(err)
	}
	var frame struct{ Sequence uint64 }
	if err := json.Unmarshal([]byte(wire.(string)), &frame); err != nil || frame.Sequence == 0 || geometry != shell.CanonicalGeometry() || b.grants[shell.ID].observation != old {
		t.Fatal("preview changed live geometry or the model's input reference", err)
	}
	for _, field := range []string{"thread", "turn", "revision", "project", "identity"} {
		bad, user := preview, meta
		switch field {
		case "thread":
			bad.Thread = "other"
		case "turn":
			bad.Turn = "other"
		case "revision":
			bad.Revision = "old"
		case "project":
			bad.ProjectID = "other"
		case "identity":
			user = &other
		}
		if _, err := svc.TerminalSharing(ctx, user, bad); err == nil {
			t.Fatalf("screen accepted wrong %s", field)
		}
	}
	args["wait_ms"] = 5000
	result := make(chan error, 1)
	// Bind the pending read to the revision admitted before takeover, even
	// if the goroutine is scheduled after the user takes the keyboard.
	g := b.grants[shell.ID]
	waitCtx, rev := g.readCtx, g.revision
	go func() { _, err := r.observeShared(ctx, g, waitCtx, rev, args); result <- err }()
	// The live-turn integration covers explicit handback. A foreground change
	// also withdraws references, without introducing a user pause.
	b.mu.Lock()
	g.app.Identity = "previous application"
	if !b.takeOnApplicationChangeLocked(g) || len(b.holds) > 0 {
		t.Fatal("automatic keyboard release")
	}
	b.mu.Unlock()
	if _, err := svc.TerminalSharing(ctx, meta, preview); err == nil {
		t.Fatal("preview survived grant rotation")
	}
	select {
	case err := <-result:
		if err == nil {
			t.Fatal("revoked wait returned content")
		}
	case <-time.After(time.Second):
		t.Fatal("takeover did not cancel wait")
	}
	req.Revision = b.grants[shell.ID].revision
	change("give", true)
	if _, err := r.execSharedTerminal(ctx, "floeterm_send_input", map[string]any{"terminal_ref": shell.ID, "text": "stale", "observation_ref": old}); err == nil {
		t.Fatal("observation survived takeover")
	}
	req.Revision = b.grants[shell.ID].revision
	change("stop", true)
	deny()
	req.Revision = ""
	change("control", true)
	meta.LocalEntry.Current = func() bool { return false }
	deny()
	b.mu.Lock()
	b.snapshotLocked(other.PersonalOwner(), "")
	b.mu.Unlock()
	if err := shell.WriteData("echo human\n"); err != nil {
		t.Fatalf("expired user retained the keyboard: %v", err)
	}
}

func TestSharedTerminalFirstMessage(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 12*time.Second)
	defer cancel()
	first := make(chan string, 4)
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		if tools, _ := body["tools"].([]any); len(tools) > 0 {
			first <- fmt.Sprint(body["input"])
			select {
			case <-release:
			case <-ctx.Done():
				return
			}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Finished.")
	}))
	defer server.Close()
	opts := encodingIntegrationOptions(t, server.URL, &encodingComputerExecutor{})
	host := terminal.NewManager("/bin/sh", opts.AgentHomeDir, t.TempDir(), opts.Logger)
	defer host.Cleanup()
	opts.SharedShells = host
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := sharedTerminalMeta()
	shell, err := host.CreateSharedShell(ctx, meta, "", "Existing", opts.AgentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	req := SendUserTurnRequest{SubmissionMode: "steer", Create: &CreateThreadRequest{ClientRequestID: "terminal-first", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess}, Input: RunInput{Text: "What is on my screen?"}}
	if err = json.Unmarshal([]byte(fmt.Sprintf("{\"terminal_share\":{\"terminal_ref\":%q}}", shell.ID)), &req); err != nil {
		t.Fatal(err)
	}
	ack, err := svc.SendUserTurn(ctx, meta, req)
	if err != nil {
		t.Fatal(err)
	}
	select {
	case frame := <-first:
		if !strings.Contains(frame, "terminal_ref="+shell.ID+" input=false history=false") {
			t.Fatal("first provider request missing selected live terminal")
		}
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	again, err := svc.SendUserTurn(ctx, meta, req)
	if err != nil || again.TurnID != ack.TurnID {
		t.Fatalf("lost receipt: %v %v", again, err)
	}

	changed := req
	changed.TerminalShare = &TerminalShareIntent{Terminal: shell.ID, Input: true}
	if _, err = svc.SendUserTurn(ctx, meta, changed); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("changed share replay %v", err)
	}
	next := SendUserTurnRequest{ThreadID: ack.ThreadID, ClientRequestID: "next-terminal", SubmissionMode: "steer", Input: RunInput{Text: "Now use the keyboard."}, TerminalShare: changed.TerminalShare}
	if _, err = svc.SendUserTurn(ctx, meta, next); err == nil {
		t.Fatal("busy thread accepted new sharing")
	}
	next.SubmissionMode = "queue"
	if _, err = svc.SendUserTurn(ctx, meta, next); err == nil {
		t.Fatal("queue accepted sharing")
	}
	close(release)
	waitIdle := func() {
		t.Helper()
		for ctx.Err() == nil {
			state, e := svc.readCanonicalThreadState(ctx, ack.ThreadID)
			if e == nil && state.Activity == flruntime.ThreadActivityIdle && !canonicalThreadBusy(state) {
				return
			}
			time.Sleep(time.Millisecond * 10)
		}
		t.Fatal(ctx.Err())
	}
	waitIdle()
	next.SubmissionMode = "steer"
	if _, err = svc.SendUserTurn(ctx, meta, next); err != nil {
		t.Fatal(err)
	}
	select {
	case frame := <-first:
		if !strings.Contains(frame, "terminal_ref="+shell.ID+" input=true history=false") {
			t.Fatal("missing keyboard intent")
		}
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	waitIdle()
	next.TerminalShare = nil
	next.ClientRequestID = "plain"
	next.Input.Text = "Continue in chat."
	if _, err = svc.SendUserTurn(ctx, meta, next); err != nil {
		t.Fatal(err)
	}
	select {
	case <-first:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	svc.sharing.mu.Lock()
	defer svc.sharing.mu.Unlock()
	if svc.sharing.grants[shell.ID] != nil || svc.sharing.pending[shell.ID] != nil {
		t.Fatal("chat inherited live sharing")
	}
}

func TestSharedTerminalStopDuringFirstMessage(t *testing.T) {
	ctx := t.Context()
	meta := sharedTerminalMeta()
	dir := t.TempDir()
	host := terminal.NewManager("/bin/sh", dir, t.TempDir(), nil)
	defer host.Cleanup()
	b := newTerminalSharing(host)
	svc := &Service{sharing: b}
	shell, err := host.CreateSharedShell(ctx, meta, "", "human", dir)
	if err != nil {
		t.Fatal(err)
	}
	task := terminalTask{thread: "thread", turn: "turn", mode: FlowerPermissionFullAccess, owner: meta.PersonalOwner(), input: true, entry: meta.LocalEntry}
	b.tasks[task.thread] = task
	req := SendUserTurnRequest{ThreadID: task.thread, TerminalShare: &TerminalShareIntent{Terminal: shell.ID, Input: true}}
	for _, when := range []string{"before", "after"} {
		start, e := b.prepare(ctx, meta, req, task.mode)
		if e != nil {
			t.Fatal(e)
		}
		if _, e := b.prepare(ctx, meta, req, task.mode); e == nil {
			t.Fatal("duplicate pending grant")
		}
		stop := TerminalSharingRequest{Action: "stop", Thread: task.thread, Terminal: shell.ID, Revision: start.revision}
		if e = start.bind(task.turn); e != nil {
			t.Fatal(e)
		}
		grant := func() error { b.mu.Lock(); defer b.mu.Unlock(); return start.grantLocked(task, shell, true) }
		if when == "after" {
			if e = grant(); e != nil {
				t.Fatal(e)
			}
		}
		if _, e = svc.TerminalSharing(ctx, meta, stop); e != nil {
			t.Fatalf("%s grant: %v", when, e)
		}
		if when == "before" && grant() == nil {
			t.Fatal("cancelled grant accepted")
		}
		if b.grants[shell.ID] != nil || b.pending[shell.ID] != nil {
			t.Fatal("grant still present")
		}
		if _, e = svc.TerminalSharing(ctx, meta, stop); e == nil {
			t.Fatal("old stop applied twice")
		}
	}
}

// Widen the interval between committing a takeover locally and registering it
// with the real Floret actor. Other requests still use the ordinary Service.
type delayedTerminalPause struct {
	flruntime.ThreadService
	flruntime.ThreadSummaryReader
	controller       flruntime.ThreadPauseController
	entered, proceed chan struct{}
}

func (p *delayedTerminalPause) Pause(ctx context.Context, target flruntime.ThreadExecutionTarget) (*flruntime.ThreadPause, error) {
	close(p.entered)
	select {
	case <-p.proceed:
		return p.controller.Pause(ctx, target)
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// Start with a real in-flight Responses stream. The test never unblocks it.
// Only a fresh model request after the last release can complete the turn.
func TestSharedTerminalPauseLifecycle(t *testing.T) {
	for _, scenario := range []string{"two holds", "overlap give", "overlap close", "overlap stop", "stop during sibling take", "sibling observation", "stop", "stop while running", "close while running", "no viewer", "stopped exit", "multiple closes", "parallel releases", "shell closes", "expiry", "authority lost", "cancel"} {
		t.Run(scenario, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
			defer cancel()
			var calls atomic.Int32
			var revoked atomic.Bool
			started := make(chan struct{})
			resumed := make(chan string, 4)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body map[string]any
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
					return
				}
				w.Header().Set("Content-Type", "text/event-stream")
				if tools, _ := body["tools"].([]any); len(tools) > 0 {
					if calls.Add(1) == 1 {
						close(started)
						select {
						case <-r.Context().Done():
						case <-ctx.Done():
						}
						return
					}
					resumed <- fmt.Sprint(body["input"])
				}
				writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Finished.")
			}))
			defer server.Close()
			opts := encodingIntegrationOptions(t, server.URL, &encodingComputerExecutor{})
			host := terminal.NewManager("/bin/sh", opts.AgentHomeDir, t.TempDir(), opts.Logger)
			defer host.Cleanup()
			opts.SharedShells = host
			svc, err := NewService(opts)
			if err != nil {
				t.Fatal(err)
			}
			defer svc.Close()
			meta := sharedTerminalMeta()
			meta.LocalEntry.Current = func() bool { return !revoked.Load() }
			shell := func() string {
				s, e := host.CreateSharedShell(ctx, meta, "", "Live", opts.AgentHomeDir)
				if e != nil {
					t.Fatal(e)
				}
				return s.ID
			}
			first := shell()
			ack, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{SubmissionMode: "steer", Create: &CreateThreadRequest{ClientRequestID: "pause", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess}, Input: RunInput{Text: "Use the live shell"}, TerminalShare: &TerminalShareIntent{Terminal: first, Input: true}})
			if err != nil {
				t.Fatal(err)
			}
			select {
			case <-started:
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
			b := svc.sharing
			request := func(id, action string) TerminalSharingRequest {
				b.mu.Lock()
				defer b.mu.Unlock()
				req := TerminalSharingRequest{Terminal: id, Thread: ack.ThreadID, Turn: ack.TurnID, Action: action}
				if g := b.grants[id]; g != nil {
					req.Revision = g.revision
				}
				for _, h := range b.holds {
					if h.terminal == id {
						req.Wait = h.id
					}
				}
				return req
			}
			do := func(req TerminalSharingRequest) {
				t.Helper()
				if _, e := svc.TerminalSharing(ctx, meta, req); e != nil {
					t.Fatal(req.Action, e)
				}
			}
			view := func() flruntime.ThreadView {
				v, e := svc.threadRuntime.View(ctx, identity.ThreadID(ack.ThreadID))
				if e != nil {
					t.Fatal(e)
				}
				return v
			}
			var sibling *terminalGrant
			var readBeforeTake context.Context
			if scenario == "sibling observation" {
				second := shell()
				do(request(second, "control"))
				b.mu.Lock()
				sibling = b.grants[second]
				readBeforeTake = sibling.readCtx
				b.mu.Unlock()
				r := &run{
					sessionMeta: meta, endpointID: meta.EndpointID, threadID: ack.ThreadID,
					host:                runHostCapabilities{sharing: b, authorityThreadID: ack.ThreadID},
					permissionType:      FlowerPermissionFullAccess,
					floretEventIdentity: floretRuntimeEventIdentity{threadID: ack.ThreadID, turnID: ack.TurnID},
				}
				screen, err := r.execSharedTerminal(ctx, floetermObserveScreen, map[string]any{"terminal_ref": second})
				if err != nil || screen.(map[string]any)["observation_ref"] == nil {
					t.Fatalf("missing sibling observation: %v", err)
				}
			}
			var extend TerminalSharingRequest
			if !strings.HasSuffix(scenario, "while running") {
				do(request(first, "take"))
				extend = request(first, "extend")
				do(extend)
				// Moving a human keyboard must not create another pause.
				do(request(first, "take"))
				if view().PauseCount != 1 {
					t.Fatal("wrong hold count")
				}
			}
			awaitHolds := func(n int) {
				t.Helper()
				for view().PauseCount != n {
					if ctx.Err() != nil {
						t.Fatalf("waiting for %d holders", n)
					}
					time.Sleep(5 * time.Millisecond)
				}
			}
			var expected []string
			want := flruntime.TurnOutcomeCancelled
			switch scenario {
			case "two holds":
				second := shell()
				do(request(second, "control"))
				do(request(second, "take"))
				if view().PauseCount != 2 {
					t.Fatal("independent holds not registered")
				}
				give := request(second, "give")
				race := make(chan error, 2)
				for range 2 {
					go func() { _, e := svc.TerminalSharing(ctx, meta, give); race <- e }()
				}
				if (<-race == nil) == (<-race == nil) {
					t.Fatal("expected one accepted give")
				}
				if view().PauseCount != 1 || calls.Load() != 1 {
					t.Fatal("first release woke model")
				}
				do(request(first, "readonly"))
				want = flruntime.TurnOutcomeCompleted
			case "overlap give", "overlap close", "overlap stop", "stop during sibling take":
				second := shell()
				do(request(second, "control"))
				release := request(first, "give")
				gate := &delayedTerminalPause{
					ThreadService:       svc.threadRuntime,
					ThreadSummaryReader: svc.threadRuntime.(flruntime.ThreadSummaryReader),
					controller:          svc.threadRuntime.(flruntime.ThreadPauseController),
					entered:             make(chan struct{}), proceed: make(chan struct{}),
				}
				client := &Service{sharing: b, threadRuntime: gate}
				if scenario == "stop during sibling take" {
					b.mu.Lock()
					b.refresh = client.refreshTerminalChange
					b.mu.Unlock()
				}
				result := make(chan error, 1)
				go func() { _, e := client.TerminalSharing(ctx, meta, request(second, "take")); result <- e }()
				select {
				case <-gate.entered:
				case <-ctx.Done():
					t.Fatal(ctx.Err())
				}
				if scenario == "stop during sibling take" {
					do(request(first, "stop"))
					expected = append(expected, "terminal_ref="+first+" status=sharing_stopped")
					// The first holder cannot wake the run before the second Pause
					// registers, even though revocation already removed its grant.
					select {
					case <-resumed:
						t.Fatal("revocation overtook sibling takeover")
					case <-time.After(150 * time.Millisecond):
					}
					close(gate.proceed)
					if err := <-result; err != nil {
						t.Fatal(err)
					}
					awaitHolds(1)
					do(request(second, "give"))
					want = flruntime.TurnOutcomeCompleted
					break
				}
				if scenario != "overlap give" {
					if scenario == "overlap close" {
						if err := host.DeleteSession(second); err != nil {
							t.Fatal(err)
						}
						expected = append(expected, "terminal_ref="+second+" status=closed")
					} else {
						do(request(second, "stop"))
						expected = append(expected, "terminal_ref="+second+" status=sharing_stopped")
					}
					close(gate.proceed)
					<-result
					awaitHolds(1)
					if calls.Load() != 1 {
						t.Fatal("resumed past live hold")
					}
					do(release)
					want = flruntime.TurnOutcomeCompleted
					break
				}
				// A client that times out behind the new takeover must not release the old hold.
				short, stop := context.WithTimeout(ctx, 150*time.Millisecond)
				_, e := client.TerminalSharing(short, meta, release)
				stop()
				if e == nil {
					// Leave the second Pause blocked until the first release actually
					// reaches the provider, so a regression includes wire evidence.
					select {
					case <-resumed:
					case <-time.After(time.Second):
					}
				}
				close(gate.proceed)
				if takeErr := <-result; takeErr != nil {
					t.Fatal(takeErr)
				}
				if !errors.Is(e, context.DeadlineExceeded) || view().PauseCount != 2 || calls.Load() != 1 {
					t.Fatalf("release crossed pending takeover: error=%v pauses=%d requests=%d", e, view().PauseCount, calls.Load())
				}
				do(release)
				if view().PauseCount != 1 || calls.Load() != 1 {
					t.Fatal("early release")
				}
				do(request(second, "give"))
				want = flruntime.TurnOutcomeCompleted
			case "sibling observation":
				b.mu.Lock()
				stale := sibling.observation != "" || sibling.ctx.Err() != nil
				b.mu.Unlock()
				if stale {
					t.Fatal("sibling input reference survived pause")
				}
				if readBeforeTake.Err() == nil {
					t.Fatal("sibling model read could outlive handoff")
				}
				do(request(first, "give"))
				want = flruntime.TurnOutcomeCompleted
			case "no viewer":
				b.mu.Lock()
				target := b.grants[first].shell
				b.mu.Unlock()
				if err := target.AttachSemanticView("window", "owner", 42); err != nil {
					t.Fatal(err)
				}
				controller := target.EnsureSemanticController("window", "owner", 42)
				give := request(first, "give")
				if _, e := svc.TerminalSharing(ctx, meta, give); e == nil {
					t.Fatal("handback bypassed an attached keyboard")
				}
				stale := give
				stale.Wait = "previous-wait"
				stale.Generation, stale.ControllerEpoch = 42, controller.Epoch
				if _, e := svc.TerminalSharing(ctx, meta, stale); e == nil {
					t.Fatal("stale decision released a new wait")
				}
				if !target.LogicalDetachSemanticView("window", 42) {
					t.Fatal("detach")
				}
				if calls.Load() != 1 || view().PauseCount != 1 {
					t.Fatal("failed return released the hold")
				}
				do(give)
				if _, e := svc.TerminalSharing(ctx, meta, give); e == nil {
					t.Fatal("double handback")
				}
				want = flruntime.TurnOutcomeCompleted
			case "parallel releases":
				second, third := shell(), shell()
				do(request(second, "control"))
				do(request(third, "control"))
				do(request(second, "take"))
				// Closing an unheld sibling must neither add nor release a hold.
				if err := host.DeleteSession(third); err != nil {
					t.Fatal(err)
				}
				if view().PauseCount != 2 || calls.Load() != 1 {
					t.Fatal("unrelated close affected waits")
				}
				done := make(chan error, 2)
				for _, req := range []TerminalSharingRequest{request(first, "stop"), request(second, "give")} {
					go func() { _, e := svc.TerminalSharing(ctx, meta, req); done <- e }()
				}
				for range 2 {
					if err := <-done; err != nil {
						t.Fatal(err)
					}
				}
				want = flruntime.TurnOutcomeCompleted
			case "multiple closes":
				second, third := shell(), shell()
				for _, id := range []string{second, third} {
					do(request(id, "control"))
					do(request(id, "take"))
				}
				for _, id := range []string{first, second} {
					if err := host.DeleteSession(id); err != nil {
						t.Fatal(err)
					}
				}
				awaitHolds(1)
				if calls.Load() != 1 {
					t.Fatal("external close crossed a live keyboard")
				}
				if err := host.DeleteSession(third); err != nil {
					t.Fatal(err)
				}
				for _, id := range []string{first, second, third} {
					expected = append(expected, "terminal_ref="+id+" status=closed")
				}
				want = flruntime.TurnOutcomeCompleted
			case "stop", "stop while running", "stopped exit", "shell closes", "close while running":
				if strings.HasPrefix(scenario, "stop") {
					stale := request(first, "give")
					do(request(first, "stop"))
					if _, e := svc.TerminalSharing(ctx, meta, stale); e == nil {
						t.Fatal("retired grant returned")
					}
					expected = append(expected, "terminal_ref="+first+" status=sharing_stopped")
				} else {
					expected = append(expected, "terminal_ref="+first+" status=closed")
				}
				if scenario == "stopped exit" || !strings.HasPrefix(scenario, "stop") {
					if err := host.DeleteSession(first); err != nil {
						t.Fatal(err)
					}
				}
				want = flruntime.TurnOutcomeCompleted
			case "authority lost":
				revoked.Store(true) // No watch or user request can help settle this turn.
			case "expiry":
				second := shell()
				do(request(second, "control"))
				do(request(second, "take"))
				do(request(second, "extend"))
				b.mu.Lock()
				h := b.holds[extend.Wait]
				h.deadline = time.Now()
				b.armLocked(h)
				b.mu.Unlock()
			case "cancel":
				second := shell()
				do(request(second, "control"))
				do(request(second, "take"))
				do(request(first, "stop"))
				svc.cancelHandoffTurn(ack.ThreadID, ack.TurnID)
			}
			for {
				v := view()
				if v.Activity == flruntime.ThreadActivityIdle {
					if v.PauseCount != 0 || v.LastOutcome == nil || *v.LastOutcome != want || v.TurnID.String() != ack.TurnID {
						t.Fatalf("unexpected settlement %v %v %v", v.PauseCount, v.LastOutcome, v.Failure)
					}
					break
				}
				time.Sleep(10 * time.Millisecond)
			}
			if want == flruntime.TurnOutcomeCompleted {
				if calls.Load() != 2 {
					t.Fatalf("requests %v", calls.Load())
				}
				input := <-resumed
				for _, fact := range expected {
					if !strings.Contains(input, fact) {
						t.Fatalf("model missing %s", fact)
					}
				}
				if scenario == "stopped exit" && strings.Contains(input, "terminal_ref="+first+" status=closed") {
					t.Fatal("observed private exit after stop")
				}
				if scenario == "no viewer" && (!strings.Contains(input, "terminal_ref="+first+" input=true history=false control=returned") || !strings.Contains(input, "User intervened")) {
					t.Fatal("missing current screen authorization on return")
				}
				if scenario == "two holds" && (!strings.Contains(input, "control=read_only_continuation") || !strings.Contains(input, "control=returned")) {
					t.Fatal("missing model handoff facts")
				}
			} else if calls.Load() != 1 {
				t.Fatal("cancel woke the model")
			}
			// Verify cleanup from the service, even if the client lost authority.
			for {
				b.mu.Lock()
				waits, grants, changed := len(b.holds), len(b.grants), b.changed
				b.mu.Unlock()
				if waits == 0 && grants == 0 {
					break
				}
				select {
				case <-changed:
				case <-ctx.Done():
					t.Fatalf("leftover waits=%d grants=%d", waits, grants)
				}
			}
			if _, err := svc.TerminalSharing(ctx, meta, extend); err == nil {
				t.Fatal("retired wait extended")
			}
		})
	}
}

func TestSharedTerminalLiveConversationCatalog(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	meta, dir := sharedTerminalMeta(), t.TempDir()
	host := terminal.NewManager("/bin/sh", dir, t.TempDir(), nil)
	defer host.Cleanup()
	b := newTerminalSharing(host)
	svc := &Service{sharing: b}
	svc.installHandoff()
	defer b.unsubscribe()
	create := func() *termgo.Session {
		s, err := host.CreateSharedShell(ctx, meta, "", "same title", dir)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	a, c := create(), create()
	link := func(thread string, shell *termgo.Session) {
		task := terminalTask{thread: thread, turn: "live", owner: meta.PersonalOwner(), entry: meta.LocalEntry, mode: FlowerPermissionFullAccess, input: true}
		b.mu.Lock()
		defer b.mu.Unlock()
		b.tasks[thread] = task
		if _, err := b.grantLocked(task, shell, true, false, true); err != nil {
			t.Fatal(err)
		}
	}
	snapshot := func(m *session.Meta, project string) map[string]any {
		value, err := svc.TerminalSharing(ctx, m, TerminalSharingRequest{Action: "watch", ProjectID: project})
		if err != nil {
			t.Fatal(err)
		}
		return value.(map[string]any)
	}
	link("one", a)
	link("one", c)
	req := TerminalSharingRequest{Terminal: a.ID, Action: "linked_screen", Thread: "one"}
	deny := func(m *session.Meta, r TerminalSharingRequest) {
		if _, err := svc.TerminalSharing(ctx, m, r); !errors.Is(err, ErrTerminalShareUnavailable) {
			t.Fatalf("unexpected %s: %v", r.Action, err)
		}
	}
	deny(meta, req)
	b.release("one", "live")
	link("two", a)
	deny(meta, req)
	b.release("two", "")
	link("two", a)
	b.release("two", "live")
	state := snapshot(meta, "")
	links := state["linked"].(map[string]any)
	if len(links) != 2 || len(state["sessions"].(map[string]any)) != 0 || fmt.Sprint(links[a.ID].(map[string]any)["threads"]) != "[two one]" {
		t.Fatalf("unexpected catalog: %v", state)
	}
	other := sharedTerminalMeta()
	other.NamespacePublicID = "different"
	for _, view := range []map[string]any{snapshot(other, ""), snapshot(meta, "another")} {
		if len(view["linked"].(map[string]any)) != 0 {
			t.Fatalf("cross-scope link: %v", view)
		}
	}
	deny(other, req)
	if value, err := svc.TerminalSharing(ctx, meta, req); err != nil || value == "" {
		t.Fatalf("missing live presentation: %v", err)
	}
	for _, action := range []string{"screen", "give", "take", "control"} {
		bad := req
		bad.Action = action
		deny(meta, bad)
	}
	bad := req
	bad.Thread = "three"
	deny(meta, bad)
	b.forgetThread("one")
	deny(meta, req)
	state = snapshot(meta, "")
	if len(state["linked"].(map[string]any)) != 1 {
		t.Fatal(state)
	}
	if err := host.DeleteSession(a.ID); err != nil {
		t.Fatal(err)
	}
	next, err := svc.TerminalSharing(ctx, meta, TerminalSharingRequest{Action: "watch", Revision: state["revision"].(string)})
	if err != nil || len(next.(map[string]any)["linked"].(map[string]any)) != 0 {
		t.Fatalf("close did not wake watch: %v %v", next, err)
	}
}

func TestSharedTerminalCooperativeInput(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 12*time.Second)
	defer cancel()
	meta := sharedTerminalMeta()
	dir := t.TempDir()
	host := terminal.NewManager("/bin/bash", dir, t.TempDir(), nil)
	defer host.Cleanup()
	b := newTerminalSharing(host)
	svc := &Service{sharing: b}
	task := terminalTask{thread: "thread", turn: "turn", mode: FlowerPermissionFullAccess, owner: meta.PersonalOwner(), input: true, entry: meta.LocalEntry}
	b.tasks[task.thread] = task
	r := &run{sessionMeta: meta, endpointID: meta.EndpointID, threadID: task.thread, host: runHostCapabilities{sharing: b, authorityThreadID: task.thread}, permissionType: task.mode, floretEventIdentity: floretRuntimeEventIdentity{threadID: task.thread, turnID: task.turn}}
	open := func(title string) *termgo.Session {
		s, e := host.CreateSharedShell(ctx, meta, "", title, dir)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = svc.TerminalSharing(ctx, meta, TerminalSharingRequest{Thread: task.thread, Turn: task.turn, Terminal: s.ID, Action: "control"}); e != nil {
			t.Fatal(e)
		}
		t.Cleanup(func() { b.mu.Lock(); defer b.mu.Unlock(); b.removeLocked(s.ID) })
		return s
	}
	a, c := open("a"), open("b")
	if err := a.AttachSemanticView("view", "local", 1); err != nil {
		t.Fatal(err)
	}
	ctrl := a.EnsureSemanticController("view", "local", 1)
	observe := func(s *termgo.Session) map[string]any {
		v, e := r.execSharedTerminal(ctx, floetermObserveScreen, map[string]any{"terminal_ref": s.ID})
		if e != nil {
			t.Fatal(e)
		}
		return v.(map[string]any)
	}
	before := observe(a)
	if before["observation_ref"] == nil {
		t.Fatal("missing initial observation")
	}
	if err := a.Interact("view", "local", 1, ctrl.Epoch, []byte("echo human")); err != nil {
		t.Fatal(err)
	}
	stale := map[string]any{"terminal_ref": a.ID, "observation_ref": before["observation_ref"], "text": "bad", "submit": true}
	if r.currentTerminalInput(task.thread, task.turn, stale) {
		t.Fatal("stale approval")
	}
	if _, err := r.execSharedTerminal(ctx, floetermSendInput, stale); err == nil {
		t.Fatal("stale model input reached a human edit")
	}
	if v := observe(a); v["observation_ref"] != nil || v["input"] != false || v["control"] != "user_input" {
		t.Fatal("protected screen supplied input authority")
	}
	if v := observe(c); v["observation_ref"] == nil || v["input"] != true {
		t.Fatal("independent shell lost authority")
	}
	b.mu.Lock()
	grant := b.grants[a.ID]
	state, _, _ := grant.inputState()
	release := TerminalSharingRequest{Thread: task.thread, Turn: task.turn, Terminal: a.ID, Revision: grant.revision, InputRevision: state.Revision, Action: "continue_input", Generation: 1, ControllerEpoch: ctrl.Epoch}
	b.mu.Unlock()
	other := *meta
	other.UserPublicID = "not-owner"
	if _, err := svc.TerminalSharing(ctx, &other, release); err == nil {
		t.Fatal("foreign user released an edit")
	}
	if err := a.Interact("view", "local", 1, ctrl.Epoch, []byte("!")); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.TerminalSharing(ctx, meta, release); err == nil {
		t.Fatal("delayed release cleared a newer edit")
	}
	b.mu.Lock()
	state, _, _ = grant.inputState()
	b.mu.Unlock()
	release.InputRevision = state.Revision
	wrong := release
	wrong.ControllerEpoch++
	if _, err := svc.TerminalSharing(ctx, meta, wrong); err == nil {
		t.Fatal("former controller released an edit")
	}
	if _, err := svc.TerminalSharing(ctx, meta, release); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.TerminalSharing(ctx, meta, release); err == nil || observe(a)["observation_ref"] == nil {
		t.Fatal("release must be single use and require a fresh observation")
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.holds) != 0 || b.grants[a.ID].handoff != nil {
		t.Fatal("human edit paused the turn")
	}
}
