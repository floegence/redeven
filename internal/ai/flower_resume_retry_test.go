package ai

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
)

func TestFlowerRetryFailedResumeCompactsOnceAfterRestart(t *testing.T) {
	t.Run("bound", func(t *testing.T) { testRetryFailedResume(t, false) })
	t.Run("unbound", func(t *testing.T) { testRetryFailedResume(t, true) })
}

func testRetryFailedResume(t *testing.T, historical bool) {
	var requests, summaries atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Instructions string
			Input        json.RawMessage
			Tools        []json.RawMessage
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
			http.Error(w, "invalid request", http.StatusBadRequest)
			return
		}
		reply := func(id, text string) {
			w.Header().Set("Content-Type", "text/event-stream")
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), id, text)
		}
		// A summary can retain the original tool definitions for prompt caching.
		input := string(req.Input)
		const summaryWriter = "You are a context compaction writer."
		if strings.Contains(req.Instructions, summaryWriter) || strings.Contains(input, summaryWriter) {
			if summaries.Add(1) == 1 {
				http.Error(w, `{"error":{"code":"invalid_request_error","type":"invalid_request_error","message":"injected summary failure"}}`, http.StatusBadRequest)
				return
			}
			reply("summary", "Retain the earlier research.")
			return
		}
		if len(req.Tools) == 0 {
			reply("title", "Resume recovery")
			return
		}
		switch step := requests.Add(1); step {
		case 1:
			reply("seed", "Research saved.")
		case 2:
			w.Header().Set("Content-Type", "text/event-stream")
			writeOpenAISSEJSON(w, w.(http.Flusher), map[string]any{"type": "response.output_text.delta", "delta": "PARTIAL_FINDING"})
			<-r.Context().Done()
		case 3, 4:
			if strings.Count(input, "turn_resume") != 1 || !strings.Contains(input, "PARTIAL_FINDING") {
				t.Errorf("request %d lost the stopped turn or duplicated its Resume", step)
			}
			http.Error(w, `{"error":{"code":"context_length_exceeded","type":"invalid_request_error","message":"context length exceeded"}}`, http.StatusBadRequest)
		case 5:
			if count := strings.Count(input, "turn_resume"); count != 1 {
				t.Errorf("compacted request has %d Resume instructions, want 1", count)
			}
			if !strings.Contains(input, "Retain the earlier research.") {
				t.Error("compacted request lost the summary")
			}
			reply("answer", "Research complete.")
		default:
			t.Errorf("unexpected model request %d", step)
			http.Error(w, "extra request", http.StatusBadRequest)
		}
	}))
	defer server.Close()
	ctx, meta, state := t.Context(), testSendTurnMeta(), t.TempDir()
	svc := openRealtimeTestService(t, state, server.URL)
	defer func() { _ = svc.Close() }()
	thread, err := svc.CreateThread(ctx, meta, "Resume recovery", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	id := thread.ThreadID
	if _, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: id, ClientRequestID: "seed", Input: RunInput{Text: strings.Repeat("Earlier research. ", 2500)}}); err != nil {
		t.Fatal(err)
	}
	waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
		return v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil && *v.LastOutcome == flruntime.TurnOutcomeCompleted
	})
	sent, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: id, ClientRequestID: "next", Input: RunInput{Text: "Finish the research."}})
	if err != nil {
		t.Fatal(err)
	}
	waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
		for _, item := range v.Items {
			if item.Text == "PARTIAL_FINDING" {
				return true
			}
		}
		return false
	})
	if _, err := svc.StopThread(ctx, meta, id, StopThreadRequest{ExpectedTurnID: sent.TurnID, ExpectedRunID: sent.RunID, ClientRequestID: "stop"}); err != nil {
		t.Fatal(err)
	}
	stopped := waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
		return v.Activity == flruntime.ThreadActivityIdle && v.Cancellation != nil
	})
	if _, err := svc.ResumeThread(ctx, meta, id, ResumeThreadRequest{TurnID: stopped.TurnID, RunID: stopped.RunID}); err != nil {
		t.Fatal(err)
	}
	settledAfter := func(previous identity.TurnID) flruntime.ThreadView {
		return waitPreciseStopView(t, svc, id, func(v flruntime.ThreadView) bool {
			return v.TurnID != previous && v.Activity == flruntime.ThreadActivityIdle && v.LastOutcome != nil
		})
	}
	failed := settledAfter(stopped.TurnID)
	if failed.TurnKind != flruntime.TurnKindResume || failed.Failure == nil || failed.Failure.Code != flruntime.ThreadTurnFailureProvider || summaries.Load() != 1 {
		t.Fatalf("resume failure=%+v requests=%d summaries=%d", failed.Failure, requests.Load(), summaries.Load())
	}
	key := string((flruntime.ResumeThreadInput{ThreadID: failed.ThreadID, ExpectedTurnID: stopped.TurnID, ExpectedRunID: stopped.RunID}).RequestKey())
	receipt, err := svc.threadsDB.GetExecutionAuthority(ctx, key)
	if err != nil || receipt == nil || receipt.TurnID != failed.TurnID.String() {
		t.Fatalf("resume was not bound: %v", err)
	}
	if historical {
		// Reproduce a legacy host that stopped after admitting Resume and before
		// its Agent factory could bind the staged receipt. Leave Floret untouched.
		if n, err := svc.threadsDB.DeleteExecutionAuthorities(ctx, []string{key}); err != nil || n != 1 {
			t.Fatalf("delete synthetic receipt: %v", err)
		}
		receipt.TurnID = ""
		if err := svc.threadsDB.PutExecutionAuthority(ctx, *receipt); err != nil {
			t.Fatal(err)
		}
	}
	// Reopening the same store with a fresh agent home appends a managed
	// context update after Resume. It must not displace the instruction.
	previousHome := svc.agentHomeDir
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	svc = openRealtimeTestService(t, state, server.URL)
	if svc.agentHomeDir == previousHome {
		t.Fatal("expected a changed environment after restart")
	}
	target := ResumeThreadRequest{TurnID: failed.TurnID, RunID: failed.RunID}
	if historical {
		_, supportsLookup := svc.threadRuntime.(turnRequestReader)
		detail, err := svc.GetFlowerThreadHistory(ctx, meta, id, FlowerHistoryRequest{ReadingTail: true})
		if err != nil {
			t.Fatal(err)
		}
		raw, err := json.Marshal(detail)
		if err != nil {
			t.Fatal(err)
		}
		var wire struct {
			Current struct {
				CanRetry *bool `json:"can_retry"`
			} `json:"current"`
		}
		if err := json.Unmarshal(raw, &wire); err != nil || wire.Current.CanRetry == nil || *wire.Current.CanRetry != supportsLookup || strings.Contains(string(raw), `"request_key":"`+key+`"`) {
			t.Fatalf("wrong retry presentation for request reader=%t: %v", supportsLookup, err)
		}
		foreign := *meta
		foreign.UserPublicID = "foreign"
		if _, err = svc.RetryThreadExecution(ctx, &foreign, id, target); !errors.Is(err, ErrThreadContinuationRetryUnavailable) {
			t.Fatalf("foreign: %v", err)
		}
		if _, err = svc.RetryThreadExecution(ctx, meta, id, ResumeThreadRequest{TurnID: failed.TurnID, RunID: "stale"}); !errors.Is(err, ErrRunChanged) {
			t.Fatalf("stale: %v", err)
		}
		if a, err := svc.threadsDB.GetExecutionAuthority(ctx, key); err != nil || a == nil || *a != *receipt {
			t.Fatal("reading or rejecting a retry modified the receipt")
		}
		if !supportsLookup {
			if _, err = svc.RetryThreadExecution(ctx, meta, id, target); !errors.Is(err, ErrThreadContinuationRetryUnavailable) {
				t.Fatalf("unverified history: %v", err)
			}
			return
		}
	}
	if _, err := svc.RetryThreadExecution(ctx, meta, id, target); err != nil {
		t.Fatal(err)
	}
	recovered := settledAfter(failed.TurnID)
	receipt.TurnID = failed.TurnID.String()
	if a, err := svc.threadsDB.GetExecutionAuthority(ctx, key); err != nil || a == nil || *a != *receipt {
		t.Fatal("retry lost the original frozen receipt")
	}
	if _, err = svc.RetryThreadExecution(ctx, meta, id, target); err == nil {
		t.Fatal("repeated retry was admitted")
	}
	if *recovered.LastOutcome != flruntime.TurnOutcomeCompleted || recovered.Failure != nil || requests.Load() != 5 || summaries.Load() != 2 {
		t.Fatalf("retry failure=%+v requests=%d summaries=%d", recovered.Failure, requests.Load(), summaries.Load())
	}
	detail, err := svc.GetFlowerThreadDetail(ctx, meta, id)
	if err != nil {
		t.Fatal(err)
	}
	var users, answers, compactions int
	for _, item := range detail.Current.Items {
		if item.Kind == flruntime.ThreadItemUser {
			users++
		}
		if item.TurnID == recovered.TurnID && item.Text == "Research complete." {
			answers++
		}
	}
	for _, entry := range detail.Thread.ContextCompactions {
		if entry.TurnID == recovered.TurnID.String() && entry.Status == "compacted" {
			compactions++
		}
	}
	if users != 2 || answers != 1 || compactions != 1 || detail.Thread.RunError != "" {
		t.Fatalf("users=%d answers=%d installed checkpoints=%d error=%s", users, answers, compactions, detail.Thread.RunError)
	}
}
