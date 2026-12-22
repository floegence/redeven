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
	"github.com/floegence/redeven/internal/ai/toolnames"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/terminal"
)

func TestSharedTerminalTurn(t *testing.T) {
	for _, tc := range []struct{ mode, action string }{
		{config.AIPermissionFullAccess, "approve"}, {config.AIPermissionApprovalRequired, "approve"},
		{config.AIPermissionApprovalRequired, "stop"}, {config.AIPermissionApprovalRequired, "close"},
	} {
		t.Run(tc.mode+"/"+tc.action, func(t *testing.T) { exerciseSharedTurn(t, tc.mode, tc.action) })
	}
}

func exerciseSharedTurn(t *testing.T, mode, action string) {
	withdraw := action != "approve"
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
			seen := map[string]bool{}
			for _, v := range tools {
				tool := v.(map[string]any)
				name, _ := tool["name"].(string)
				if !toolnames.IsCommand(name) && !toolnames.IsSharedTerminal(name) || seen[name] {
					t.Errorf("unexpected callable %q", name)
				}
				seen[name] = true
			}
			if len(seen) != 7 {
				t.Errorf("missing command or shared terminal tools: %v", seen)
			}
			raw, _ := json.Marshal(body)
			for _, old := range []string{"terminal_exec", "terminal_read", "terminal_write", "terminal_terminate", "floeterm_create_session", "floeterm_observe_screen", "floeterm_send_input", "builtin.floeterm", "builtin.terminal"} {
				if strings.Contains(string(raw), old) {
					t.Errorf("stale guidance: %s", old)
				}
			}
			for _, fact := range []string{"A snapshot provides context only", "Use process_id for a command you started", "first call shared_terminal_observe_screen with the supplied terminal_ref"} {
				if !strings.Contains(string(raw), fact) {
					t.Errorf("missing command or shared terminal guidance: %s", fact)
				}
			}
			send("shared_terminal_create", map[string]any{"title": "Shared fixture"})
			return
		}
		if withdraw && n == 4 {
			expected := map[string]string{"stop": "status=sharing_stopped", "close": "status=closed"}[action]
			if !strings.Contains(fmt.Sprint(body["input"]), expected) {
				t.Error("model missed terminal withdrawal")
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
			send("shared_terminal_observe_screen", map[string]any{"terminal_ref": id})
		case 3:
			if data["cols"] != float64(80) || data["rows"] != float64(24) || data["observation_ref"] == nil {
				t.Errorf("wrong frame %v", result)
			}
			send("shared_terminal_send_input", map[string]any{"terminal_ref": id, "observation_ref": data["observation_ref"], "text": "printf 'OUT-%s\\n' 7321", "submit": true})
		case 4:
			if data["delivered_to_pty"] != true {
				t.Errorf("delivery: %v", result)
			}
			time.Sleep(100 * time.Millisecond)
			send("shared_terminal_observe_screen", map[string]any{"terminal_ref": id, "after_sequence": data["observed_sequence"], "wait_ms": 2000})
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
	_, err = svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: th.ThreadID, ClientRequestID: "shared-terminal", SubmissionMode: "steer", Input: RunInput{Text: "Use a shared terminal"}, Options: RunOptions{ToolAllowlist: []string{"command_run", "command_read_output", "command_write_stdin", "command_terminate", "shared_terminal_create", "shared_terminal_observe_screen", "shared_terminal_send_input"}, PermissionType: mode, MaxOutputTokens: 8192}})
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
			case "shared_terminal_create":
				if approvals != 1 {
					t.Fatal("unexpected create")
				}
			case "shared_terminal_send_input":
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
				if withdraw {
					svc.sharing.mu.Lock()
					rev := svc.sharing.grants[id].revision
					svc.sharing.mu.Unlock()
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
			if (!withdraw && calls.Load() != 5) || (withdraw && calls.Load() != 4) {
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
	if withdraw {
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
		v, err := r.execSharedTerminal(ctx, "shared_terminal_observe_screen", args)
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
	for _, action := range []string{"take", "give", "extend", "readonly", "continue_input"} {
		change(action, false)
	}
	change("stop", true)
	req.Revision = ""
	change("control", true)
	if e := shell.WriteData("human"); e == nil {
		t.Fatal("unattached raw write allowed")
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
	// Stopping a share cancels outstanding reads and revokes even an unused observation.
	g := b.grants[shell.ID]
	go func() { _, err := r.observeShared(ctx, g, g.ctx, g.revision, args); result <- err }()
	req.Revision = g.revision
	change("stop", true)
	if _, err := svc.TerminalSharing(ctx, meta, preview); err == nil {
		t.Fatal("preview survived stop")
	}
	select {
	case err := <-result:
		if err == nil {
			t.Fatal("revoked wait returned content")
		}
	case <-time.After(time.Second):
		t.Fatal("stop did not cancel wait")
	}
	req.Revision = ""
	change("control", true)
	if _, err := r.execSharedTerminal(ctx, "shared_terminal_send_input", map[string]any{"terminal_ref": shell.ID, "text": "stale", "observation_ref": old}); err == nil {
		t.Fatal("observation survived re-sharing")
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
	release := make(chan struct{}, 4)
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
	release <- struct{}{}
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
	release <- struct{}{}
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
	live := svc.sharing.grants[shell.ID]
	svc.sharing.mu.Unlock()
	release <- struct{}{}
	if live == nil || live.input == nil || live.history || live.task.turn == ack.TurnID || live.shell != shell {
		t.Fatal("ordinary chat lacks a fresh keyboard grant on the original shell")
	}
	waitIdle()
	v, err := svc.TerminalSharing(ctx, meta, TerminalSharingRequest{Action: "watch"})
	if err != nil {
		t.Fatal(err)
	}
	link := v.(map[string]any)["linked"].(map[string]any)[shell.ID].(map[string]any)
	if link["shared_thread"] != ack.ThreadID {
		t.Fatal("ordinary follow-up lost the thread share")
	}
	if len(v.(map[string]any)["sessions"].(map[string]any)) != 0 {
		t.Fatal("turn authority survived completion")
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

func TestSharedTerminalLiveConversationCatalog(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	meta, dir := sharedTerminalMeta(), t.TempDir()
	host := terminal.NewManager("/bin/sh", dir, t.TempDir(), nil)
	defer host.Cleanup()
	b := newTerminalSharing(host)
	svc := &Service{sharing: b}
	svc.installTerminalSharing()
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
	stop := TerminalSharingRequest{Terminal: a.ID, Thread: "one", Action: "stop", Revision: snapshot(meta, "")["linked"].(map[string]any)[a.ID].(map[string]any)["revision"].(string)}
	if _, err := svc.TerminalSharing(ctx, meta, stop); err != nil {
		t.Fatal(err)
	}
	deny(meta, stop)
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
	// A navigation link alone cannot take over another thread's share.
	move := TerminalSharingRequest{Terminal: a.ID, Thread: "one", Action: "share", Revision: links[a.ID].(map[string]any)["revision"].(string)}
	deny(meta, move)
	move.Action = "transfer"
	deny(other, move)
	unknown := move
	unknown.Thread = "unknown"
	deny(meta, unknown)
	if _, err := svc.TerminalSharing(ctx, meta, move); err != nil {
		t.Fatal(err)
	}
	deny(meta, move)
	if got := snapshot(meta, "")["linked"].(map[string]any)[a.ID].(map[string]any)["shared_thread"]; got != "one" {
		t.Fatalf("transfer failed: %v", got)
	}
	b.forgetThread("one")
	deny(meta, req)
	state = snapshot(meta, "")
	if len(state["linked"].(map[string]any)) != 1 || state["linked"].(map[string]any)[a.ID].(map[string]any)["shared_thread"] != "" {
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
		v, e := r.execSharedTerminal(ctx, toolnames.SharedTerminalObserveScreen, map[string]any{"terminal_ref": s.ID})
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
	args := map[string]any{"terminal_ref": a.ID, "observation_ref": before["observation_ref"], "text": "agent", "submit": true}
	if !r.currentTerminalInput(task.thread, task.turn, args) {
		t.Fatal("human edit blocked a current observation")
	}
	if _, err := r.execSharedTerminal(ctx, toolnames.SharedTerminalSendInput, args); err != nil {
		t.Fatal(err)
	}
	if _, err := r.execSharedTerminal(ctx, toolnames.SharedTerminalSendInput, args); err == nil {
		t.Fatal("accepted replay")
	}
	if v := observe(c); v["observation_ref"] == nil || v["input"] != true {
		t.Fatal("independent shell lost authority")
	}
	if v := observe(a); v["observation_ref"] == nil || v["input"] != true {
		t.Fatal("sharing did not survive interleaved writes")
	}
}

// A fresh HTTP response has a different LocalEntry pointer even in the same
// login. Continuing the Turn must keep the original grant and shell instance.
func TestSharedTerminalAnswerRetainsLiveGrant(t *testing.T) {
	exerciseSharedTerminalContinuation(t, false)
}

func TestSharedTerminalResumeDoesNotInheritGrant(t *testing.T) {
	exerciseSharedTerminalContinuation(t, true)
}

func exerciseSharedTerminalContinuation(t *testing.T, resume bool) {
	ctx, meta := t.Context(), sharedTerminalMeta()
	meta.LocalAppSession, meta.LocalLoginID = true, "shell-owner"
	meta.EndpointID, meta.NamespacePublicID = session.LocalEnvironmentEndpoint, session.LocalEnvironmentNamespace
	var calls atomic.Int32
	var target atomic.Value
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if tools, _ := req["tools"].([]any); len(tools) > 0 {
			switch calls.Add(1) {
			case 1:
				writeEncodingIntegrationCall(w, "user_ask", "which", `{"evidence_refs":[],"questions":[{"id":"target","header":"Target","question":"Which terminal?","response_mode":"write","is_secret":false,"write_label":"Target","write_placeholder":"Enter a target"}]}`)
				return
			case 2:
				if !strings.Contains(fmt.Sprint(tools), toolnames.SharedTerminalCreate) || !strings.Contains(fmt.Sprint(tools), toolnames.SharedTerminalSendInput) {
					t.Error("missing live terminal tools")
				}
				writeEncodingIntegrationCall(w, toolnames.SharedTerminalObserveScreen, "read-current", fmt.Sprintf(`{"terminal_ref":%q,"description":"Read the shared shell"}`, target.Load()))
				return
			case 3:
				feedback := localFeedbackWireResult(t, req, "read-current")
				data, _ := feedback["data"].(map[string]any)
				if resume {
					if data["observation_ref"] != nil || data["input"] == true || feedback["status"] != "error" {
						t.Errorf("resumed turn inherited old terminal: %v", feedback)
					}
				} else if data["terminal_ref"] != target.Load() || data["input"] != true || data["observation_ref"] == nil {
					t.Errorf("shared shell inaccessible after answer: %v", data)
				}
			}
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Checked the shell.")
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
	shell, err := host.CreateSharedShell(ctx, meta, "", "Original", opts.AgentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	target.Store(shell.ID)
	sent, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{SubmissionMode: "steer", Create: &CreateThreadRequest{ClientRequestID: "shared-answer", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess}, Input: RunInput{Text: "Check the shared terminal"}, TerminalShare: &TerminalShareIntent{Terminal: shell.ID, Input: true}})
	if err != nil {
		t.Fatal(err)
	}
	waiting := waitPreciseStopView(t, svc, sent.ThreadID, func(v flruntime.ThreadView) bool { return v.Attention.InputCount > 0 })
	answer := sharedTerminalMeta()
	answer.LocalAppSession, answer.LocalLoginID = true, meta.LocalLoginID
	answer.EndpointID, answer.NamespacePublicID = meta.EndpointID, meta.NamespacePublicID
	if resume {
		_, err = svc.StopThread(ctx, meta, sent.ThreadID, StopThreadRequest{ClientRequestID: "stop", ExpectedTurnID: waiting.TurnID.String(), ExpectedRunID: waiting.RunID.String()})
		if err != nil {
			t.Fatal(err)
		}
		stopped := waitPreciseStopView(t, svc, sent.ThreadID, func(v flruntime.ThreadView) bool { return v.Activity == flruntime.ThreadActivityIdle })
		_, err = svc.ResumeThread(ctx, answer, sent.ThreadID, ResumeThreadRequest{TurnID: stopped.TurnID, RunID: stopped.RunID})
		if err != nil {
			t.Fatal(err)
		}
		current := waitPreciseStopView(t, svc, sent.ThreadID, func(v flruntime.ThreadView) bool {
			return v.TurnID != stopped.TurnID && v.Activity == flruntime.ThreadActivityIdle
		})
		if current.Failure != nil {
			t.Fatalf("resume failed: %+v", current.Failure)
		}
	} else {
		_, err = svc.SubmitRequestUserInputResponse(ctx, answer, SubmitRequestUserInputResponseRequest{ThreadID: sent.ThreadID, Response: RequestUserInputResponse{PromptID: "which", Answers: map[string]RequestUserInputAnswer{"target": {Text: "Original"}}}})
		if err != nil {
			t.Fatal(err)
		}
		awaitMessageEditTurn(t, svc, sent.ThreadID, identity.TurnID(sent.TurnID))
	}
	if calls.Load() != 3 {
		t.Fatalf("expected a question, observation and answer, got %d calls", calls.Load())
	}
}

// A failed, closed or revoked target must not disable another terminal or
// turn an earlier observation into authority on the next user message.
// Interleave a real Stop with catalog lookup deterministically, before the
// result reaches the sharing lock. No scheduler timing or sleeps involved.
type revokeOnLookup struct {
	SharedShellHost
	target string
	stop   func()
}

func (h revokeOnLookup) SharedTerminal(ctx context.Context, meta *session.Meta, project, id string) (*termgo.Session, bool, error) {
	shell, keyboard, err := h.SharedShellHost.SharedTerminal(ctx, meta, project, id)
	if id == h.target {
		h.stop()
	}
	return shell, keyboard, err
}

func TestSharedTerminalThreadConsent(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	meta, dir := sharedTerminalMeta(), t.TempDir()
	host := terminal.NewManager("/bin/sh", dir, t.TempDir(), nil)
	defer host.Cleanup()
	b := newTerminalSharing(host)
	svc := &Service{sharing: b}
	first := terminalTask{thread: "thread", turn: "first", owner: meta.PersonalOwner(), entry: meta.LocalEntry, mode: FlowerPermissionFullAccess, input: true}
	b.tasks[first.thread] = first
	makeShell := func(write bool) *termgo.Session {
		sh, err := host.CreateSharedShell(ctx, meta, "", "same title", dir)
		if err != nil {
			t.Fatal(err)
		}
		g, err := b.grantLocked(first, sh, write, write, true)
		if err != nil {
			t.Fatal(err)
		}
		g.observation = "old"
		return sh
	}
	one, two, view := makeShell(true), makeShell(true), makeShell(false)
	b.release(first.thread, first.turn)
	key := terminalLink{first.owner, "", one.ID}
	original := b.recent[key]
	stop := TerminalSharingRequest{Action: "stop", Thread: first.thread, Terminal: one.ID, Revision: original.revision}
	launch := func(id string, who *session.Meta, mode FlowerPermissionType) string {
		t.Helper()
		r := &run{sessionMeta: who, endpointID: who.EndpointID, threadID: first.thread, host: runHostCapabilities{sharing: b, authorityThreadID: first.thread}, followTerminalShares: true, permissionType: mode}
		visible := []string{toolnames.SharedTerminalObserveScreen}
		if mode != FlowerPermissionReadonly {
			visible = append(visible, toolnames.SharedTerminalSendInput)
		}
		snapshot := &flruntime.ModelContextSnapshot{}
		err := r.shareContext(ctx, flruntime.ToolSurfaceRequest{ThreadID: identity.ThreadID(first.thread), TurnID: identity.TurnID(id)}, runToolSurface{PermissionType: mode, PermissionSnapshot: PermissionSnapshot{VisibleToolNames: visible}}, snapshot)
		if err != nil {
			t.Fatal(err)
		}
		return fmt.Sprint(snapshot.Sections)
	}
	other := *meta
	other.UserPublicID = "other"
	for i, tc := range []struct {
		user *session.Meta
		mode FlowerPermissionType
	}{{&other, first.mode}, {meta, FlowerPermissionWorkspace}, {meta, FlowerPermissionAutoApproval}} {
		data := launch(fmt.Sprint(i), tc.user, tc.mode)
		if len(b.grants) != 0 || strings.Contains(data, one.ID) {
			t.Fatal("foreign or restricted task inherited access")
		}
		b.release(first.thread, "")
	}
	read := launch("read", meta, FlowerPermissionReadonly)
	if len(b.grants) != 3 || strings.Contains(read, "input=true") || strings.Contains(read, "history=true") {
		t.Fatal(read)
	}
	b.release(first.thread, "read")
	b.host = revokeOnLookup{SharedShellHost: host, target: one.ID, stop: func() {
		if _, err := svc.TerminalSharing(ctx, meta, stop); err != nil {
			t.Fatal(err)
		}
	}}
	snapshot := launch("next", meta, first.mode)
	b.host = host
	if strings.Contains(snapshot, one.ID) || len(b.grants) != 2 || b.grants[two.ID].input == nil || b.grants[view.ID].input != nil || b.grants[two.ID].history || b.grants[two.ID].observation != "" {
		t.Fatal(snapshot)
	}
	b.release(first.thread, "next")
	share := TerminalSharingRequest{Action: "share", Thread: first.thread, Terminal: one.ID, Revision: b.recent[key].revision}
	if _, err := svc.TerminalSharing(ctx, meta, share); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.TerminalSharing(ctx, meta, stop); !errors.Is(err, ErrTerminalShareUnavailable) {
		t.Fatal("late stop affected a new share")
	}
	stop.Revision = b.recent[key].revision
	if err := host.DeleteSession(two.ID); err != nil {
		t.Fatal(err)
	}
	data := launch("last", meta, first.mode)
	if strings.Contains(data, two.ID) || len(b.grants) != 2 || b.grants[one.ID].input == nil {
		t.Fatal(data)
	}
	if _, err := svc.TerminalSharing(ctx, meta, stop); err != nil {
		t.Fatal(err)
	}
	if b.grants[one.ID] != nil || b.grants[view.ID] == nil || b.recent[key].sharedThread != "" {
		t.Fatal("idle stop racing admission failed")
	}
	b.release(first.thread, "last")
	b.release("", "")
	if len(b.recent) != 0 || len(b.grants) != 0 {
		t.Fatal("shutdown retained shares")
	}
}
