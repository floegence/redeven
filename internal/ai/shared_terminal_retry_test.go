//go:build floeterm_native

package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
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

// Simulate losing access after reservation, before the first provider snapshot.
type retryShellHost struct {
	*terminal.Manager
	revokeAt atomic.Int32
}

func (h *retryShellHost) SharedTerminal(ctx context.Context, meta *session.Meta, project, id string) (*termgo.Session, bool, error) {
	if h.revokeAt.Load() > 0 && h.revokeAt.Add(-1) == 0 {
		return nil, false, terminal.ErrSessionNotFound
	}
	return h.Manager.SharedTerminal(ctx, meta, project, id)
}

func TestSharedTerminalRetry(t *testing.T) {
	for _, scenario := range []string{"original", "legacy", "replaced", "without", "readonly", "lost-before-observation"} {
		t.Run(scenario, func(t *testing.T) { exerciseTerminalRetry(t, scenario) })
	}
}

func exerciseTerminalRetry(t *testing.T, scenario string) {
	ctx, meta := t.Context(), sharedTerminalMeta()
	var calls atomic.Int32
	var recoverNow atomic.Bool
	var shellID atomic.Value
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		tools, _ := body["tools"].([]any)
		w.Header().Set("Content-Type", "text/event-stream")
		if len(tools) > 0 {
			n := calls.Add(1)
			if !recoverNow.Load() {
				http.Error(w, `{"error":{"code":"invalid_request_error","message":"injected failure"}}`, 400)
				return
			}
			if n > 3 || !strings.Contains(fmt.Sprint(body["input"]), "inspect the original shell") {
				t.Errorf("unexpected retry request %d", n)
			}
			if scenario == "without" {
				if !strings.Contains(fmt.Sprint(tools), "extension_query") {
					t.Error("retry without terminal lost unrelated live tools")
				}
				if strings.Contains(fmt.Sprint(tools), "shared_terminal_send_input") {
					t.Error("without sharing retained keyboard tools")
				}
				writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Recovered without a terminal.")
				return
			}
			if n == 2 {
				if !strings.Contains(fmt.Sprint(body["input"]), "Shared again for this retry.") {
					t.Error("model missing fresh observation guidance")
				}
				args, _ := json.Marshal(map[string]any{"terminal_ref": shellID.Load(), "description": "Read the original shell"})
				writeEncodingIntegrationCall(w, "shared_terminal_observe_screen", "retry-observation", string(args))
				return
			}
			result := localFeedbackWireResult(t, body, "retry-observation")
			data, _ := result["data"].(map[string]any)
			writable := scenario != "readonly"
			if data["terminal_ref"] != shellID.Load() || data["input"] != writable || (data["observation_ref"] != nil) != writable {
				t.Errorf("wrong live observation or input authority: %v", result)
			}
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Recovered.")
	}))
	defer server.Close()
	opts := encodingIntegrationOptions(t, server.URL, &encodingComputerExecutor{})
	host := terminal.NewManager("/bin/sh", opts.AgentHomeDir, t.TempDir(), opts.Logger)
	defer host.Cleanup()
	live := &retryShellHost{Manager: host}
	opts.SharedShells = live
	opts.ResolveExtensionSession = func(channel string) (*session.Meta, bool) { return meta, channel == meta.ChannelID }
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = svc.Close() }()
	shell, err := host.CreateSharedShell(ctx, meta, "", "Original", opts.AgentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	shellID.Store(shell.ID)
	ack, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{SubmissionMode: "steer", Create: &CreateThreadRequest{ClientRequestID: "shared-retry", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess}, Input: RunInput{Text: "inspect the original shell"}, TerminalShare: &TerminalShareIntent{Terminal: shell.ID, Input: true}})
	if err != nil {
		t.Fatal(err)
	}
	id := ack.ThreadID
	settled := func(previous string) flruntime.ThreadView {
		return waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
			return v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil && v.TurnID.String() != previous
		})
	}
	failed := settled("")
	if failed.Failure == nil || failed.Failure.Code != flruntime.ThreadTurnFailureProvider {
		t.Fatalf("first failure %+v", failed.Failure)
	}
	if _, err = svc.RetryThreadContinuation(ctx, meta, id); !errors.Is(err, ErrTerminalShareUnavailable) {
		if err == nil {
			t.Fatalf("retry admitted without live consent: %+v", settled(failed.TurnID.String()).Failure)
		}
		t.Fatal(err)
	}

	var prompt *TerminalRetryRequired
	if !errors.As(err, &prompt) || prompt.Reason != "available" || len(prompt.Targets) != 1 || !prompt.Targets[0].Original || !prompt.Targets[0].Input || prompt.Targets[0].Terminal != shell.ID {
		t.Fatalf("unexpected prompt %+v, %v", prompt, err)
	}
	if current := settled(""); current.TurnID != failed.TurnID || calls.Load() != 1 {
		t.Fatal("consent prompt advanced the thread")
	}
	retry := RetryThreadRequest{TurnID: failed.TurnID, RunID: failed.RunID, Terminal: &TerminalRetryChoice{Mode: "share", Terminal: shell.ID, Input: true}}

	denied := func(choice RetryThreadRequest, principal *session.Meta, reason string) {
		t.Helper()
		_, err := svc.RetryThread(ctx, principal, id, choice)
		var prompt *TerminalRetryRequired
		if !errors.As(err, &prompt) || prompt.Reason != reason {
			t.Fatalf("expected %s, got %+v (%v)", reason, prompt, err)
		}
		if current := settled(""); current.TurnID != failed.TurnID || calls.Load() != 1 {
			t.Fatal("denied share advanced execution")
		}
	}
	switch scenario {
	case "lost-before-observation":
		live.revokeAt.Store(2)
		if _, err := svc.RetryThread(ctx, meta, id, retry); err != nil {
			t.Fatal(err)
		}
		failed = settled(failed.TurnID.String())
		detail, err := svc.GetFlowerThreadDetail(ctx, meta, id)
		if err != nil || detail.Thread.RunErrorCode != runErrorCodeTerminalShare || calls.Load() != 1 {
			t.Fatalf("unavailable snapshot: %v, %+v", err, failed.Failure)
		}
		retry.TurnID, retry.RunID = failed.TurnID, failed.RunID
	case "original":
		otherProject := WithProjectScope(ctx, "another-project", meta.PersonalOwner())
		if _, err := svc.RetryThread(otherProject, meta, id, retry); !errors.Is(err, ErrTerminalShareUnavailable) {
			t.Fatalf("wrong project: %v", err)
		}
		old := retry
		old.RunID = "stale"
		if _, err := svc.RetryThread(ctx, meta, id, old); !errors.Is(err, ErrRunChanged) {
			t.Fatalf("stale run: %v", err)
		}
		other := *meta
		other.UserPublicID = "other"
		if _, err := svc.RetryThread(ctx, &other, id, retry); !errors.Is(err, ErrThreadContinuationRetryUnavailable) {
			t.Fatalf("other user: %v", err)
		}
		expired := *meta
		expired.LocalEntry = &session.LocalEntryLease{Current: func() bool { return false }}
		denied(retry, &expired, "permission")
		if _, err := svc.sharing.prepare(ctx, meta, SendUserTurnRequest{ThreadID: "another", TerminalShare: &TerminalShareIntent{Terminal: shell.ID}}, FlowerPermissionFullAccess); !errors.Is(err, ErrTerminalShareUnavailable) {
			t.Fatalf("idle share stolen: %v", err)
		}
		occupied, err := svc.sharing.prepare(ctx, meta, SendUserTurnRequest{ThreadID: id, TerminalShare: &TerminalShareIntent{Terminal: shell.ID}}, FlowerPermissionFullAccess)
		if err != nil {
			t.Fatal(err)
		}
		denied(retry, meta, "busy")
		occupied.abort()
	case "legacy", "replaced", "without":
		failed = legacyTerminalFailures(t, svc, failed, 2)
		if err := svc.Close(); err != nil {
			t.Fatal(err)
		}
		svc, err = NewService(opts)
		if err != nil {
			t.Fatal(err)
		}
		detail, err := svc.GetFlowerThreadDetail(ctx, meta, id)
		if err != nil || detail.Thread.RunErrorCode != runErrorCodeTerminalShare || detail.Current.TurnID != failed.TurnID {
			t.Fatalf("legacy projection: %v, %+v", err, detail)
		}
		if _, err := svc.RetryThread(ctx, meta, id, retry); !errors.Is(err, ErrRunChanged) {
			t.Fatalf("obsolete consent: %v", err)
		}
		retry.RunID, retry.TurnID = failed.RunID, failed.TurnID
		if scenario != "legacy" {
			if err := host.DeleteSession(shell.ID); err != nil {
				t.Fatal(err)
			}
			replacement, err := host.CreateSharedShell(ctx, meta, "", "Other", opts.AgentHomeDir)
			if err != nil {
				t.Fatal(err)
			}
			denied(retry, meta, "unavailable")
			if scenario == "replaced" {
				shellID.Store(replacement.ID)
				retry.Terminal.Terminal = replacement.ID
			} else {
				retry.Terminal = &TerminalRetryChoice{Mode: "without"}
			}
		}
	case "readonly":
		if err := svc.SetThreadPermissionType(ctx, meta, id, config.AIPermissionReadonly); err != nil {
			t.Fatal(err)
		}
		denied(retry, meta, "available")
		retry.Terminal.Input = false
	}
	recoverNow.Store(true)
	if _, err = svc.RetryThread(ctx, meta, id, retry); err != nil {
		t.Fatal(err)
	}
	recovered := settled(failed.TurnID.String())
	want := int32(3)
	if scenario == "without" {
		want = 2
	}
	if recovered.Failure != nil || *recovered.LastOutcome != flruntime.TurnOutcomeCompleted || calls.Load() != want {
		t.Fatalf("recovery=%+v calls=%v", recovered.Failure, calls.Load())
	}
}

// Exercise the released path through Floret's public API. Copying the receipt
// without a live reservation fails before the provider sees a request.
func legacyTerminalFailures(t *testing.T, svc *Service, failed flruntime.ThreadView, count int) flruntime.ThreadView {
	t.Helper()
	ctx, id := t.Context(), failed.ThreadID.String()
	for i := range count {
		source, err := svc.threadsDB.GetExecutionAuthorityByTurn(ctx, id, failed.TurnID.String())
		if err != nil || source == nil {
			t.Fatalf("source authority: %v", err)
		}
		key := fmt.Sprintf("old-retry-%d", i)
		if err := svc.persistExecutionAuthorityRecord(ctx, source, key, failed.TurnID.String()); err != nil {
			t.Fatal(err)
		}
		ack, err := svc.threadRuntime.(flruntime.ThreadCommandService).RetryAck(ctx, flruntime.RetryInput{ThreadID: failed.ThreadID, SourceTurnID: failed.TurnID, RequestKey: flruntime.RequestKey(key)})
		if err != nil {
			t.Fatal(err)
		}
		if err := svc.persistExecutionAuthorityRecord(ctx, source, key, ack.TurnID.String()); err != nil {
			t.Fatal(err)
		}
		previous := failed.TurnID
		failed = waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
			return v.TurnID != previous && v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil
		})
		if failed.Failure == nil || failed.Failure.Code != flruntime.ThreadTurnFailureEngineContract || failed.Failure.Message != ErrTerminalShareUnavailable.Error() {
			t.Fatalf("legacy failure: %+v", failed.Failure)
		}
	}
	return failed
}

// Confirmed input belongs to the original turn even when the next request
// exhausts provider recovery. Retry must carry the result and not write again.
func TestSharedTerminalRetryAfterBadGateway(t *testing.T) {
	ctx, meta := t.Context(), sharedTerminalMeta()
	var recoverNow atomic.Bool
	var calls, recovered atomic.Int32
	var shellID atomic.Value
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if tools, _ := body["tools"].([]any); len(tools) > 0 {
			send := func(name, id string, args map[string]any) {
				args["terminal_ref"] = shellID.Load()
				args["description"] = "Shared terminal retry fixture"
				raw, _ := json.Marshal(args)
				writeEncodingIntegrationCall(w, name, id, string(raw))
			}
			switch calls.Add(1) {
			case 1:
				send("shared_terminal_observe_screen", "initial-observation", map[string]any{})
				return
			case 2:
				result := localFeedbackWireResult(t, body, "initial-observation")
				data, _ := result["data"].(map[string]any)
				send("shared_terminal_send_input", "initial-input", map[string]any{"observation_ref": data["observation_ref"], "text": "printf x >> retry-marker", "submit": true})
				return
			default:
				result := localFeedbackWireResult(t, body, "initial-input")
				if data, _ := result["data"].(map[string]any); data["delivered_to_pty"] != true {
					t.Errorf("lost confirmed input %v", result)
				}
				if !recoverNow.Load() {
					http.Error(w, `{"error":{"code":"server_is_overloaded","message":"overloaded"}}`, http.StatusBadGateway)
					return
				}
				recovered.Add(1)
			}
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Recovered.")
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
	shellID.Store(shell.ID)
	ack, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{SubmissionMode: "steer", Create: &CreateThreadRequest{ClientRequestID: "retry-confirmed", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess}, Input: RunInput{Text: "Use the original shell once"}, TerminalShare: &TerminalShareIntent{Terminal: shell.ID, Input: true}})
	if err != nil {
		t.Fatal(err)
	}
	id := ack.ThreadID
	waitForAskUserIntegrationThread(t, svc, meta, id, func(v *ThreadView) bool { return v.RunStatus == "failed" }, 45*time.Second)
	failed, err := svc.threadRuntime.View(ctx, identity.ThreadID(id))
	if err != nil || failed.Failure == nil || failed.Failure.Code != flruntime.ThreadTurnFailureProvider || calls.Load() < 3 {
		t.Fatalf("provider failure: %v %+v", err, failed.Failure)
	}
	before := calls.Load()
	failed = legacyTerminalFailures(t, svc, failed, 23)
	if calls.Load() != before {
		t.Fatal("failed preparations reached the provider")
	}
	recoverNow.Store(true)
	if _, err = svc.RetryThread(ctx, meta, id, RetryThreadRequest{TurnID: failed.TurnID, RunID: failed.RunID, Terminal: &TerminalRetryChoice{Mode: "share", Terminal: shell.ID, Input: true}}); err != nil {
		t.Fatal(err)
	}
	view := waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
		return v.TurnID != failed.TurnID && v.Activity == flruntime.ThreadActivityIdle
	})
	if view.Failure != nil || recovered.Load() != 1 {
		t.Fatalf("failed to recover: %+v, requests=%d", view.Failure, recovered.Load())
	}
	if raw, err := os.ReadFile(filepath.Join(opts.AgentHomeDir, "retry-marker")); err != nil || string(raw) != "x" {
		t.Fatalf("marker %q: %v", raw, err)
	}
}
