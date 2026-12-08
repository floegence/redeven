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
)

func TestOrdinarySendReachesProviderAfterRestart(t *testing.T) {
	dispatches := make(chan time.Time, 3)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if tools, _ := body["tools"].([]any); len(tools) > 0 {
			dispatches <- time.Now()
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "response", "Hello!")
	}))
	defer server.Close()
	state := t.TempDir()
	svc := openRealtimeTestService(t, state, server.URL)
	defer func() { _ = svc.Close() }()
	meta := testSendTurnMeta()
	created, err := svc.CreateThread(t.Context(), meta, "Ordinary send", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, phase := range []string{"seed", "cold", "warm"} {
		if phase == "cold" {
			if err := svc.Close(); err != nil {
				t.Fatal(err)
			}
			svc = openRealtimeTestService(t, state, server.URL)
		}
		started := time.Now()
		ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
		ack, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: created.ThreadID, ClientRequestID: phase, Input: RunInput{Text: "Hello"}, SubmissionMode: "steer"})
		if err != nil {
			cancel()
			t.Fatal(err)
		}
		select {
		case arrived := <-dispatches:
			elapsed := arrived.Sub(started)
			t.Logf("%s send to provider HTTP: %v", phase, elapsed)
			if elapsed > 5*time.Second {
				cancel()
				t.Fatalf("%s dispatch exceeded 5s", phase)
			}
		case <-ctx.Done():
			cancel()
			t.Fatalf("%s send did not reach provider within 5s", phase)
		}
		cancel()
		if ack.TurnID == "" || ack.RunID == "" {
			t.Fatalf("missing canonical identity for %s", phase)
		}
		waitForAskUserIntegrationThread(t, svc, meta, created.ThreadID, func(view *ThreadView) bool { return view.RunStatus == "success" })
	}
}

func TestSendUserTurnSteeringPreservesTaskQueueAndReplay(t *testing.T) {
	var calls atomic.Int32
	started, cancelled := make(chan struct{}), make(chan struct{})
	inputs := make(chan string, 4)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request map[string]any
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		if tools, _ := request["tools"].([]any); len(tools) == 0 {
			writeAskUserIntegrationTextResponse(w, flusher, "title", "Steering")
			return
		}
		w.WriteHeader(http.StatusOK)
		flusher.Flush()
		if calls.Add(1) == 1 {
			close(started)
			<-r.Context().Done()
			close(cancelled)
			return
		}
		raw, _ := json.Marshal(request["input"])
		inputs <- string(raw)
		<-r.Context().Done()
	}))
	defer server.Close()
	state := t.TempDir()
	svc := openRealtimeTestService(t, state, server.URL)
	defer func() { _ = svc.Close() }()
	meta := testSendTurnMeta()
	created, err := svc.CreateThread(t.Context(), meta, "Steering", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	first, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{ThreadID: created.ThreadID, ClientRequestID: "first", Input: RunInput{Text: "Original task"}, SubmissionMode: "steer"})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("provider not started")
	}
	queued := SendUserTurnRequest{ThreadID: created.ThreadID, ClientRequestID: "queued", Input: RunInput{Text: "Do this later"}, SubmissionMode: "queue"}
	q, err := svc.SendUserTurn(t.Context(), meta, queued)
	if err != nil || q.Kind != "queued" {
		t.Fatalf("queue=%+v %v", q, err)
	}
	guide := SendUserTurnRequest{ThreadID: created.ThreadID, ClientRequestID: "guide", Input: RunInput{Text: "Prioritize original release notes"}, SubmissionMode: "steer"}
	guide.Input.ContextAction = &ContextActionEnvelope{
		SchemaVersion: ContextActionSchemaVersion, ActionID: "assistant.ask.flower", Provider: "flower",
		Target: ContextActionTarget{TargetID: "current", Locality: "auto"}, Source: ContextActionSource{Surface: "flower_composer"},
		Context: []ContextActionContextItem{{Kind: "text_snapshot", Title: "Source", Content: "EXACT_GUIDANCE_CONTEXT"}},
	}
	before, err := svc.threadsDB.GetExecutionAuthorityByTurn(t.Context(), created.ThreadID, first.TurnID)
	if err != nil {
		t.Fatal(err)
	}
	accepted, err := svc.SendUserTurn(t.Context(), meta, guide)
	if err != nil {
		t.Fatal(err)
	}
	if accepted.TurnID != first.TurnID || accepted.RunID != first.RunID || accepted.Current.ViewVersion != 0 {
		t.Fatalf("steering replaced task or hydrated history: %+v", accepted)
	}
	select {
	case <-cancelled:
	case <-time.After(5 * time.Second):
		t.Fatal("provider not interrupted")
	}
	select {
	case input := <-inputs:
		if !strings.Contains(input, guide.Input.Text) || !strings.Contains(input, "EXACT_GUIDANCE_CONTEXT") || strings.Contains(input, queued.Input.Text) {
			t.Fatalf("provider input=%s", input)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("guidance missing")
	}
	view, err := svc.threadRuntime.View(t.Context(), identity.ThreadID(created.ThreadID))
	if err != nil || len(view.Queue) != 1 || view.Queue[0].Input.Text != queued.Input.Text {
		t.Fatalf("queue changed: %+v %v", view, err)
	}
	after, err := svc.threadsDB.GetExecutionAuthorityByTurn(t.Context(), created.ThreadID, first.TurnID)
	if err != nil || before == nil || after == nil || before.RequestKey != after.RequestKey {
		t.Fatalf("authority replaced: %v %v %v", before, after, err)
	}
	svc.floretEffects.mu.Lock()
	pending := len(svc.floretEffects.pending)
	svc.floretEffects.mu.Unlock()
	if pending != 1 {
		t.Fatalf("only queued request should retain preparation, got %d", pending)
	}
	for _, req := range []SendUserTurnRequest{guide, queued} {
		if _, err := svc.SendUserTurn(t.Context(), meta, req); err != nil {
			t.Fatalf("replay: %v", err)
		}
		changed := req
		changed.SubmissionMode = map[string]string{"steer": "queue", "queue": "steer"}[req.SubmissionMode]
		if _, err := svc.SendUserTurn(t.Context(), meta, changed); !errors.Is(err, ErrTurnIdempotencyConflict) {
			t.Fatalf("mode change=%v", err)
		}
	}
	if calls.Load() != 2 {
		t.Fatalf("replay dispatched provider: %d", calls.Load())
	}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	svc = openRealtimeTestService(t, state, server.URL)
	replay, err := svc.SendUserTurn(t.Context(), meta, guide)
	if err != nil || replay.TurnID != accepted.TurnID || replay.RunID != accepted.RunID {
		t.Fatalf("restart replay=%+v %v", replay, err)
	}
	changed := guide
	changed.Input.Text = "Different request"
	if _, err := svc.SendUserTurn(t.Context(), meta, changed); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("input conflict=%v", err)
	}
	if calls.Load() != 2 {
		t.Fatal("restart replay executed provider")
	}
	invalid := guide
	invalid.ClientRequestID = "invalid"
	invalid.SubmissionMode = "interrupt"
	if _, err := svc.SendUserTurn(t.Context(), meta, invalid); err == nil {
		t.Fatal("invalid mode accepted")
	}
}
