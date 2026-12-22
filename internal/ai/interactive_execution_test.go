package ai

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/ai/toolnames"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/documents"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/terminal"
	"github.com/google/uuid"
)

// Check the actual provider payload. A tool name mentioned in a description
// or in history is not a callable definition.
func TestInteractiveExecutionTools(t *testing.T) {
	for _, scenario := range []string{
		"edit", "edit-answer-after-restart", "answer-project", "answer", "answer-after-restart",
		"steer-waiting", "steer-after-restart", "retry", "resume", "goal",
		"approval", "approval-after-restart", "queue-now", "queue-promote",
		"queue-reconnect", "readonly", "expired",
	} {
		t.Run(scenario, func(t *testing.T) { exerciseInteractiveExecution(t, scenario) })
	}
}

func exerciseInteractiveExecution(t *testing.T, scenario string) {
	ctx := t.Context()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	meta := testSendTurnMeta()
	meta.LocalAppSession, meta.LocalLoginID = true, "interactive-owner"
	meta.EndpointID, meta.NamespacePublicID = session.LocalEnvironmentEndpoint, session.LocalEnvironmentNamespace
	meta.ChannelID, meta.FloeApp, meta.CanAdmin = "local-ui", "com.floegence.redeven.agent", true
	var expired atomic.Bool
	meta.LocalEntry = &session.LocalEntryLease{Current: func() bool { return !expired.Load() }}
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Tools []struct{ Name string }
			Input json.RawMessage
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
			http.Error(w, "bad request", 400)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flush := w.(http.Flusher)
		if len(req.Tools) == 0 {
			writeAskUserIntegrationTextResponse(w, flush, "title", "Interactive execution")
			return
		}
		n := calls.Add(1)
		var names []string
		for _, tool := range req.Tools {
			names = append(names, tool.Name)
		}
		// Project coordinators keep their dedicated routing tools across answers.
		wantLive := scenario != "answer-project"
		var unexpected []string
		for _, name := range []string{toolnames.SharedTerminalCreate, toolnames.SharedTerminalObserveScreen, toolnames.SharedTerminalSendInput, "docs_find", "docs_read", "docs_create", "docs_propose", "sheets_create", "extension_query", "extension_change"} {
			want := wantLive
			if scenario == "readonly" && n > 1 {
				want = slices.Contains([]string{toolnames.SharedTerminalObserveScreen, "docs_find", "docs_read", "extension_query"}, name)
			}
			if slices.Contains(names, name) != want {
				unexpected = append(unexpected, name)
			}
		}
		if len(unexpected) > 0 {
			t.Errorf("provider request %d want live tools=%v, unexpected visibility %v", n, wantLive, unexpected)
		}
		if strings.HasPrefix(scenario, "edit") && n == 2 && !strings.Contains(string(req.Input), "Check the tools again") {
			t.Error("provider did not receive the canonical edit")
		}
		if scenario == "edit-answer-after-restart" && n == 2 || n == 1 && (strings.HasPrefix(scenario, "answer") || strings.HasPrefix(scenario, "steer") || scenario == "expired" || scenario == "readonly") {
			writeEncodingIntegrationCall(w, "user_ask", "ask-target", `{"evidence_refs":[],"questions":[{"id":"target","header":"Target","question":"Which target?","response_mode":"write","is_secret":false,"write_label":"Target","write_placeholder":"Enter a target"}]}`)
			return
		}
		if n == 1 {
			switch scenario {
			case "approval", "approval-after-restart":
				writeEncodingIntegrationCall(w, "command_run", "review-command", `{"command":"printf test","yield_ms":10000}`)
				return
			case "retry":
				http.Error(w, `{"error":{"code":"invalid_request_error","message":"injected failure"}}`, 400)
				return
			case "resume", "queue-now", "queue-promote", "queue-reconnect":
				writeOpenAISSEJSON(w, flush, map[string]any{"type": "response.output_text.delta", "delta": "PARTIAL"})
				<-r.Context().Done()
				return
			case "goal":
				writeEncodingIntegrationCall(w, "goal_manage", "review", `{"operation":"review","expected_version":1,"outcome":"completed","evidence":"Checked the tools."}`)
				return
			}
		}
		writeAskUserIntegrationTextResponse(w, flush, fmt.Sprintf("done-%d", n), "Finished.")
	}))
	defer server.Close()
	opts := encodingIntegrationOptions(t, server.URL, &encodingComputerExecutor{})
	host := terminal.NewManager("/bin/sh", opts.AgentHomeDir, t.TempDir(), opts.Logger)
	defer host.Cleanup()
	opts.SharedShells = host
	projectStore, err := projects.Open(filepath.Join(opts.StateDir, "projects.sqlite"))
	must(err)
	defer projectStore.Close()
	opts.ProjectThreads = projectStore
	opts.Documents, err = documents.Open(filepath.Join(opts.StateDir, "docs.sqlite"))
	must(err)
	defer opts.Documents.Close()
	var currentSession atomic.Pointer[session.Meta]
	currentSession.Store(meta)
	opts.ResolveExtensionSession = func(channel string) (*session.Meta, bool) {
		live := currentSession.Load()
		return live, channel == live.ChannelID
	}
	svc, err := NewService(opts)
	must(err)
	defer func() { _ = svc.Close() }()
	mode := config.AIPermissionFullAccess
	if strings.HasPrefix(scenario, "approval") {
		mode = config.AIPermissionApprovalRequired
	}
	createCtx, createKey := ctx, "new"
	if scenario == "answer-project" {
		owner := meta.PersonalOwner()
		project, err := projectStore.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Atlas"})
		must(err)
		ctx = WithProjectScope(ctx, project, owner)
		workspace, err := projectStore.Workspace(ctx, owner, project)
		must(err)
		role := workspace.Roles[0]
		createKey = uuid.NewString()
		digest := sha256.Sum256([]byte(createKey))
		createCtx = WithProjectThreadCreation(ctx, project, role.ID, role.Version, createKey, digest[:])
	}
	th, err := svc.CreateThreadWithOptions(createCtx, meta, CreateThreadRequest{ClientRequestID: createKey, ModelID: "openai/gpt-5-mini", PermissionType: mode})
	must(err)
	id := th.ThreadID
	if scenario == "goal" {
		goal := ThreadGoalRequest{StorageGeneration: svc.storageGeneration, ClientRequestID: "submit-goal", ThreadID: id, Operation: "submit", Text: "Check the tools"}
		_, view, err := svc.ManageThreadGoal(ctx, meta, goal)
		must(err)
		awaitMessageEditTurn(t, svc, id, view.TurnID)
		_, _, err = svc.ManageThreadGoal(ctx, meta, goal)
		must(err)
	} else {
		start, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: id, ClientRequestID: "start", SubmissionMode: "steer", Input: RunInput{Text: "Check the tools"}})
		must(err)
		if strings.HasPrefix(scenario, "edit") {
			awaitMessageEditTurn(t, svc, id, identity.TurnID(start.TurnID))
			draft, err := svc.GetMessageEditDraft(ctx, meta, id)
			must(err)
			edit := EditMessageRequest{StorageGeneration: svc.storageGeneration, ClientRequestID: "edit", ItemID: draft.ItemID, Content: EditQueuedContent{ExpectedInputFingerprint: draft.InputFingerprint, Text: "Check the tools again"}}
			ack, err := svc.EditLastUserMessage(ctx, meta, id, edit)
			must(err)
			start.TurnID = ack.TurnID.String()
			if scenario == "edit" {
				awaitMessageEditTurn(t, svc, id, ack.TurnID)
				_, err = svc.EditLastUserMessage(ctx, meta, id, edit)
				must(err)
			}
		}
		switch scenario {
		case "edit-answer-after-restart", "readonly", "answer-project", "answer", "answer-after-restart", "steer-waiting", "steer-after-restart", "expired", "approval", "approval-after-restart":
			waiting := waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool { return v.Attention.InputCount+v.Attention.ApprovalCount > 0 })
			if scenario == "readonly" {
				must(svc.SetThreadPermissionType(ctx, meta, id, config.AIPermissionReadonly))
			}
			if scenario == "expired" {
				expired.Store(true)
			}
			if strings.HasSuffix(scenario, "after-restart") {
				must(svc.Close())
				// Desktop private channels can change without changing the owner.
				if scenario != "approval-after-restart" {
					meta.ChannelID = "reconnected"
				}
				svc, err = NewService(opts)
				must(err)
				// Inspect the unattended recovery path before any new user action.
				recovered, err := svc.restoreFloretEffectRequest(ctx, flruntime.AgentRequest{ThreadID: waiting.ThreadID, TurnID: waiting.TurnID, CanonicalTurnInput: flruntime.UserInput{Text: "Saved input"}})
				must(err)
				if liveInteractivePrincipal(&recovered.meta) || recovered.meta.LocalEntry != nil || recovered.meta.CanAdmin || recovered.meta.FloeApp != "" {
					t.Fatal("persisted identity restored live privileges")
				}
			}
			if strings.HasPrefix(scenario, "approval") {
				approval := SubmitFlowerApprovalRequest{ThreadID: id, InteractionID: waiting.Interactions[0].ID, Approved: scenario == "approval-after-restart"}
				if scenario == "approval" {
					other := *meta
					other.LocalLoginID = "another-login"
					if _, err := svc.SubmitFlowerApproval(&other, approval); !errors.Is(err, threadstore.ErrExecutionAuthorityConflict) && !errors.Is(err, errRWXPermissionDenied) {
						t.Fatalf("another login resolved approval: %v", err)
					}
				}
				_, err = svc.SubmitFlowerApproval(meta, approval)
				if scenario == "approval-after-restart" {
					if !errors.Is(err, ErrApprovalConflict) || calls.Load() != 1 {
						t.Fatalf("shutdown approval revived: %v, requests=%d", err, calls.Load())
					}
					return
				}
				must(err)
			} else if strings.HasPrefix(scenario, "steer") {
				steer := SendUserTurnRequest{ThreadID: id, ClientRequestID: "steer", SubmissionMode: "steer", Input: RunInput{Text: "Use the test target"}}
				other := *meta
				other.LocalLoginID = "another-login"
				if _, err := svc.SendUserTurn(ctx, &other, steer); !errors.Is(err, threadstore.ErrExecutionAuthorityConflict) && !errors.Is(err, errRWXPermissionDenied) {
					t.Fatalf("another login steered: %v", err)
				}
				_, err = svc.SendUserTurn(ctx, meta, steer)
				must(err)
			} else {
				response := SubmitRequestUserInputResponseRequest{ThreadID: id, Response: RequestUserInputResponse{PromptID: "ask-target", Answers: map[string]RequestUserInputAnswer{"target": {Text: "test"}}}}
				other := *meta
				other.LocalLoginID = "another-login"
				if _, err := svc.SubmitRequestUserInputResponse(ctx, &other, response); !errors.Is(err, threadstore.ErrExecutionAuthorityConflict) && !errors.Is(err, errRWXPermissionDenied) {
					t.Fatalf("another login answered: %v", err)
				}
				if scenario == "answer" {
					stale := *meta
					stale.LocalEntry = &session.LocalEntryLease{Current: func() bool { return false }}
					if _, err := svc.SubmitRequestUserInputResponse(ctx, &stale, response); !errors.Is(err, threadstore.ErrExecutionAuthorityConflict) && !errors.Is(err, errRWXPermissionDenied) {
						t.Fatalf("expired login used a different live lease: %v", err)
					}
				}
				_, err = svc.SubmitRequestUserInputResponse(ctx, meta, response)
				if scenario == "expired" {
					if !errors.Is(err, errRWXPermissionDenied) || calls.Load() != 1 {
						t.Fatalf("expired session resumed: %v", err)
					}
					return
				}
				must(err)
			}
			awaitMessageEditTurn(t, svc, id, identity.TurnID(start.TurnID))
		case "retry", "resume", "queue-now", "queue-promote", "queue-reconnect":
			var queued SendUserTurnResponse
			if scenario != "retry" {
				waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
					for _, item := range v.Items {
						if item.Text == "PARTIAL" {
							return true
						}
					}
					return false
				})
				if strings.HasPrefix(scenario, "queue-") {
					queued, err = svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: id, ClientRequestID: "later", Input: RunInput{Text: "Queued check"}})
					must(err)
					if queued.QueueID == "" {
						t.Fatal("expected queued input")
					}
				}
				_, err = svc.StopThread(ctx, meta, id, StopThreadRequest{ExpectedTurnID: start.TurnID, ExpectedRunID: start.RunID, ClientRequestID: "stop"})
				must(err)
			}
			prior := waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
				return v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil
			})
			target := ResumeThreadRequest{TurnID: prior.TurnID, RunID: prior.RunID}
			other := *meta
			other.LocalLoginID = "another-login"
			if scenario == "resume" {
				_, err = svc.ResumeThread(ctx, &other, id, target)
			} else if scenario == "retry" {
				if allowed := svc.flowerViewRetry(ctx, meta, prior); allowed == nil || !*allowed {
					t.Fatal("original login cannot see Retry")
				}
				if allowed := svc.flowerViewRetry(ctx, &other, prior); allowed == nil || *allowed {
					t.Fatal("unrelated login was offered Retry")
				}
				_, err = svc.RetryThreadExecution(ctx, &other, id, target)
			}
			if (scenario == "resume" || scenario == "retry") && !errors.Is(err, ErrThreadContinuationRetryUnavailable) {
				t.Fatalf("another login continued: %v", err)
			}
			switch scenario {
			case "queue-now", "queue-promote", "queue-reconnect":
				if scenario == "queue-reconnect" {
					expired.Store(true)
					fresh := *meta
					fresh.LocalEntry = &session.LocalEntryLease{Current: func() bool { return true }}
					meta = &fresh
					currentSession.Store(meta)
				} else {
					must(svc.Close())
					meta.ChannelID = "reconnected"
					svc, err = NewService(opts)
					must(err)
				}
				submit := svc.PromoteQueuedInput
				if scenario == "queue-now" {
					submit = svc.SendQueuedInputNow
				}
				other := *meta
				other.LocalLoginID = "another-login"
				if _, err := submit(ctx, &other, id, queued.QueueID); !errors.Is(err, threadstore.ErrExecutionAuthorityConflict) && !errors.Is(err, errRWXPermissionDenied) {
					t.Fatalf("another login submitted queued input: %v", err)
				}
				_, err = submit(ctx, meta, id, queued.QueueID)
			case "resume":
				_, err = svc.ResumeThread(ctx, meta, id, target)
			default:
				_, err = svc.RetryThreadExecution(ctx, meta, id, target)
			}
			must(err)
			current := waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
				return v.TurnID != prior.TurnID && v.Activity == flruntime.ThreadActivityIdle
			})
			if current.Failure != nil {
				t.Fatalf("continuation failed: %+v", current.Failure)
			}
			if scenario == "resume" {
				_, err = svc.ResumeThread(ctx, meta, id, target)
				must(err)
			}
		}
	}
	wantCalls := int32(2)
	if scenario == "edit-answer-after-restart" {
		wantCalls++
	}
	if calls.Load() != wantCalls {
		t.Errorf("got %d provider calls, want %d", calls.Load(), wantCalls)
	}
	svc.floretEffects.mu.Lock()
	defer svc.floretEffects.mu.Unlock()
	if len(svc.floretEffects.pending) != 0 {
		t.Error("unconsumed execution after settlement or replay")
	}
}

func TestInteractiveExecutionLeaseScope(t *testing.T) {
	a := newFloretEffectAdapter()
	meta := testSendTurnMeta()
	meta.ChannelID, meta.FloeApp = "local-ui", "com.floegence.redeven.agent"
	meta.LocalEntry = &session.LocalEntryLease{Current: func() bool { return true }}
	discard := a.stageSession("thread", "request", meta)
	a.stageSession("thread", "request", meta)()
	if len(a.pending) != 1 {
		t.Fatal("duplicate discarded the original command")
	}
	discard()
	a.put("thread", "queued", floretEffectRequest{meta: *meta, req: SendUserTurnRequest{ClientRequestID: "queued"}})
	a.stageSession("thread", "queued", meta)()
	if a.pending[floretEffectRequestKey("thread", "queued")].req.ClientRequestID != "queued" {
		t.Fatal("duplicate submission lost the queued command")
	}
	a.dropThread("thread")
	if len(a.pending) != 0 {
		t.Fatal("thread deletion retained a command")
	}
}
