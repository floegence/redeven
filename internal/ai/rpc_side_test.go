package ai

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
)

func TestSideRPCParentCatalog(t *testing.T) {
	entered := make(chan struct{}, 1)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			return
		}
		if bytes.Contains(body, []byte("side-followup-194")) && bytes.Contains(body, []byte(`"tools"`)) {
			entered <- struct{}{}
			select {
			case <-r.Context().Done():
			case <-t.Context().Done():
			}
			return
		}
		slowOpenAIMock{}.handle(w, r)
	}))
	t.Cleanup(provider.Close)
	s := openRealtimeTestService(t, t.TempDir(), provider.URL)
	t.Cleanup(func() { _ = s.Close() })
	s.mu.Lock()
	cfg := *s.cfg
	cfg.SideThreadCreationEnabled = new(true)
	s.cfg = &cfg
	s.mu.Unlock()
	ctx, meta := t.Context(), testSendTurnMeta()
	parent, err := s.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.CreateThread(ctx, meta, "Other", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: parent.ThreadID, ClientRequestID: "parent-turn", Input: RunInput{Text: "parent-evidence-553"}})
	if err != nil {
		t.Fatal(err)
	}
	waitForFloretThreadIdle(t, s.threadRuntime, identity.ThreadID(parent.ThreadID))
	start := StartSideTurnRequest{Nonce: "rpc-side-a", Question: "child-question-648"}
	start.ClientRequestID = start.boundRequestID(parent.ThreadID)
	call := func(viewer session.Meta, method uint32, payload map[string]any, code uint32) []byte {
		t.Helper()
		router := sessionrpc.NewRouter()
		peer := newTestRPCPeer(router)
		s.RegisterRPC(router, &viewer, peer)
		input, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		out, failure, err := callTestRPC(ctx, peer, method, input)
		if err != nil || code == 0 && failure != nil || code != 0 && (failure == nil || failure.Code != code) {
			t.Fatalf("method %d: want %d, got %v, %v", method, code, failure, err)
		}
		return out
	}
	reader := *meta
	reader.ChannelID, reader.CanWrite, reader.CanExecute = "ro-channel", false, false
	first := map[string]any{"parent_id": parent.ThreadID, "turn": start}
	call(reader, TypeID_AI_START_SIDE_TURN, first, 403)
	release, err := s.taskFiles.acquire(ctx, parent.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	call(*meta, TypeID_AI_START_SIDE_TURN, first, 601604)
	start.ContextOnly = true
	start.ClientRequestID = start.boundRequestID(parent.ThreadID)
	first["turn"] = start
	frozen := call(*meta, TypeID_AI_START_SIDE_TURN, first, 0)
	release()
	var admission SideTurnAdmission
	if err := json.Unmarshal(frozen, &admission); err != nil || admission.ParentID != parent.ThreadID || admission.ChildID == "" || admission.FirstTurnAck.ClientRequestID != start.ClientRequestID || admission.FirstTurnAck.TurnID == "" || bytes.Contains(frozen, []byte(`"current"`)) {
		t.Fatalf("admission: %s, %v", frozen, err)
	}
	if replay := call(*meta, TypeID_AI_START_SIDE_TURN, first, 0); !bytes.Equal(replay, frozen) {
		t.Fatalf("replay changed: %s", replay)
	}
	childID := admission.ChildID
	waitForFloretThreadIdle(t, s.threadRuntime, identity.ThreadID(childID))
	list := map[string]any{"parent_id": parent.ThreadID, "limit": 1}
	target := map[string]any{"parent_id": parent.ThreadID, "child_id": childID}
	page := call(reader, TypeID_AI_LIST_SIDE_THREADS, list, 0)
	var rows ListThreadsResponse
	if err := json.Unmarshal(page, &rows); err != nil || len(rows.Threads) != 1 || rows.Threads[0].ThreadID != childID || rows.Threads[0].ReadStatus == nil {
		t.Fatalf("catalog: %s, %v", page, err)
	}
	detail := call(reader, TypeID_AI_OPEN_SIDE_THREAD, target, 0)
	if !bytes.Contains(detail, []byte(start.Question)) || bytes.Contains(detail, []byte("parent-evidence-553")) || !bytes.Contains(detail, []byte(`"read_status"`)) {
		t.Fatalf("unexpected public detail: %s", detail)
	}
	call(reader, TypeID_AI_DELETE_SIDE_THREAD, target, 403)
	call(reader, TypeID_AI_OPEN_SIDE_THREAD, map[string]any{"child_id": childID}, 400)
	call(reader, TypeID_AI_LIST_SIDE_THREADS, map[string]any{"parent_id": parent.ThreadID, "limit": 101}, 400)
	call(reader, TypeID_AI_LIST_SIDE_THREADS, map[string]any{"parent_id": parent.ThreadID, "child_id": childID}, 400)
	call(reader, TypeID_AI_OPEN_SIDE_THREAD, map[string]any{"parent_id": other.ThreadID, "child_id": childID}, 404)
	call(reader, TypeID_AI_LIST_SIDE_THREADS, map[string]any{"parent_id": other.ThreadID, "cursor": childID}, 404)
	for _, field := range []string{"user", "namespace", "endpoint"} {
		wrong := reader
		switch field {
		case "user":
			wrong.UserPublicID += "-other"
		case "namespace":
			wrong.NamespacePublicID += "-other"
		case "endpoint":
			wrong.EndpointID += "-other"
		}
		call(wrong, TypeID_AI_OPEN_SIDE_THREAD, target, 404)
	}
	next := map[string]any{"parent_id": other.ThreadID, "child_id": childID, "client_request_id": "rpc-next", "input": map[string]string{"text": "side-followup-194"}}
	call(*meta, TypeID_AI_SEND_SIDE_TURN, next, 404)
	next["parent_id"] = parent.ThreadID
	call(reader, TypeID_AI_SEND_SIDE_TURN, next, 403)
	ack := call(*meta, TypeID_AI_SEND_SIDE_TURN, next, 0)
	if !bytes.Contains(ack, []byte(`"client_request_id":"rpc-next"`)) || !bytes.Contains(ack, []byte(childID)) {
		t.Fatalf("follow-up: %s", ack)
	}
	var follow SideTurnAck
	if err := json.Unmarshal(ack, &follow); err != nil || follow.TurnID == "" || follow.RunID == "" {
		t.Fatal("missing follow-up execution", err)
	}
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		t.Fatal("follow-up did not reach provider")
	}
	stop := map[string]any{"parent_id": other.ThreadID, "child_id": childID, "expected_turn_id": admission.FirstTurnAck.TurnID, "expected_run_id": admission.FirstTurnAck.RunID, "client_request_id": "rpc-stop"}
	call(*meta, TypeID_AI_STOP_SIDE_THREAD, stop, 404)
	call(reader, TypeID_AI_STOP_SIDE_THREAD, target, 403)
	call(*meta, TypeID_AI_STOP_SIDE_THREAD, target, 400)
	stop["parent_id"] = parent.ThreadID
	call(*meta, TypeID_AI_STOP_SIDE_THREAD, stop, 409)
	stop["expected_turn_id"] = follow.TurnID
	call(*meta, TypeID_AI_STOP_SIDE_THREAD, stop, 409)
	stop["expected_run_id"] = follow.RunID
	call(reader, TypeID_AI_STOP_SIDE_THREAD, stop, 403)
	for range 2 {
		var receipt StopThreadResponse
		if err := json.Unmarshal(call(*meta, TypeID_AI_STOP_SIDE_THREAD, stop, 0), &receipt); err != nil || !receipt.OK {
			t.Fatal("stop not admitted", receipt, err)
		}
	}
	waitForFloretThreadIdle(t, s.threadRuntime, identity.ThreadID(childID))
	settled, err := s.threadRuntime.View(ctx, identity.ThreadID(childID))
	if err != nil || settled.TurnID.String() != follow.TurnID || settled.LastOutcome == nil || *settled.LastOutcome != flruntime.TurnOutcomeCancelled {
		t.Fatal("wrong terminal outcome after exact stop", settled.LastOutcome, err)
	}
	if !bytes.Contains(call(reader, TypeID_AI_OPEN_SIDE_THREAD, target, 0), []byte("side-followup-194")) {
		t.Fatal("missing accepted follow-up")
	}
	call(*meta, TypeID_AI_DELETE_SIDE_THREAD, target, 0)
	call(reader, TypeID_AI_OPEN_SIDE_THREAD, target, 404)
}
