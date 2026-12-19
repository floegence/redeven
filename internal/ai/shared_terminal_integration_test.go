//go:build floeterm_native

package ai

import (
	"context"
	"encoding/json"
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
	for _, tc := range []struct {
		mode string
		take bool
	}{
		{config.AIPermissionFullAccess, false}, {config.AIPermissionApprovalRequired, false}, {config.AIPermissionApprovalRequired, true},
	} {
		t.Run(fmt.Sprintf("%s/take=%v", tc.mode, tc.take), func(t *testing.T) { exerciseSharedTurn(t, tc.mode, tc.take) })
	}
}

func exerciseSharedTurn(t *testing.T, mode string, take bool) {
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
		result := localFeedbackWireResult(t, body, fmt.Sprintf("shared-%d", n-1))
		if take && n == 4 {
			if result["error"] == nil && result["status"] != "error" {
				t.Errorf("late approval delivered: %v", result)
			}
			done()
			return
		}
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
					if _, e = svc.TerminalSharing(ctx, meta, TerminalSharingRequest{Action: "take", Thread: th.ThreadID, Turn: i.TurnID.String(), Terminal: id, Revision: rev}); e != nil {
						t.Fatal(e)
					}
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
	args["wait_ms"] = 5000
	result := make(chan error, 1)
	// Bind the pending read to the revision admitted before takeover, even
	// if the goroutine is scheduled after the user takes the keyboard.
	g := b.grants[shell.ID]
	waitCtx, rev := g.ctx, g.revision
	go func() { _, err := r.observeShared(ctx, g, waitCtx, rev, args); result <- err }()
	req.Revision = b.grants[shell.ID].revision
	change("take", true)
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
