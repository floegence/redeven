package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	flprovider "github.com/floegence/floret/v7/provider"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/config"
)

func TestGoogleInteractionsFloretAdapterUsesNativeToolHistoryAndAuthorizedImages(t *testing.T) {
	image := testModelImageURI(t)
	var requests []map[string]json.RawMessage
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1beta/interactions" || r.Header.Get("x-goog-api-key") != "google-test-key" || r.Header.Get("Authorization") != "" {
			t.Errorf("unexpected Google endpoint or authentication: path=%q", r.URL.Path)
		}
		var body map[string]json.RawMessage
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		var generation map[string]any
		if err := json.Unmarshal(body["generation_config"], &generation); err != nil || generation["thinking_level"] != "high" {
			t.Errorf("Google native thinking level=%s error=%v", body["generation_config"], err)
		}
		requests = append(requests, body)
		wire, _ := json.Marshal(body)
		if strings.Contains(string(wire), "private-resource-ref") || !strings.Contains(string(wire), `"type":"image"`) || !strings.Contains(string(wire), `"data":`) {
			t.Errorf("native request exposed an attachment descriptor or omitted authorized image content: %s", wire)
		}
		if len(requests) == 1 {
			writeGoogleInteractionsFixture(w,
				map[string]any{"event_type": "interaction.created", "interaction": map[string]any{"id": "interaction-1"}},
				map[string]any{"event_type": "step.start", "index": 0, "step": map[string]any{"type": "thought"}},
				map[string]any{"event_type": "step.delta", "index": 0, "delta": map[string]any{"type": "thought_signature", "signature": "signed-original-thought"}},
				map[string]any{"event_type": "step.stop", "index": 0},
				map[string]any{"event_type": "step.start", "index": 1, "step": map[string]any{"type": "function_call", "id": "lookup-call-1", "name": "lookup"}},
				map[string]any{"event_type": "step.delta", "index": 1, "delta": map[string]any{"type": "arguments_delta", "arguments": `{"city":"Paris"}`}},
				map[string]any{"event_type": "step.stop", "index": 1},
				map[string]any{"event_type": "interaction.completed", "interaction": map[string]any{"id": "interaction-1", "status": "requires_action"}},
			)
			return
		}
		var input []json.RawMessage
		if err := json.Unmarshal(body["input"], &input); err != nil {
			t.Error(err)
			return
		}
		var signedThought, functionCall, functionResult, imageContent bool
		for _, raw := range input {
			var step map[string]json.RawMessage
			if err := json.Unmarshal(raw, &step); err != nil {
				t.Error(err)
				continue
			}
			var kind string
			_ = json.Unmarshal(step["type"], &kind)
			switch kind {
			case "thought":
				var thought struct {
					Signature string `json:"signature"`
				}
				_ = json.Unmarshal(raw, &thought)
				signedThought = thought.Signature == "signed-original-thought"
			case "function_call":
				var call struct {
					ID        string         `json:"id"`
					Name      string         `json:"name"`
					Arguments map[string]any `json:"arguments"`
				}
				_ = json.Unmarshal(raw, &call)
				functionCall = call.ID == "lookup-call-1" && call.Name == "lookup" && call.Arguments["city"] == "Paris"
			case "function_result":
				var result struct {
					CallID string `json:"call_id"`
					Name   string `json:"name"`
				}
				_ = json.Unmarshal(raw, &result)
				functionResult = result.CallID == "lookup-call-1" && result.Name == "lookup"
			case "user_input":
				imageContent = strings.Contains(string(raw), `"type":"image"`) && strings.Contains(string(raw), `"data":`)
			}
		}
		if !signedThought || !functionCall || !functionResult || !imageContent || strings.Contains(string(wire), "tool_call_id") {
			t.Errorf("native continuation lost signed call/result or authorized image, or exposed descriptor: thought=%v call=%v result=%v image=%v body=%s", signedThought, functionCall, functionResult, imageContent, wire)
		}
		writeGoogleInteractionsFixture(w,
			map[string]any{"event_type": "interaction.created", "interaction": map[string]any{"id": "interaction-2"}},
			map[string]any{"event_type": "step.start", "index": 0, "step": map[string]any{"type": "model_output"}},
			map[string]any{"event_type": "step.delta", "index": 0, "delta": map[string]any{"type": "text", "text": "The weather is sunny."}},
			map[string]any{"event_type": "step.stop", "index": 0},
			map[string]any{"event_type": "interaction.completed", "interaction": map[string]any{"id": "interaction-2", "status": "completed"}},
		)
	}))
	defer server.Close()

	attachmentResolutions := 0
	adapter := newGoogleInteractionsFloretTestAdapter(t, server.URL+"/v1beta", func(_ context.Context, attachment flprovider.Attachment) (ContentPart, error) {
		attachmentResolutions++
		if attachment.ResourceRef != "private-resource-ref" || attachment.Name != "chart.png" || attachment.MIMEType != "image/png" || attachment.SizeBytes != 128 {
			t.Fatalf("attachment resolver received unexpected descriptor: %+v", attachment)
		}
		return ContentPart{Type: "image", FileURI: image, MimeType: "image/png"}, nil
	})
	tools := []fltools.ToolDefinition{{Name: "lookup", Description: "Look up a short factual answer.", InputSchema: map[string]any{"type": "object", "properties": map[string]any{"city": map[string]any{"type": "string"}}, "required": []string{"city"}}, Strict: true}}
	request := flprovider.Request{
		RunID: "google-run", PromptScopeID: "google-scope", Step: 1,
		Messages: []flprovider.Message{{Role: flprovider.RoleUser, Text: "Describe this chart and look up Paris weather.", Attachments: []flprovider.Attachment{{ResourceRef: "private-resource-ref", Name: "chart.png", MIMEType: "image/png", SizeBytes: 128}}}},
		Tools:    tools, Reasoning: config.AIReasoningSelection{Level: config.AIReasoningLevelHigh},
	}
	prepared, err := adapter.Prepare(t.Context(), request)
	if err != nil {
		t.Fatal(err)
	}
	replayer, ok := prepared.(flprovider.PreparedRequestReplay)
	if !ok {
		t.Fatal("Google prepared request does not support frozen retry")
	}
	retryRequest := request
	retryRequest.AttemptID, retryRequest.AttemptEpoch = "google-retry-attempt", 1
	first, err := replayer.PrepareRetry(t.Context(), retryRequest)
	if err != nil {
		t.Fatal(err)
	}
	if prepared.RenderedPayloadFingerprint() != first.RenderedPayloadFingerprint() {
		t.Fatal("Google transport retry changed the frozen native payload")
	}
	if err := prepared.Close(); err != nil {
		t.Fatal(err)
	}
	firstEvents, err := first.Stream(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var state *flprovider.State
	var toolCall bool
	for event := range firstEvents {
		if event.Err != nil {
			t.Fatal(event.Err)
		}
		if event.Type == flprovider.EventToolCalls && len(event.ToolCalls) == 1 {
			toolCall = event.ToolCalls[0].ID == "lookup-call-1" && event.ToolCalls[0].Name == "lookup" && event.ToolCalls[0].Args == `{"city":"Paris"}`
		}
		if event.Type == flprovider.EventDone {
			state = event.ResponseState
		}
	}
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	if attachmentResolutions != 1 {
		t.Fatalf("frozen retry re-resolved authorized attachment %d times", attachmentResolutions)
	}
	if !toolCall || state == nil || !strings.Contains(state.Kind, "google") {
		t.Fatalf("missing native tool call or opaque state: tool=%v state=%+v", toolCall, state)
	}
	request.PreviousState = state
	request.Step = 2
	request.Messages = append(request.Messages,
		flprovider.Message{Role: flprovider.RoleAssistant, Reasoning: "private reasoning", ToolCalls: []flprovider.ToolCall{{ID: "lookup-call-1", Name: "lookup", Args: `{"city":"Paris"}`}}},
		flprovider.Message{Role: flprovider.RoleTool, ToolResult: &flprovider.ToolResult{CallID: "lookup-call-1", ToolName: "lookup", Text: "Sunny"}},
	)
	second, err := adapter.Prepare(t.Context(), request)
	if err != nil {
		t.Fatal(err)
	}
	secondEvents, err := second.Stream(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var answer strings.Builder
	for event := range secondEvents {
		if event.Err != nil {
			t.Fatal(event.Err)
		}
		if event.Type == flprovider.EventDelta {
			answer.WriteString(event.Text)
		}
	}
	if err := second.Close(); err != nil {
		t.Fatal(err)
	}
	if answer.String() != "The weather is sunny." || len(requests) != 2 {
		t.Fatalf("follow-up answer=%q request_count=%d", answer.String(), len(requests))
	}
	for index, body := range requests {
		if string(body["store"]) != "false" || string(body["stream"]) != "true" {
			t.Errorf("request %d store/stream = %s/%s", index+1, body["store"], body["stream"])
		}
		if !strings.Contains(string(body["cache_control"]), `"mode":"off"`) {
			t.Errorf("request %d lacks explicit cache-off: %s", index+1, body["cache_control"])
		}
		var model string
		_ = json.Unmarshal(body["model"], &model)
		if model != "gemini-3.8-flash" {
			t.Errorf("request %d model=%q", index+1, model)
		}
	}
}

func TestGoogleInteractionsModelGatewayUsesNativeEndpoint(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if r.URL.Path != "/v1beta/interactions" || r.Header.Get("x-goog-api-key") != "google-test-key" {
			t.Errorf("desktop model gateway did not use native Google endpoint: path=%q", r.URL.Path)
		}
		var body map[string]json.RawMessage
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		var generation map[string]any
		if err := json.Unmarshal(body["generation_config"], &generation); err != nil || generation["thinking_level"] != "high" {
			t.Errorf("Google direct wire thinking level=%s error=%v", body["generation_config"], err)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeGoogleInteractionsFixture(w,
			map[string]any{"event_type": "interaction.created", "interaction": map[string]any{"id": "direct-1"}},
			map[string]any{"event_type": "step.start", "index": 0, "step": map[string]any{"type": "model_output"}},
			map[string]any{"event_type": "step.delta", "index": 0, "delta": map[string]any{"type": "text", "text": "Native direct response."}},
			map[string]any{"event_type": "step.stop", "index": 0},
			map[string]any{"event_type": "interaction.completed", "interaction": map[string]any{"id": "direct-1", "status": "completed"}},
		)
	}))
	defer server.Close()
	gateway, err := newProviderAdapter("google", server.URL+"/v1beta", "google-test-key", nil)
	if err != nil {
		t.Fatal(err)
	}
	var text strings.Builder
	result, err := gateway.StreamTurn(t.Context(), ModelGatewayRequest{
		RunID: "google-direct-run", PromptScopeID: "google-direct-scope",
		Model: "gemini-3.8-flash", Protocol: "google-interactions-v1",
		Messages:         []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "hello"}}}},
		ProviderControls: ProviderControls{ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelHigh}, ReasoningCapability: config.AIReasoningCapabilityForModel("google", "gemini-3.8-flash")},
	}, func(event StreamEvent) {
		if event.Type == StreamEventTextDelta {
			text.WriteString(event.Text)
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.Text != "Native direct response." || text.String() != result.Text || requests != 1 {
		t.Fatalf("result=%+v streamed=%q requests=%d", result, text.String(), requests)
	}
}

func TestGoogleInteractionsRejectsUnsupportedControlsAndMigratesLegacyState(t *testing.T) {
	var requests int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		w.Header().Set("Content-Type", "text/event-stream")
		writeGoogleInteractionsFixture(w,
			map[string]any{"event_type": "interaction.created", "interaction": map[string]any{"id": "legacy-1"}},
			map[string]any{"event_type": "step.start", "index": 0, "step": map[string]any{"type": "model_output"}},
			map[string]any{"event_type": "step.delta", "index": 0, "delta": map[string]any{"type": "text", "text": "Legacy history replayed."}},
			map[string]any{"event_type": "step.stop", "index": 0},
			map[string]any{"event_type": "interaction.completed", "interaction": map[string]any{"id": "legacy-1", "status": "completed"}},
		)
	}))
	defer server.Close()
	temperature := 0.3
	unsupported := newGoogleInteractionsFloretTestAdapter(t, server.URL+"/v1beta", nil)
	unsupported.controls.Temperature = &temperature
	if _, err := unsupported.Prepare(t.Context(), flprovider.Request{RunID: "run", PromptScopeID: "scope", Messages: []flprovider.Message{{Role: flprovider.RoleUser, Text: "hello"}}}); err == nil || !strings.Contains(err.Error(), "temperature") {
		t.Fatalf("unsupported temperature error=%v", err)
	}
	if requests != 0 {
		t.Fatalf("unsupported control dispatched %d requests", requests)
	}
	legacy := newGoogleInteractionsFloretTestAdapter(t, server.URL+"/v1beta", nil)
	prepared, err := legacy.Prepare(t.Context(), flprovider.Request{
		RunID: "legacy-run", PromptScopeID: "legacy-scope",
		PreviousState: &flprovider.State{Kind: legacyGeminiChatToolStateKind, ID: "gemini-3.8-flash", Attributes: map[string]string{"tool_signatures": "{}"}},
		Messages:      []flprovider.Message{{Role: flprovider.RoleUser, Text: "continue from canonical history"}},
	})
	if err != nil {
		t.Fatalf("legacy state should replay canonical history through Interactions: %v", err)
	}
	stream, err := prepared.Stream(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for event := range stream {
		if event.Err != nil {
			t.Fatal(event.Err)
		}
	}
	if err := prepared.Close(); err != nil {
		t.Fatal(err)
	}
	if requests != 1 {
		t.Fatalf("legacy state replay requests=%d, want 1", requests)
	}
}

func newGoogleInteractionsFloretTestAdapter(t *testing.T, endpoint string, resolver func(context.Context, flprovider.Attachment) (ContentPart, error)) *floretProviderAdapter {
	t.Helper()
	base, err := newProviderAdapter("google", endpoint, "google-test-key", nil)
	if err != nil {
		t.Fatal(err)
	}
	model := "gemini-3.8-flash"
	adapter := newFloretProviderAdapter(base, "google", model, ProviderControls{ReasoningCapability: config.AIReasoningCapabilityForModel("google", model)}, TurnBudgets{}, "")
	adapter.identity = flprovider.Identity{Provider: "google-test", Model: model, StateCompatibilityKey: "google-test:account-v1"}
	adapter.supportsImageInput, adapter.supportsFileInput = true, true
	adapter.attachmentResolver = resolver
	return adapter
}

func writeGoogleInteractionsFixture(w http.ResponseWriter, events ...any) {
	w.Header().Set("Content-Type", "text/event-stream")
	for _, event := range events {
		data, err := json.Marshal(event)
		if err != nil {
			fmt.Fprintf(w, "data: {}\n\n")
			continue
		}
		fmt.Fprintf(w, "data: %s\n\n", data)
	}
	if flusher, ok := w.(http.Flusher); ok {
		flusher.Flush()
	}
}
