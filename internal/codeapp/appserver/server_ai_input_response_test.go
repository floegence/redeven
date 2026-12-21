package appserver

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"testing"
	"testing/fstest"
	"time"

	"github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func TestFlowerHistoryErrorRecoveryScope(t *testing.T) {
	for _, test := range []struct {
		err    error
		status int
		code   string
	}{
		{errors.Join(flruntime.ErrThreadUpdateInvalidated, errors.New("private projection cause")), 503, "flower_history_rebuilding"},
		{flruntime.ErrThreadUpdateOverflow, 503, "flower_history_rebuilding"},
		{ai.ErrFlowerHistoryObserverUnavailable, 409, "flower_history_observer_unavailable"},
		{errors.New("permission denied"), 403, ""},
		{errors.New("invalid history window"), 400, ""},
	} {
		recorder := httptest.NewRecorder()
		writeFlowerHistoryError(recorder, test.err)
		var response apiResp
		if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil || recorder.Code != test.status || response.ErrorCode != test.code || bytes.Contains(recorder.Body.Bytes(), []byte("private projection cause")) {
			t.Fatalf("history response: %d %s", recorder.Code, recorder.Body)
		}
	}
}

func TestServer_AIThreadInputResponseUsesURLThreadID(t *testing.T) {
	t.Parallel()

	logger := slog.New(slog.NewTextHandler(io.Discard, &slog.HandlerOptions{Level: slog.LevelInfo}))
	stateDir := t.TempDir()
	providerServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, "data: {\"type\":\"response.output_text.delta\",\"delta\":\"accepted\"}\n\n")
		_, _ = io.WriteString(w, "data: {\"type\":\"response.completed\",\"response\":{\"id\":\"resp_input_response\",\"model\":\"gpt-5-mini\",\"status\":\"completed\"}}\n\n")
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
	}))
	t.Cleanup(providerServer.Close)
	channelID := "ch_test_ai_input_response"
	envOrigin := envOriginWithChannel(channelID)
	meta := session.Meta{
		ChannelID:         channelID,
		EndpointID:        "env_input_response",
		NamespacePublicID: "ns_test",
		UserPublicID:      "u_test",
		UserEmail:         "u_test@example.com",
		CanRead:           true,
		CanWrite:          true,
		CanExecute:        true,
		CanAdmin:          true,
	}
	aiOptions := ai.Options{
		Logger:       logger,
		StateDir:     stateDir,
		AgentHomeDir: stateDir,
		Shell:        "/bin/sh",
		Config: &config.AIConfig{
			CurrentModelID: "openai/gpt-5-mini",
			Providers: []config.AIProvider{{
				ID:      "openai",
				Name:    "OpenAI",
				Type:    "openai",
				BaseURL: providerServer.URL + "/v1",
				Models: []config.AIProviderModel{{
					ModelName: "gpt-5-mini",
				}},
			}},
		},
		ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 3 * time.Second, FirstOutputTimeout: 3 * time.Second, IdleTimeout: 3 * time.Second},
		PersistOpTimeout:             2 * time.Second,
		ResolveProviderAPIKey: func(string) (string, bool, error) {
			return "sk-test", true, nil
		},
	}
	aiSvc, err := ai.NewService(aiOptions)
	if err != nil {
		t.Fatalf("ai.NewService: %v", err)
	}
	t.Cleanup(func() { _ = aiSvc.Close() })

	thread, err := aiSvc.CreateThread(context.Background(), &meta, "input response", "openai/gpt-5-mini", "", "")
	if err != nil {
		t.Fatalf("CreateThread: %v", err)
	}
	const waitingTurnID = "turn-11111111111111111111111111111111"
	const waitingToolID = "tool_appserver_input"
	const promptID = waitingToolID
	if err := aiSvc.Close(); err != nil {
		t.Fatalf("close AI service before canonical fixture: %v", err)
	}
	seedAppserverWaitingPrompt(t, stateDir, thread.ThreadID, waitingTurnID, "run-11111111111111111111111111111111", waitingToolID)
	store, err := threadstore.Open(filepath.Join(stateDir, "ai", "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	err = store.PutExecutionAuthority(t.Context(), threadstore.ExecutionAuthority{RequestKey: "waiting-input", ThreadID: thread.ThreadID, TurnID: waitingTurnID, ChannelID: meta.ChannelID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, UserPublicID: meta.UserPublicID, UserEmail: meta.UserEmail, PermissionType: "approval_required"})
	if closeErr := store.Close(); closeErr != nil {
		t.Fatal(closeErr)
	}
	if err != nil {
		t.Fatal(err)
	}

	aiSvc, err = ai.NewService(aiOptions)
	if err != nil {
		t.Fatalf("reopen AI service after canonical fixture: %v", err)
	}

	srv, err := New(Options{
		Logger:  logger,
		Backend: &stubBackend{},
		DistFS: fstest.MapFS{
			"env/index.html": {Data: []byte("<html>env</html>")},
			"inject.js":      {Data: []byte("console.log('inject');")},
		},
		ListenAddr:         "127.0.0.1:0",
		ConfigPath:         writeTestConfigWithAI(t),
		ResolveSessionMeta: resolveMetaForTest(channelID, meta),
		AIServiceProvider:  newStaticAIServiceProvider(aiSvc),
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	inputResponsePath := "/_redeven_proxy/api/ai/threads/" + url.PathEscape(thread.ThreadID) + "/input_response"
	baseline, err := aiSvc.GetFlowerThreadDetail(t.Context(), &meta, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	for _, testCase := range []struct {
		name string
		body string
	}{
		{
			name: "legacy message identity",
			body: `{"response":{"prompt_id":"` + promptID + `","answers":{"question_1":{"text":"ship it"}}},"input":{"message_id":"legacy","text":"ship it","attachments":[]},"options":{}}`,
		},
		{
			name: "invalid turn identity",
			body: `{"response":{"prompt_id":"` + promptID + `","answers":{"question_1":{"text":"ship it"}}},"input":{"turn_id":"invalid turn id","text":"ship it","attachments":[]},"options":{}}`,
		},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			rr := performServerRequest(srv, http.MethodPost, inputResponsePath, envOrigin, testCase.body)
			if rr.Code != http.StatusBadRequest {
				t.Fatalf("invalid input response status=%d, want=%d body=%s", rr.Code, http.StatusBadRequest, rr.Body.String())
			}
			view, err := aiSvc.GetThread(t.Context(), &meta, thread.ThreadID)
			if err != nil {
				t.Fatal(err)
			}
			if view.QueuedTurnCount != 0 || len(view.QueuedTurns) != 0 {
				t.Fatalf("invalid input response changed product admission state: %#v", view)
			}
			bootstrap, err := aiSvc.GetFlowerThreadDetail(t.Context(), &meta, thread.ThreadID)
			if err != nil {
				t.Fatal(err)
			}
			if len(bootstrap.Current.Items) != len(baseline.Current.Items) {
				t.Fatalf("invalid input response changed canonical timeline: before=%d after=%d", len(baseline.Current.Items), len(bootstrap.Current.Items))
			}
		})
	}

	mismatch := performServerRequest(srv, http.MethodPost, inputResponsePath, envOrigin, `{
		"thread_id":"other_thread",
		"response":{"prompt_id":"`+promptID+`","answers":{"question_1":{"text":"ship it"}}},
		"input":{"turn_id":"turn_appserver_input_response","text":"ship it","attachments":[]},
		"options":{}
	}`)
	if mismatch.Code != http.StatusBadRequest {
		t.Fatalf("mismatched thread_id status=%d, want=%d body=%s", mismatch.Code, http.StatusBadRequest, mismatch.Body.String())
	}

	trailing := performServerRequest(srv, http.MethodPost, inputResponsePath, envOrigin, `{} {}`)
	if trailing.Code != http.StatusBadRequest {
		t.Fatalf("trailing body status=%d, want=%d body=%s", trailing.Code, http.StatusBadRequest, trailing.Body.String())
	}

	body := bytes.NewBufferString(`{
		"response":{"prompt_id":"` + promptID + `","answers":{"question_1":{"text":"ship it"}}},
		"input":{"text":"ship it","attachments":[]},
		"options":{}
	}`)
	// The same account on a different remote channel cannot take over the
	// pending interaction. Its owner must still be able to answer after restart.
	other, otherOrigin := newAIReadinessTestServer(t, newStaticAIServiceProvider(aiSvc), meta)
	denied := serveAIReadinessTestRequest(other, otherOrigin, http.MethodPost, inputResponsePath, body.Bytes())
	if denied.Code != http.StatusBadRequest || !bytes.Contains(denied.Body.Bytes(), []byte(threadstore.ErrExecutionAuthorityConflict.Error())) {
		t.Fatalf("cross-channel input status=%d body=%s", denied.Code, denied.Body.String())
	}
	req := httptest.NewRequest(http.MethodPost, inputResponsePath, body)
	req.Header.Set("Origin", envOrigin)
	rr := httptest.NewRecorder()
	srv.serveHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("input response status=%d body=%s", rr.Code, rr.Body.String())
	}
	var resp struct {
		OK   bool `json:"ok"`
		Data struct {
			Kind                    string               `json:"kind"`
			ConsumedWaitingPromptID string               `json:"consumed_waiting_prompt_id"`
			Current                 flruntime.ThreadView `json:"current"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json.Unmarshal response: %v", err)
	}
	if !resp.OK || resp.Data.Kind != "accepted" || resp.Data.Current.ThreadID.String() != thread.ThreadID || resp.Data.Current.ViewVersion == 0 || resp.Data.ConsumedWaitingPromptID != promptID {
		t.Fatalf("unexpected input response payload: %+v", resp)
	}
	for _, replay := range []struct {
		answer string
		status int
	}{{"ship it", http.StatusOK}, {"different", http.StatusConflict}} {
		body := fmt.Sprintf(`{"response":{"prompt_id":%q,"answers":{"question_1":{"text":%q}}}}`, promptID, replay.answer)
		rr := performServerRequest(srv, http.MethodPost, inputResponsePath, envOrigin, body)
		if rr.Code != replay.status {
			t.Errorf("response replay status=%d, want %d: %s", rr.Code, replay.status, rr.Body.String())
		}
	}

}

type appserverAskUserGateway struct {
	toolID string
	args   string
}

func (appserverAskUserGateway) Identity() flprovider.Identity {
	return flprovider.Identity{Provider: "test", Model: "ask-user-test", StateCompatibilityKey: "test:ask-user:v2"}
}

func (appserverAskUserGateway) Capabilities() flprovider.Capabilities {
	return flprovider.Capabilities{Reasoning: flprovider.ReasoningUnsupported}
}

func (g appserverAskUserGateway) Stream(context.Context, flprovider.Request) (<-chan flprovider.Event, error) {
	events := make(chan flprovider.Event, 2)
	events <- flprovider.Event{Type: flprovider.EventToolCalls, ToolCalls: []flprovider.ToolCall{{ID: g.toolID, Name: "ask_user", Args: g.args}}}
	events <- flprovider.Event{Type: flprovider.EventDone, Reason: "tool_calls"}
	close(events)
	return events, nil
}

func seedAppserverWaitingPrompt(t *testing.T, stateDir string, threadID string, turnID string, runID string, toolID string) {
	t.Helper()
	args, err := json.Marshal(map[string]any{
		"evidence_refs": []string{},
		"questions": []map[string]any{{
			"id": "question_1", "header": "Path", "question": "Which path?", "response_mode": "write", "is_secret": false,
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	result := runAppserverTestFloretTurn(t, filepath.Join(stateDir, "ai", "floret_threads.sqlite"), identity.ThreadID(threadID), appserverAskUserGateway{toolID: toolID, args: string(args)}, appserverTestFloretTurnRequest{
		TurnID: identity.TurnID(turnID), RunID: identity.RunID(runID),
		Input:   flruntime.TurnInput{Text: "wait for user input"},
		Signals: flruntime.TurnSignalSpec{Definitions: flruntime.CoreControlDefinitions(), Identity: "core-control-v1", Project: flruntime.ProjectCoreControlSignal},
	})
	if len(result.Interactions) != 1 || result.Interactions[0].Kind != flruntime.ThreadInteractionInput || result.Interactions[0].Resolved {
		t.Fatalf("waiting thread view=%#v", result)
	}
}
