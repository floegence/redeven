package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

func TestFlowerPreciseStopPreservesStreamingContextAndRejectsRollover(t *testing.T) {
	t.Run("explicit_message", func(t *testing.T) { testFlowerPreciseStop(t, false, false) })
	t.Run("resume", func(t *testing.T) { testFlowerPreciseStop(t, true, false) })
	t.Run("resume_switched_model", func(t *testing.T) { testFlowerPreciseStop(t, true, true) })
}

func testFlowerPreciseStop(t *testing.T, resume, switchModel bool) {
	var calls atomic.Int32
	requests := make(chan map[string]any, 8)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request map[string]any
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		if tools, _ := request["tools"].([]any); len(tools) == 0 {
			writeAskUserIntegrationTextResponse(w, flusher, "title", "Stop context")
			return
		}
		step := calls.Add(1)
		requests <- request
		if step == 2 {
			writeAskUserIntegrationTextResponse(w, flusher, "complete", "Continued.")
			return
		}
		writeOpenAISSEJSON(w, flusher, map[string]any{"type": "response.output_text.delta", "delta": "## Partial\n```go\nSTOP_PREFIX 🌸"})
		<-r.Context().Done()
	}))
	defer server.Close()
	state := t.TempDir()
	svc := openRealtimeTestService(t, state, server.URL)
	defer func() { _ = svc.Close() }()
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Stop context", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	first, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: "first", Input: RunInput{Text: "work"}})
	if err != nil {
		t.Fatal(err)
	}
	if model := (<-requests)["model"]; model != "gpt-5-mini" {
		t.Fatalf("first provider model=%v", model)
	}
	waitPreciseStopView(t, svc, thread.ThreadID, func(view flruntime.ThreadView) bool {
		for _, item := range view.Items {
			if strings.Contains(item.Text, "STOP_PREFIX") {
				return true
			}
		}
		return false
	})
	stop := StopThreadRequest{ExpectedTurnID: first.TurnID, ExpectedRunID: first.RunID, ClientRequestID: "stop-first"}
	if response, err := svc.StopThread(t.Context(), meta, thread.ThreadID, stop); err != nil || !response.OK {
		t.Fatalf("stop=%+v err=%v", response, err)
	}
	terminal := waitPreciseStopView(t, svc, thread.ThreadID, func(v flruntime.ThreadView) bool { return v.Activity == flruntime.ThreadActivityIdle })
	if terminal.LastOutcome == nil || *terminal.LastOutcome != flruntime.TurnOutcomeCancelled {
		t.Fatalf("terminal=%+v", terminal)
	}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	svc = openRealtimeTestServiceWithActivation(t, state, server.URL, false, config.AIProviderModel{ModelName: "gpt-5.2"})
	if switchModel {
		if err := svc.SetThreadModel(t.Context(), meta, thread.ThreadID, "openai/gpt-5.2"); err != nil {
			t.Fatal(err)
		}
		if err := svc.SetThreadReasoningSelection(t.Context(), meta, thread.ThreadID, config.AIReasoningSelection{Level: "high"}); err != nil {
			t.Fatal(err)
		}
	}
	if resume {
		target := ResumeThreadRequest{TurnID: identity.TurnID(first.TurnID), RunID: identity.RunID(first.RunID)}
		if switchModel {
			settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, thread.ThreadID)
			if err != nil {
				t.Fatal(err)
			}
			stale := settings.SettingsUpdatedAtUnixMs - 1
			target.ExpectedSettingsRevision = &stale
			if _, err := svc.ResumeThread(t.Context(), meta, thread.ThreadID, target); !errors.Is(err, ErrRunChanged) {
				t.Fatalf("resume with stale settings: %v", err)
			}
			target.ExpectedSettingsRevision = &settings.SettingsUpdatedAtUnixMs
		}
		if _, err := svc.ResumeThread(t.Context(), meta, thread.ThreadID, ResumeThreadRequest{TurnID: target.TurnID, RunID: "stale"}); !errors.Is(err, flruntime.ErrRequestConflict) {
			t.Fatalf("stale resume: %v", err)
		}
		foreign := *meta
		foreign.UserPublicID = "foreign"
		if _, err := svc.ResumeThread(t.Context(), &foreign, thread.ThreadID, target); err == nil {
			t.Fatal("resume accepted foreign caller")
		}
		for range 2 {
			if _, err := svc.ResumeThread(t.Context(), meta, thread.ThreadID, target); err != nil {
				t.Fatal(err)
			}
		}
	} else if _, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: "next", Input: RunInput{Text: "continue"}}); err != nil {
		t.Fatal(err)
	}
	var nextRequest map[string]any
	select {
	case nextRequest = <-requests:
	case <-time.After(8 * time.Second):
		view, _ := svc.threadRuntime.View(t.Context(), identity.ThreadID(thread.ThreadID))
		t.Fatalf("no provider continuation: %+v", view.Failure)
	}
	encoded, err := json.Marshal(nextRequest["input"])
	if err != nil {
		t.Fatal(err)
	}
	if switchModel {
		reasoning, _ := nextRequest["reasoning"].(map[string]any)
		if nextRequest["model"] != "gpt-5.2" || reasoning["effort"] != "high" || nextRequest["previous_response_id"] != nil {
			t.Fatalf("continuation model=%v reasoning=%v previous_response_id=%v", nextRequest["model"], reasoning, nextRequest["previous_response_id"])
		}
	}
	if !strings.Contains(string(encoded), "STOP_PREFIX") || !strings.Contains(string(encoded), "turn_interruption") || !strings.Contains(string(encoded), first.RunID) {
		t.Fatalf("next provider input lost interrupted history: %s", encoded)
	}
	if resume && !strings.Contains(string(encoded), "turn_resume") {
		t.Fatalf("missing explicit resume: %s", encoded)
	}
	continued := waitPreciseStopView(t, svc, thread.ThreadID, func(v flruntime.ThreadView) bool {
		return v.Activity == flruntime.ThreadActivityIdle && v.TurnID.String() != first.TurnID
	})
	if resume {
		users := 0
		for _, item := range continued.Items {
			if item.Kind == flruntime.ThreadItemUser {
				users++
			}
		}
		if users != 1 || calls.Load() != 2 {
			t.Fatalf("user items=%d provider calls=%d", users, calls.Load())
		}
	}
	third, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: "third", Input: RunInput{Text: "more"}})
	if err != nil {
		t.Fatal(err)
	}
	<-requests
	delayed := stop
	delayed.ClientRequestID = "delayed"
	if _, err := svc.StopThread(t.Context(), meta, thread.ThreadID, delayed); !errors.Is(err, flruntime.ErrRequestConflict) {
		t.Fatalf("delayed stop=%v", err)
	}
	if _, err := svc.StopThread(t.Context(), meta, thread.ThreadID, stop); err != nil {
		t.Fatal(err)
	}
	current, err := svc.threadRuntime.View(t.Context(), identity.ThreadID(thread.ThreadID))
	if err != nil {
		t.Fatal(err)
	}
	if current.RunID.String() != third.RunID || current.Activity != flruntime.ThreadActivityActive || current.Cancellation != nil {
		t.Fatalf("old stop affected new execution: %+v", current)
	}
	if _, err := svc.StopThread(t.Context(), meta, thread.ThreadID, StopThreadRequest{ExpectedTurnID: third.TurnID, ExpectedRunID: third.RunID, ClientRequestID: "stop-third"}); err != nil {
		t.Fatal(err)
	}
	waitPreciseStopView(t, svc, thread.ThreadID, func(v flruntime.ThreadView) bool { return v.Activity == flruntime.ThreadActivityIdle })
}
func TestFlowerResumeAvailabilityUsesCanonicalFacts(t *testing.T) {
	interrupted, failed, completed := flruntime.TurnOutcomeInterrupted, flruntime.TurnOutcomeFailed, flruntime.TurnOutcomeCompleted
	base := flruntime.ThreadRuntimeFacts{Activity: flruntime.ThreadActivityIdle, LastOutcome: &interrupted}
	for _, test := range []struct {
		name   string
		change func(*flruntime.ThreadRuntimeFacts)
		want   bool
	}{
		{"interrupted", func(*flruntime.ThreadRuntimeFacts) {}, true},
		{"completed", func(facts *flruntime.ThreadRuntimeFacts) { facts.LastOutcome = &completed }, false},
		{"active", func(facts *flruntime.ThreadRuntimeFacts) { facts.Activity = flruntime.ThreadActivityActive }, false},
		{"approval", func(facts *flruntime.ThreadRuntimeFacts) { facts.Attention.ApprovalCount = 1 }, false},
		{"input", func(facts *flruntime.ThreadRuntimeFacts) { facts.Attention.InputCount = 1 }, false},
		{"queue", func(facts *flruntime.ThreadRuntimeFacts) { facts.QueueCount = 1 }, false},
		{"unknown effect", func(facts *flruntime.ThreadRuntimeFacts) {
			facts.LastOutcome = &failed
			facts.Failure = &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEffectOutcomeUnknown}
		}, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			facts := base
			test.change(&facts)
			if got := projectFlowerFacts(facts, "thread", "turn", "run", time.Now()).CanResume; got != test.want {
				t.Fatalf("can_resume=%v", got)
			}
		})
	}
}

func waitPreciseStopView(t *testing.T, svc *Service, id string, ready func(flruntime.ThreadView) bool) flruntime.ThreadView {
	t.Helper()
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		view, err := svc.threadRuntime.View(context.Background(), identity.ThreadID(id))
		if err != nil {
			t.Fatal(err)
		}
		if ready(view) {
			return view
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("stop boundary did not converge")
	return flruntime.ThreadView{}
}
