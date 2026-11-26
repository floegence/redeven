package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

type testFloretGatewayFunc func(context.Context, flprovider.Request) (<-chan flprovider.Event, error)

func (gateway testFloretGatewayFunc) Identity() flprovider.Identity {
	return flprovider.Identity{Provider: "test", Model: "final-architecture", StateCompatibilityKey: "test:final-architecture:v1"}
}

func (testFloretGatewayFunc) Capabilities() flprovider.Capabilities {
	return flprovider.Capabilities{Reasoning: flprovider.ReasoningUnsupported}
}

func (gateway testFloretGatewayFunc) Stream(ctx context.Context, request flprovider.Request) (<-chan flprovider.Event, error) {
	return gateway(ctx, request)
}

func containsAnyString(values []any, target string) bool {
	for _, value := range values {
		if fmt.Sprint(value) == target {
			return true
		}
	}
	return false
}

func containsString(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

func newFlowerLiveMemoryTestService() *Service {
	return &Service{
		flowerLiveSubscribersByEndpoint: make(map[string]int),
		flowerLiveSubscribers:           make(map[uint64]*flowerLiveSubscriber),
	}
}

func flowerLiveMemoryTestMeta(endpointID string) session.Meta {
	return session.Meta{EndpointID: endpointID, UserPublicID: "user_" + endpointID, CanRead: true, CanWrite: true, CanExecute: true}
}

func runTypedTurnForTest(t *testing.T, ctx context.Context, svc *Service, meta *session.Meta, requestID string, req RunStartRequest) (flruntime.ThreadView, error) {
	t.Helper()
	response, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{
		ClientRequestID: requestID, ThreadID: req.ThreadID, Model: req.Model,
		Input: req.Input, Options: req.Options,
	})
	if err != nil {
		return flruntime.ThreadView{}, err
	}
	if response.Kind != "start" || response.TurnID == "" || response.RunID == "" {
		return flruntime.ThreadView{}, fmt.Errorf("missing admitted execution: %+v", response)
	}
	turnID := identity.TurnID(response.TurnID)
	deadline := time.NewTimer(20 * time.Second)
	defer deadline.Stop()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		view, viewErr := svc.threadRuntime.View(ctx, identity.ThreadID(req.ThreadID))
		if viewErr != nil {
			return flruntime.ThreadView{}, viewErr
		}
		if view.TurnID == turnID && view.Activity == flruntime.ThreadActivityIdle && view.LastOutcome != nil {
			if *view.LastOutcome == flruntime.TurnOutcomeFailed {
				thread, threadErr := svc.GetThread(ctx, meta, req.ThreadID)
				if threadErr == nil && thread != nil && strings.TrimSpace(thread.RunError) != "" {
					return view, errors.New(strings.TrimSpace(thread.RunError))
				}
				return view, errors.New("typed turn failed")
			}
			return view, nil
		}
		select {
		case <-ctx.Done():
			return view, ctx.Err()
		case <-deadline.C:
			return view, errors.New("timed out waiting for typed turn")
		case <-ticker.C:
		}
	}
}

type slowOpenAIMock struct{ delay time.Duration }

func (m slowOpenAIMock) handle(w http.ResponseWriter, r *http.Request) {
	if r == nil || r.Method != http.MethodPost || strings.TrimSpace(r.Header.Get("Authorization")) != "Bearer sk-test" || !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/responses") {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	_ = r.Body.Close()
	w.Header().Set("Content-Type", "text/event-stream")
	w.WriteHeader(http.StatusOK)
	flusher := w.(http.Flusher)
	writeTestRealtimeSSE(w, flusher, map[string]any{"type": "response.created", "response": map[string]any{"id": "resp_realtime_test_1", "created_at": time.Now().Unix(), "model": "gpt-5-mini"}})
	time.Sleep(m.delay)
	writeTestRealtimeSSE(w, flusher, map[string]any{"type": "response.output_text.delta", "delta": "working"})
	writeTestRealtimeSSE(w, flusher, map[string]any{"type": "response.output_item.done", "output_index": 0, "item": map[string]any{"type": "message", "id": "message_realtime_test_1", "role": "assistant", "status": "completed", "content": []any{map[string]any{"type": "output_text", "text": "working", "annotations": []any{}}}}})
	writeTestRealtimeSSE(w, flusher, map[string]any{"type": "response.completed", "response": map[string]any{"id": "resp_realtime_test_1", "model": "gpt-5-mini", "status": "completed", "usage": map[string]any{"input_tokens": 1, "output_tokens": 1, "output_tokens_details": map[string]any{"reasoning_tokens": 0}}}})
	_, _ = io.WriteString(w, "data: [DONE]\n\n")
	flusher.Flush()
}

func writeTestRealtimeSSE(w io.Writer, flusher http.Flusher, payload any) {
	data, _ := json.Marshal(payload)
	_, _ = io.WriteString(w, "data: ")
	_, _ = w.Write(data)
	_, _ = io.WriteString(w, "\n\n")
	flusher.Flush()
}

func newRealtimeTestService(t *testing.T, delay time.Duration) *Service {
	t.Helper()
	server := newRealtimeTestServer(t, delay)
	svc := openRealtimeTestService(t, t.TempDir(), server.URL)
	t.Cleanup(func() { _ = svc.Close() })
	return svc
}

func newRealtimeTestServer(t *testing.T, delay time.Duration) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(slowOpenAIMock{delay: delay}.handle))
	t.Cleanup(server.Close)
	return server
}

func openRealtimeTestService(t *testing.T, stateDir string, baseURL string) *Service {
	t.Helper()
	return openRealtimeTestServiceWithActivation(t, stateDir, baseURL, false)
}

func openRealtimeTestServiceWithActivation(t *testing.T, stateDir string, baseURL string, deferred bool, extraModels ...config.AIProviderModel) *Service {
	t.Helper()
	cfg := &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{ID: "openai", Type: "openai", BaseURL: strings.TrimSuffix(baseURL, "/") + "/v1", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}}}}}
	cfg.Providers[0].Models = append(cfg.Providers[0].Models, extraModels...)
	svc, err := NewService(Options{
		DeferExecution: deferred,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: stateDir, AgentHomeDir: t.TempDir(), Shell: "bash", Config: cfg,
		ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 30 * time.Second, FirstOutputTimeout: 10 * time.Second, IdleTimeout: 10 * time.Second}, ToolApprovalTimeout: 5 * time.Second,
		ResolveProviderAPIKey: func(providerID string) (string, bool, error) {
			return "sk-test", strings.TrimSpace(providerID) == "openai", nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	return svc
}

func newSendTurnTestService(t *testing.T) *Service {
	return newSendTurnTestServiceWithActivation(t, false)
}

func newSendTurnTestServiceWithActivation(t *testing.T, deferred bool, configure ...func(*Options)) *Service {
	t.Helper()
	cfg := &config.AIConfig{
		CurrentModelID: "openai/gpt-5-mini",
		Providers: []config.AIProvider{{
			ID: "openai", Name: "OpenAI", Type: "openai", BaseURL: "https://api.openai.com/v1",
			Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}, {ModelName: "gpt-4o-mini"}},
		}},
	}
	opts := Options{
		DeferExecution: deferred,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/bash", Config: cfg,
		PersistOpTimeout: 2 * time.Second, ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 2 * time.Second, FirstOutputTimeout: time.Second, IdleTimeout: time.Second},
		ResolveProviderAPIKey: func(string) (string, bool, error) { return "", false, nil },
	}
	for _, apply := range configure {
		apply(&opts)
	}
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = svc.Close() })
	return svc
}

func newTestService(t *testing.T, cfg *config.AIConfig) *Service {
	t.Helper()
	if cfg == nil {
		cfg = &config.AIConfig{}
	}
	svc, err := NewService(Options{
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/bash", Config: cfg,
		PersistOpTimeout: 2 * time.Second, ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 2 * time.Second, FirstOutputTimeout: time.Second, IdleTimeout: time.Second},
		ResolveProviderAPIKey: func(string) (string, bool, error) { return "", false, nil },
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = svc.Close() })
	return svc
}
