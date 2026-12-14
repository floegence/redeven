package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/observation"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
	responses "github.com/openai/openai-go/v3/responses"
)

func TestCompatibleResponsesInputAttribution(t *testing.T) {
	const endpoint = "https://example.invalid/v1"
	const body = `{"model":"test/alias","input":[{"role":"user","content":"hello"}]}`
	const terminal = `{"model":"test/alias","id":"resp","status":"completed","truncation":"disabled","output":[{"type":"message","id":"msg_out"}],"usage":{"input_tokens":102,"output_tokens":3,"total_tokens":105,"attribution":{"items":{"msg_in":{"input_tokens":10,"output_tokens":0},"msg_out":{"input_tokens":2,"output_tokens":3}},"request_fields":{"instructions":{"input_tokens":90,"output_tokens":0}}}}}`
	for _, tc := range []struct {
		name, payload, reply string
		want                 bool
	}{
		{"complete", body, terminal, true},
		{"unmatched_anonymous_item", body, strings.Replace(terminal, "msg_in", "fc_other", 1), false},
		{"unaccounted_instructions", strings.Replace(body, `"input":`, `"instructions":"policy","input":`, 1), strings.Replace(terminal, `"instructions":`, `"tools":`, 1), false},
		{"unused_attributed_search", strings.Replace(body, `"input":`, `"tools":[{"type":"web_search"}],"input":`, 1), strings.Replace(terminal, `"instructions":`, `"tools":`, 1), true},
		{"unaccounted_tool_surface", strings.Replace(body, `"input":`, `"tools":[{"type":"web_search"}],"input":`, 1), terminal, false},
		{"missing_attribution", body, strings.Replace(terminal, `"attribution"`, `"other"`, 1), true},
		{"reference_with_declared_search", strings.Replace(body, `"input":`, `"tools":[{"type":"web_search"}],"input":`, 1), strings.Replace(terminal, `"attribution"`, `"other"`, 1), true},
		{"reference_with_opaque_history", strings.Replace(body, `"role":"user"`, `"type":"reasoning","encrypted_content":"opaque"`, 1), strings.Replace(terminal, `"attribution"`, `"other"`, 1), true},
		{"reference_with_hosted_output", body, strings.NewReplacer(`"attribution"`, `"other"`, `"type":"message"`, `"type":"web_search_call"`).Replace(terminal), false},
		{"partial", body, strings.Replace(terminal, `"input_tokens":90`, `"input_tokens":80`, 1), false},
		{"missing_item", body, strings.Replace(terminal, `"msg_in":{"input_tokens":10,"output_tokens":0},`, "", 1), false},
		{"wrong_input_id", strings.Replace(body, `"role":`, `"id":"msg_other","role":`, 1), terminal, false},
		{"unreported_opaque", strings.Replace(body, `"role":"user"`, `"type":"reasoning","encrypted_content":"secret"`, 1), terminal, false},
		{"hosted_output", body, strings.Replace(terminal, `"type":"message"`, `"type":"web_search_call"`, 1), false},
		{"continuation", strings.Replace(body, `"input":`, `"previous_response_id":"old","input":`, 1), terminal, false},
		{"truncated", body, strings.Replace(terminal, "disabled", "auto", 1), false},
		{"model_change", body, strings.Replace(terminal, "test/alias", "test/replacement", 1), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			base, err := newProviderAdapter("openai", endpoint, "fixture", nil)
			if err != nil {
				t.Fatal(err)
			}
			configureOpenAIConnections(base, "fixture", endpoint, "api_key:", nil)
			gateway := base.(*openAIProvider)
			var completed responses.Response
			if err := json.Unmarshal([]byte(tc.reply), &completed); err != nil {
				t.Fatal(err)
			}
			usage, err := turnUsageFromOpenAIResponse(completed.Usage)
			if err != nil {
				t.Fatal(err)
			}
			req, _ := http.NewRequest(http.MethodPost, endpoint+"/responses", nil)
			proof := gateway.responseMeasurement([]byte(tc.payload), completed, ModelGatewayResult{Usage: usage}, nil, &http.Response{Request: req})
			if (proof != nil) != tc.want {
				t.Fatalf("evidence=%+v want %v", proof, tc.want)
			}
			reference := tc.name == "missing_attribution" || strings.HasPrefix(tc.name, "reference_with_")
			if proof != nil && (proof.CompleteInput == reference || (proof.Input.Boundary == flprovider.ExecutionInputBoundary) != reference || proof.OpaqueInput || proof.Input.ItemCount != 1 || proof.ResponseEnd.Fingerprint != "") {
				t.Fatal("unexpected input boundary")
			}
		})
	}
}

func TestFlowerEstimatesOnlyAppendedResponsesInput(t *testing.T) {
	for _, reference := range []bool{false, true} {
		t.Run(fmt.Sprintf("execution_reference_%t", reference), func(t *testing.T) { checkFlowerAppendedResponsesInput(t, reference) })
	}
}

func checkFlowerAppendedResponsesInput(t *testing.T, reference bool) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Tools []json.RawMessage `json:"tools"`
			Input []struct {
				ID string `json:"id"`
			} `json:"input"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		number := calls.Add(1)
		id := fmt.Sprintf("msg_reply_%d", number)
		items := map[string]any{}
		const reported = 1200
		for index, item := range body.Input {
			key := item.ID
			if key == "" {
				key = fmt.Sprintf("msg_input_%d", index)
			}
			items[key] = map[string]int{"input_tokens": 10, "output_tokens": 0}
		}
		items[id] = map[string]int{"input_tokens": 2, "output_tokens": 3}
		fields := map[string]any{"instructions": map[string]int{"input_tokens": reported - 10*len(body.Input) - 2, "output_tokens": 0}}
		if len(body.Tools) > 0 {
			fields["tools"] = map[string]int{"input_tokens": 10, "output_tokens": 0}
			fields["instructions"].(map[string]int)["input_tokens"] -= 10
		}
		reply := map[string]any{"type": "response.completed", "response": map[string]any{"id": fmt.Sprintf("resp_%d", number), "model": "fixture-sol", "status": "completed", "truncation": "disabled", "output": []any{map[string]any{"type": "message", "id": id, "status": "completed", "role": "assistant", "content": []any{map[string]any{"type": "output_text", "text": "ACK"}}}}, "usage": map[string]any{"input_tokens": reported, "output_tokens": 3, "total_tokens": reported + 3, "input_tokens_details": map[string]int{"cached_tokens": 800}, "attribution": map[string]any{"items": items, "request_fields": fields}}}}
		if reference {
			terminal := reply["response"].(map[string]any)
			delete(terminal["usage"].(map[string]any), "attribution")
			terminal["output"] = append([]any{map[string]any{"id": fmt.Sprintf("rs_%d", number), "type": "reasoning", "encrypted_content": "synthetic-opaque", "summary": []any{}}}, terminal["output"].([]any)...)
			if number == 2 && len(body.Input) < 4 {
				t.Errorf("second request did not replay the full history: %v", body.Input)
			}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		raw, _ := json.Marshal(reply)
		fmt.Fprintf(w, "event: response.completed\ndata: %s\n\n", raw)
	}))
	defer server.Close()
	checkFlowerInputPressure(t, "openai", "fixture-sol", server.URL, &calls, reference)
}

func writeGoogleAttributionResponse(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "text/event-stream")
	writeGoogleInteractionsFixture(w,
		map[string]any{"event_type": "interaction.created", "interaction": map[string]any{"id": "reply"}},
		map[string]any{"event_type": "step.start", "index": 0, "step": map[string]any{"type": "model_output"}},
		map[string]any{"event_type": "step.delta", "index": 0, "delta": map[string]any{"type": "text", "text": "ACK"}},
		map[string]any{"event_type": "step.stop", "index": 0},
		map[string]any{"event_type": "interaction.completed", "interaction": map[string]any{
			"id": "reply", "status": "completed", "usage": map[string]any{"total_input_tokens": 1200, "total_output_tokens": 3, "total_tokens": 1203},
		}},
	)
}

func TestFlowerNativeInputAcrossHTTPProviders(t *testing.T) {
	for _, tc := range []struct{ providerType, model string }{
		{"openai", "fixture-sol"}, {"kimi_code", "k3.1-pro"}, {"deepseek", "deepseek-v4-flash"}, {"anthropic", "claude-sonnet-4-6"},
		{"google", "gemini-3.8-flash"}, {"moonshot", "kimi-k2.6"}, {"openai_compatible", "fixture"}, {"openrouter", "fixture"},
		{"qwen", "fixture"}, {"chatglm", "fixture"}, {"xai", "fixture"}, {"groq", "fixture"}, {"ollama", "fixture"},
	} {
		t.Run(tc.providerType, func(t *testing.T) {
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				w.Header().Set("Content-Type", "text/event-stream")
				switch {
				case strings.HasSuffix(r.URL.Path, "/interactions"):
					writeGoogleAttributionResponse(w)
				case strings.HasSuffix(r.URL.Path, "/responses"):
					fmt.Fprint(w, `data: {"type":"response.completed","response":{"id":"reply","status":"completed","output":[{"type":"message","id":"msg","role":"assistant","status":"completed","content":[{"type":"output_text","text":"ACK"}]}],"usage":{"input_tokens":1200,"output_tokens":3,"total_tokens":1203}}}`+"\n\n")
				case strings.HasSuffix(r.URL.Path, "/chat/completions"):
					fmt.Fprint(w, `data: {"id":"reply","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"ACK"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1200,"completion_tokens":3,"total_tokens":1203}}`+"\n\ndata: [DONE]\n\n")
				case strings.HasSuffix(r.URL.Path, "/messages"):
					for _, event := range []struct{ kind, fields string }{
						{"message_start", `,"message":{"id":"reply","role":"assistant","type":"message","content":[],"usage":{"input_tokens":400,"cache_read_input_tokens":800,"output_tokens":0}}`},
						{"content_block_start", `,"index":0,"content_block":{"type":"text","text":""}`}, {"content_block_delta", `,"index":0,"delta":{"type":"text_delta","text":"ACK"}`},
						{"content_block_stop", `,"index":0`}, {"message_delta", `,"delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}`}, {"message_stop", ""},
					} {
						fmt.Fprintf(w, "event: %s\ndata: {\"type\":%q%s}\n\n", event.kind, event.kind, event.fields)
					}
				default:
					t.Errorf("unexpected endpoint: %s", r.URL.Path)
				}
			}))
			defer server.Close()
			checkFlowerInputPressure(t, tc.providerType, tc.model, server.URL, &calls, tc.providerType == "openai" || tc.providerType == "kimi_code" || tc.providerType == "anthropic" || tc.providerType == "google")
		})
	}
}

func checkFlowerInputPressure(t *testing.T, providerType, model, endpoint string, calls *atomic.Int32, reference bool) {
	t.Helper()
	base, err := newProviderAdapter(providerType, endpoint, "fixture", nil)
	if err != nil {
		t.Fatal(err)
	}
	configureOpenAIConnections(base, "fixture", endpoint, "api_key:", nil)
	adapter := newFloretProviderAdapter(base, providerType, model, ProviderControls{}, TurnBudgets{}, "")
	adapter.identity, err = redevenFloretGatewayIdentity("fixture", providerType, endpoint, model, adapter.stateCompatibilityRoute(), "api_key")
	if err != nil {
		t.Fatal(err)
	}
	samples := make(kimiContextSamples, 128)
	agent, err := flruntime.NewAgent(flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "fixture", Name: "Fixture"}, SystemPrompt: "Answer ACK.", Context: flconfig.ContextPolicy{ContextWindowTokens: 5200, ModelMaxOutputTokens: 512, MaxOutputTokens: 256, ReservedSummaryTokens: 256, RecentUserTokens: 128, RecentTailTokens: 256}}, adapter, flruntime.WithAgentEventSink(samples), flruntime.WithAgentProviderRetryPolicy(flruntime.ProviderRetryPolicy{Disabled: true}))
	if err != nil {
		t.Fatal(err)
	}
	host, err := flruntime.Open(t.Context(), flruntime.Options{Storage: storage.Memory()})
	if err != nil {
		t.Fatal(err)
	}
	defer host.Shutdown(context.Background())
	service, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) { return agent, nil }))
	if err != nil {
		t.Fatal(err)
	}
	thread, err := service.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "create"})
	if err != nil {
		t.Fatal(err)
	}
	for index, size := range []int{3000, 1100} {
		if _, err := service.Send(t.Context(), flruntime.SendInput{ThreadID: thread.ThreadID, RequestKey: flruntime.RequestKey(fmt.Sprintf("send-%d", index)), Input: flruntime.UserInput{Text: strings.Repeat(" sample", size)}}); err != nil {
			t.Fatal(err)
		}
		waitForFloretThreadIdle(t, service, thread.ThreadID)
	}
	var projected, confirmed observation.ContextStatus
	for len(samples) > 0 {
		s := <-samples
		t.Logf("phase=%s full=%d projected=%d source=%s native=%d", s.Phase, s.RequestEstimate.EstimatedInputTokens, s.ContextPressure.ProjectedInputTokens, s.ContextPressure.Source, s.Usage.WindowInputTokens)
		switch s.Phase {
		case observation.ContextPhaseProjectedRequest:
			projected = s
		case observation.ContextPhaseProviderUsage:
			confirmed = s
		}
	}
	view, err := service.(flruntime.ThreadContextReader).Context(t.Context(), thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	pressure := projected.ContextPressure
	sample, err := flowerContextSampleFromFloret(&projected)
	if err != nil || !sample.Available || sample.Measured || sample.InputTokens != pressure.ProjectedInputTokens || (sample.Source == "provider_execution_reference") != reference {
		t.Fatalf("projected context display=%+v err=%v", sample, err)
	}
	if reference && (pressure.Confidence != flconfig.EstimateApproximate || confirmed.ContextPressure.Confidence != flconfig.EstimateApproximate || confirmed.Usage.WindowInputTokens != 1200) {
		t.Fatalf("lost execution reference: %+v %+v", pressure, confirmed.ContextPressure)
	}
	for _, op := range view.Compactions {
		if op.Decision != nil && op.Decision.Before != nil {
			t.Logf("trigger=%d invalid=%s", op.Decision.Pressure.ProjectedInputTokens, op.Decision.Before.CalibrationInvalidReason)
		}
	}
	if calls.Load() != 2 || len(view.Compactions) != 0 || pressure.Source != "usage_anchored_delta" || pressure.ProjectedInputTokens <= 1200 || pressure.ProjectedInputTokens >= pressure.ThresholdTokens || projected.RequestEstimate.EstimatedInputTokens <= pressure.ThresholdTokens || confirmed.Usage.WindowInputTokens != 1200 {
		t.Fatalf("calls=%d compactions=%d full=%d pressure=%+v measured=%d", calls.Load(), len(view.Compactions), projected.RequestEstimate.EstimatedInputTokens, pressure, confirmed.Usage.WindowInputTokens)
	}
}

func TestFlowerDeepSeekBindsNativeInputToAttempt(t *testing.T) {
	base := &deepSeekProvider{baseURL: "https://api.deepseek.com", apiKey: "fixture", client: &http.Client{Transport: transportDeadlineRoundTripper(func(req *http.Request) (*http.Response, error) {
		const terminal = `{"type":"response.completed","response":{"id":"reply","status":"completed","output":[{"id":"msg","type":"message","role":"assistant","content":[{"type":"output_text","text":"ACK"}]}],"usage":{"input_tokens":100,"input_tokens_details":{"cached_tokens":60},"output_tokens":1,"total_tokens":101}}}`
		return &http.Response{StatusCode: 200, Request: req, Header: make(http.Header), Body: io.NopCloser(strings.NewReader("data: " + terminal + "\n\n"))}, nil
	})}}
	req := ModelGatewayRequest{Model: "deepseek-flash", AttemptID: "sent", Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "synthetic"}}}}}
	prepared, err := base.prepareTurn(t.Context(), req)
	if err != nil {
		t.Fatal(err)
	}
	defer prepared.Close()
	prefix := prepared.(flprovider.PreparedRequestMeasurement).InputMeasurementPrefix()
	res, err := prepared.StreamTurn(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if res.Measurement == nil || res.Measurement.Input != prefix || res.Measurement.AttemptID != req.AttemptID || res.Usage.InputTokens != 40 || res.Usage.CacheReadTokens != 60 {
		t.Fatalf("wrong evidence: %+v, usage=%+v", res.Measurement, res.Usage)
	}
}
