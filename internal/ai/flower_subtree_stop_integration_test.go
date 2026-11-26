package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
)

func TestFlowerStopScopeFromGrandchildToIdleRoot(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	started := make(chan struct{}, 2)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if tools, _ := body["tools"].([]any); len(tools) == 0 {
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "title", "Leaf")
			return
		}
		writeOpenAISSEJSON(w, w.(http.Flusher), map[string]any{"type": "response.output_text.delta", "delta": "leaf running"})
		select {
		case started <- struct{}{}:
		case <-ctx.Done():
		}
		select {
		case <-r.Context().Done():
		case <-ctx.Done():
		}
	}))
	defer server.Close()
	s := openRealtimeTestService(t, t.TempDir(), server.URL)
	defer s.Close()
	meta := testSendTurnMeta()
	root, err := s.CreateThread(ctx, meta, "Idle root", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	add := func(parent, name string) string {
		t.Helper()
		v, err := s.threadRuntime.Create(ctx, flruntime.CreateThreadInput{ParentThreadID: identity.ThreadID(parent), TaskName: name, HostProfileRef: "flower", RequestKey: flruntime.RequestKey(name)})
		if err != nil {
			t.Fatal(err)
		}
		settings, err := s.threadsDB.GetThreadSettings(ctx, meta.EndpointID, parent)
		if err != nil {
			t.Fatal(err)
		}
		settings.ParentThreadID, settings.ThreadID = parent, v.ThreadID.String()
		if err = s.prepareThreadWorkspace(settings); err != nil {
			t.Fatal(err)
		}
		if err = s.threadsDB.CreateThreadSettings(ctx, *settings); err != nil {
			t.Fatal(err)
		}
		return settings.ThreadID
	}
	middle := add(root.ThreadID, "middle")
	leaf := add(middle, "leaf")
	stream, err := s.SubscribeFlowerLiveStream(ctx, meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	baseline, err := s.GetFlowerThreadHistory(ctx, meta, root.ThreadID, FlowerHistoryRequest{ObserverID: stream.subscriber.observerID, ReadingRevision: 1})
	if err != nil {
		t.Fatal(err)
	}
	if baseline.Thread.StopScope == nil || baseline.Thread.StopScope.Snapshot != nil {
		t.Fatalf("initial scope=%+v", baseline.Thread.StopScope)
	}
	send := func(key string) SendUserTurnResponse {
		t.Helper()
		r, err := s.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: leaf, ClientRequestID: key, Input: RunInput{Text: "work"}})
		if err != nil {
			t.Fatal(err)
		}
		select {
		case <-started:
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
		return r
	}
	awaitScope := func(active bool) *FlowerStopScope {
		t.Helper()
		for {
			frame, err := readFlowerLiveStreamEnvelope(ctx, stream)
			if err != nil {
				t.Fatal(err)
			}
			var e struct {
				ThreadID string           `json:"thread_id"`
				Scope    *FlowerStopScope `json:"stop_scope"`
			}
			if err = json.Unmarshal(frame.Data, &e); err != nil {
				t.Fatal(err)
			}
			if e.ThreadID == root.ThreadID && e.Scope != nil && (e.Scope.Snapshot != nil) == active {
				return e.Scope
			}
		}
	}
	first := send("first")
	scope := awaitScope(true)
	want := flruntime.ThreadExecutionTarget{ThreadID: identity.ThreadID(leaf), TurnID: identity.TurnID(first.TurnID), RunID: identity.RunID(first.RunID)}
	if scope.Snapshot.ThreadID.String() != root.ThreadID || !reflect.DeepEqual(scope.Snapshot.Targets, []flruntime.ThreadExecutionTarget{want}) {
		t.Fatalf("scope=%+v", scope)
	}
	detail, err := s.GetThread(ctx, meta, root.ThreadID)
	if err != nil || !reflect.DeepEqual(detail.StopScope, scope) {
		t.Fatalf("detail differs from live scope: %+v err=%v", detail, err)
	}
	stop := StopThreadRequest{Subtree: scope.Snapshot, ClientRequestID: "frozen"}
	out, err := s.StopThread(ctx, meta, root.ThreadID, stop)
	if err != nil || !out.OK || out.Status != "stopping" || !reflect.DeepEqual(out.Result.Admitted, []flruntime.ThreadExecutionTarget{want}) {
		t.Fatalf("admission=%+v err=%v", out, err)
	}
	awaitScope(false)
	v := waitPreciseStopView(t, s, leaf, func(v flruntime.ThreadView) bool { return v.Activity == flruntime.ThreadActivityIdle })
	if v.LastOutcome == nil || *v.LastOutcome != flruntime.TurnOutcomeCancelled {
		t.Fatalf("leaf outcome=%v", v.LastOutcome)
	}
	out, err = s.StopThread(ctx, meta, root.ThreadID, stop)
	if err != nil || out.Status != "ended" {
		t.Fatalf("settled replay=%+v err=%v", out, err)
	}
	second := send("new")
	if second.RunID == first.RunID {
		t.Fatal("replacement run reused identity")
	}
	if _, err = s.StopThread(ctx, meta, root.ThreadID, stop); !errors.Is(err, flruntime.ErrRequestConflict) {
		t.Fatalf("old snapshot after rollover: %v", err)
	}
}
