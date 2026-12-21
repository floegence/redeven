package appserver

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/auditlog"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

func TestRetryUnavailableReturnsStructuredConflict(t *testing.T) {
	recorder := httptest.NewRecorder()
	writeFlowerRetryError(recorder, fmt.Errorf("%w: private authority detail", ai.ErrThreadContinuationRetryUnavailable))
	var response apiResp
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil || recorder.Code != http.StatusConflict || response.OK || response.ErrorCode != "THREAD_RETRY_UNAVAILABLE" || response.Error != "This reply can no longer be retried." {
		t.Fatalf("status=%d response=%s", recorder.Code, recorder.Body)
	}
}

func TestAIStopPartialReceiptSurvivesHTTPAndAudit(t *testing.T) {
	audit, err := auditlog.New(auditlog.Options{StateDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{audit: audit}
	r := httptest.NewRecorder()
	result := flruntime.StopSubtreeResult{Admitted: []flruntime.ThreadExecutionTarget{{ThreadID: "leaf", TurnID: "turn", RunID: "run"}}}
	server.writeAIStopReceipt(r, &session.Meta{ChannelID: "channel", EndpointID: "env"}, "root", ai.StopThreadResponse{Status: "partial", Result: &result}, nil)
	var receipt struct {
		OK   bool                  `json:"ok"`
		Data ai.StopThreadResponse `json:"data"`
	}
	if err := json.Unmarshal(r.Body.Bytes(), &receipt); err != nil {
		t.Fatal(err)
	}
	if r.Code != http.StatusOK || !receipt.OK || receipt.Data.OK || receipt.Data.Status != "partial" || !reflect.DeepEqual(receipt.Data.Result, &result) {
		t.Fatalf("partial receipt: HTTP %d %s", r.Code, r.Body.String())
	}
	entries, err := audit.List(2)
	if err != nil || len(entries) != 1 || entries[0].Action != "ai_thread_cancel" || entries[0].Status != "partial" || entries[0].ChannelID != "channel" || entries[0].EnvPublicID != "env" || !reflect.DeepEqual(entries[0].Detail, map[string]any{"thread_id": "root", "status": "partial"}) {
		t.Fatalf("audit: %+v %v", entries, err)
	}
}

func TestAIThreadActionHTTPStatusMapsStopOutcome(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		err  error
		want int
	}{
		{name: "stale precise stop", err: flruntime.ErrRequestConflict, want: http.StatusConflict},
		{name: "continuation retry unavailable", err: fmt.Errorf("%w: latest turn is not retryable", ai.ErrThreadContinuationRetryUnavailable), want: http.StatusConflict},
		{name: "isolated plugin conversation", err: fmt.Errorf("%w", pluginflower.ErrUnavailable), want: http.StatusNotFound},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			if got := aiThreadActionHTTPStatus(tc.err); got != tc.want {
				t.Fatalf("aiThreadActionHTTPStatus(%v)=%d, want %d", tc.err, got, tc.want)
			}
		})
	}
}

func TestAIUserTurnErrorKeepsWorkspaceRecoveryCodeAndHidesPrivatePath(t *testing.T) {
	recorder := httptest.NewRecorder()
	writeAIUserTurnError(recorder, fmt.Errorf("model context unavailable: %w: /private/source", ai.ErrPluginWorkspaceUnavailable))
	var body apiResp
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if recorder.Code != http.StatusConflict || body.ErrorCode != "PLUGIN_WORKSPACE_UNAVAILABLE" || body.Error != ai.ErrPluginWorkspaceUnavailable.Error() {
		t.Fatalf("unexpected recovery response: %d %+v", recorder.Code, body)
	}
}

func TestAIStopHTTPPreservesExactTargetAndRequestIdentity(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"type\":\"response.output_text.delta\",\"delta\":\"partial\"}\n\n")
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	}))
	defer provider.Close()
	cfg := appserverTestAIConfig()
	cfg.Providers[0].BaseURL = provider.URL + "/v1"
	dir := t.TempDir()
	svc, err := ai.NewService(ai.Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: dir, AgentHomeDir: dir, Shell: "/bin/sh", Config: cfg, ResolveProviderAPIKey: func(string) (string, bool, error) { return "fixture", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := session.Meta{ChannelID: "ch_ai_readiness", EndpointID: "env_precise_stop", NamespacePublicID: "ns", UserPublicID: "user", CanRead: true, CanWrite: true, CanExecute: true}
	server, origin := newAIReadinessTestServer(t, newStaticAIServiceProvider(svc), meta)
	thread, err := svc.CreateThread(t.Context(), &meta, "Stop", "openai/gpt-5-mini", "", "")
	if err != nil {
		t.Fatal(err)
	}
	first, err := svc.SendUserTurn(t.Context(), &meta, ai.SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: "first", Input: ai.RunInput{Text: "work"}})
	if err != nil {
		t.Fatal(err)
	}
	stop := ai.StopThreadRequest{ExpectedTurnID: first.TurnID, ExpectedRunID: first.RunID, ClientRequestID: "http-stop"}
	path := "/_redeven_proxy/api/ai/threads/" + thread.ThreadID + "/cancel"
	request := func(input ai.StopThreadRequest) int {
		body, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		return performServerRequest(server, http.MethodPost, path, origin, string(body)).Code
	}
	wrong := stop
	wrong.ExpectedRunID = "run-stale"
	if code := request(wrong); code != http.StatusConflict {
		t.Fatalf("stale HTTP status=%d", code)
	}
	if code := request(stop); code != http.StatusOK {
		t.Fatalf("exact HTTP status=%d", code)
	}
	deadline := time.Now().Add(8 * time.Second)
	for {
		detail, err := svc.GetFlowerThreadDetail(t.Context(), &meta, thread.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		if detail.Current.Activity == flruntime.ThreadActivityIdle {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("stop did not settle")
		}
		time.Sleep(5 * time.Millisecond)
	}
	next, err := svc.SendUserTurn(t.Context(), &meta, ai.SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: "next", Input: ai.RunInput{Text: "more"}})
	if err != nil {
		t.Fatal(err)
	}
	if code := request(stop); code != http.StatusOK {
		t.Fatalf("replay HTTP status=%d", code)
	}
	detail, err := svc.GetFlowerThreadDetail(t.Context(), &meta, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if detail.Current.RunID.String() != next.RunID || detail.Current.Cancellation != nil || detail.Current.Activity != flruntime.ThreadActivityActive {
		t.Fatalf("replay stopped replacement: %+v", detail.Current)
	}
	partial := ai.StopThreadRequest{ExpectedRunID: next.RunID}
	if code := request(partial); code != http.StatusBadRequest {
		t.Fatalf("partial target HTTP status=%d", code)
	}
	scope := detail.Thread.StopScope
	if scope == nil || scope.Snapshot == nil || len(scope.Snapshot.Targets) != 1 {
		t.Fatalf("missing active subtree: %+v", scope)
	}
	target := scope.Snapshot.Targets[0]
	if target.ThreadID.String() != thread.ThreadID || target.TurnID.String() != next.TurnID || target.RunID.String() != next.RunID {
		t.Fatalf("wrong execution in HTTP stop scope: %+v", target)
	}
	body, err := json.Marshal(ai.StopThreadRequest{Subtree: scope.Snapshot, ClientRequestID: "http-subtree"})
	if err != nil {
		t.Fatal(err)
	}
	reply := performServerRequest(server, http.MethodPost, path, origin, string(body))
	var receipt struct {
		OK   bool                  `json:"ok"`
		Data ai.StopThreadResponse `json:"data"`
	}
	if err := json.Unmarshal(reply.Body.Bytes(), &receipt); err != nil {
		t.Fatal(err)
	}
	r := receipt.Data.Result
	if reply.Code != http.StatusOK || !receipt.OK || !receipt.Data.OK || receipt.Data.Status != "stopping" || r == nil || len(r.Admitted) != 1 || r.Admitted[0] != target || len(r.Suppressed)+len(r.AlreadyEnded) != 0 {
		t.Fatalf("unexpected subtree admission: HTTP %d %s", reply.Code, reply.Body.String())
	}
}

func TestAIUserTurnErrorKeepsThreadWorkspaceRecoveryCode(t *testing.T) {
	recorder := httptest.NewRecorder()
	writeAIUserTurnError(recorder, fmt.Errorf("prepare: %w: /private/state", ai.ErrThreadWorkspaceUnavailable))
	var body apiResp
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if recorder.Code != http.StatusConflict || body.ErrorCode != "THREAD_WORKSPACE_UNAVAILABLE" || body.Error != ai.ErrThreadWorkspaceUnavailable.Error() {
		t.Fatalf("unexpected response: %d %+v", recorder.Code, body)
	}
}
