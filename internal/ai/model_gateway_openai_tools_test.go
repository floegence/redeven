package ai

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
	openai "github.com/openai/openai-go/v3"
	oresponses "github.com/openai/openai-go/v3/responses"
	oshared "github.com/openai/openai-go/v3/shared"
)

func boolPtr(v bool) *bool { return &v }

func TestBuildOpenAITools_RespectsStrictFlag(t *testing.T) {
	t.Parallel()

	defs := []ToolDef{
		{
			Name:        "user_ask",
			Description: "Ask when execution needs user input.",
			Strict:      true,
			InputSchema: json.RawMessage(`{"type":"object","properties":{"question":{"type":"string"}},"required":["question"],"additionalProperties":false}`),
		},
	}

	aliases, err := newProviderToolContract(defs)
	if err != nil {
		t.Fatalf("newProviderToolContract: %v", err)
	}
	toolsStrict := buildOpenAITools(defs, true, aliases)
	if len(toolsStrict) != 1 || toolsStrict[0].OfFunction == nil {
		t.Fatalf("expected one function tool in strict mode")
	}
	if !toolsStrict[0].OfFunction.Strict.Valid() || !toolsStrict[0].OfFunction.Strict.Value {
		t.Fatalf("expected strict=true for strict mode")
	}

	toolsCompat := buildOpenAITools(defs, false, aliases)
	if len(toolsCompat) != 1 || toolsCompat[0].OfFunction == nil {
		t.Fatalf("expected one function tool in compatible mode")
	}
	if !toolsCompat[0].OfFunction.Strict.Valid() || toolsCompat[0].OfFunction.Strict.Value {
		t.Fatalf("expected strict=false for compatible mode")
	}
	for _, tools := range [][]oresponses.ToolUnionParam{toolsStrict, toolsCompat} {
		raw, err := json.Marshal(tools)
		if err != nil {
			t.Fatal(err)
		}
		var wire []struct {
			Name        string `json:"name"`
			Description string `json:"description"`
		}
		if err := json.Unmarshal(raw, &wire); err != nil {
			t.Fatal(err)
		}
		if len(wire) != 1 || wire[0].Name != defs[0].Name || wire[0].Description != defs[0].Description {
			t.Fatalf("tool description lost in provider request: %s", raw)
		}
	}
}

func TestResolveProviderWebSearchCapability_CuratedNativeProviders(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		provider   config.AIProvider
		modelName  string
		wantMode   string
		wantReason string
		wantTool   bool
	}{
		{
			name:       "catalog_supported",
			provider:   config.AIProvider{Type: "openai", BaseURL: "https://api.openai.com/v1"},
			modelName:  "gpt-5.5",
			wantMode:   providerWebSearchModeOpenAIResponsesBuiltin,
			wantReason: "catalog_supported",
		},
		{
			name:       "moonshot_kimi",
			provider:   config.AIProvider{Type: "moonshot"},
			modelName:  "kimi-k2.6",
			wantMode:   providerWebSearchModeKimiBuiltin,
			wantReason: "catalog_supported",
		},
		{
			name:       "glm_5_1",
			provider:   config.AIProvider{Type: "chatglm"},
			modelName:  "glm-5.1",
			wantMode:   providerWebSearchModeGLMWebSearchTool,
			wantReason: "catalog_supported",
		},
		{
			name:       "deepseek_v4_pro",
			provider:   config.AIProvider{Type: "deepseek"},
			modelName:  "deepseek-v4-pro",
			wantMode:   config.AIWebSearchDeepSeekHosted,
			wantReason: "catalog_supported",
		},
		{
			name:       "deepseek_v4_flash",
			provider:   config.AIProvider{Type: "deepseek"},
			modelName:  "deepseek-v4-flash",
			wantMode:   config.AIWebSearchDeepSeek,
			wantReason: "catalog_supported",
			wantTool:   true,
		},
		{
			name:       "qwen_plus",
			provider:   config.AIProvider{Type: "qwen"},
			modelName:  "qwen3.6-plus",
			wantMode:   providerWebSearchModeQwenResponsesWebSearch,
			wantReason: "catalog_supported",
		},
		{
			name:       "qwen_plus_snapshot",
			provider:   config.AIProvider{Type: "qwen"},
			modelName:  "qwen3.6-plus-2026-04-02",
			wantMode:   providerWebSearchModeQwenResponsesWebSearch,
			wantReason: "catalog_supported",
		},
		{
			name:       "qwen_flash",
			provider:   config.AIProvider{Type: "qwen"},
			modelName:  "qwen3.6-flash",
			wantMode:   providerWebSearchModeQwenResponsesWebSearch,
			wantReason: "catalog_supported",
		},
		{
			name:       "qwen_flash_snapshot",
			provider:   config.AIProvider{Type: "qwen"},
			modelName:  "qwen3.6-flash-2026-04-16",
			wantMode:   providerWebSearchModeQwenResponsesWebSearch,
			wantReason: "catalog_supported",
		},
		{
			name:       "qwen_max_preview_default_off",
			provider:   config.AIProvider{Type: "qwen"},
			modelName:  "qwen3.6-max-preview",
			wantMode:   providerWebSearchModeDisabled,
			wantReason: "model_disabled",
		},
		{
			name:       "not_configured",
			provider:   config.AIProvider{Type: "openai_compatible", WebSearch: &config.AIProviderWebSearch{Enabled: false, Source: config.AIWebSearchSourceNative}},
			modelName:  "custom-model",
			wantMode:   providerWebSearchModeDisabled,
			wantReason: "provider_disabled",
		},
		{
			name:       "openai_compatible_builtin",
			provider:   config.AIProvider{Type: "openai_compatible", WebSearch: &config.AIProviderWebSearch{Enabled: true, Source: config.AIWebSearchSourceNative}},
			modelName:  "custom-model",
			wantMode:   providerWebSearchModeOpenAIResponsesBuiltin,
			wantReason: "configured",
		},
		{
			name:       "openai_compatible_brave",
			provider:   config.AIProvider{Type: "openai_compatible", WebSearch: &config.AIProviderWebSearch{Enabled: true, Source: config.AIWebSearchSourceBrave}},
			modelName:  "custom-model",
			wantMode:   providerWebSearchModeExternalBrave,
			wantReason: "configured",
			wantTool:   true,
		},
	}

	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			capability := resolveProviderWebSearchCapability(tc.provider, tc.modelName)
			if capability.Mode != tc.wantMode {
				t.Fatalf("Mode=%q, want %q", capability.Mode, tc.wantMode)
			}
			if capability.Reason != tc.wantReason {
				t.Fatalf("Reason=%q, want %q", capability.Reason, tc.wantReason)
			}
			if capability.LocalTool() != tc.wantTool {
				t.Fatalf("RegisterTool=%v, want %v", capability.LocalTool(), tc.wantTool)
			}
		})
	}
}

func TestOpenAIWireToolName_WebSearchAvoidsHostedCollision(t *testing.T) {
	t.Parallel()

	if got := openAIWireToolName("web.search"); got != "web_search_tool" {
		t.Fatalf("openAIWireToolName(web.search)=%q, want web_search_tool", got)
	}
	if got := openAIWireToolName("command_read_output"); got != "command_read_output" {
		t.Fatalf("openAIWireToolName(command_read_output)=%q, want command_read_output", got)
	}
}

func TestCanonicalProviderToolName_PreservesNames(t *testing.T) {
	t.Parallel()

	aliases, err := newProviderToolContract([]ToolDef{{Name: "file_read"}})
	if err != nil {
		t.Fatalf("newProviderToolContract: %v", err)
	}
	if got := canonicalProviderToolName("file_read", aliases); got != "file_read" {
		t.Fatalf("canonicalProviderToolName(file_read)=%q, want file_read", got)
	}
	if got := canonicalProviderToolName("web_search", aliases); got != "web_search" {
		t.Fatalf("canonicalProviderToolName(web_search)=%q, want preserved unknown name", got)
	}
}

func TestProviderToolContract_RejectCollision(t *testing.T) {
	t.Parallel()

	_, err := newProviderToolContract([]ToolDef{{Name: "file_read"}, {Name: "file_read"}})
	if err == nil || !strings.Contains(err.Error(), "duplicate") {
		t.Fatalf("collision error=%v", err)
	}
}

func TestProviderToolContract_RejectNonCanonicalTerminalName(t *testing.T) {
	t.Parallel()

	_, err := newProviderToolContract([]ToolDef{{Name: "terminal.read"}})
	if err == nil || !strings.Contains(err.Error(), "invalid callable") {
		t.Fatalf("canonical-name error=%v", err)
	}
}

func TestBuildAnthropicTools_PreservesCanonicalName(t *testing.T) {
	wire, err := anthropicWireForTest(t, ModelGatewayRequest{Tools: []ToolDef{{Name: "command_read_output", InputSchema: json.RawMessage(`{"type":"object"}`)}}})
	if err != nil {
		t.Fatal(err)
	}
	tools := wire["tools"].([]any)
	if len(tools) != 1 || tools[0].(map[string]any)["name"] != "command_read_output" {
		t.Fatalf("tools=%v", tools)
	}
}

func TestOpenAICompatibleResponses_TerminalReadToolAliasRoundTrip(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/responses") {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		f, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}
		writeOpenAISSEJSON(w, f, map[string]any{
			"type": "response.created",
			"response": map[string]any{
				"id":         "resp_terminal_read_alias",
				"created_at": time.Now().Unix(),
				"model":      "gpt-5-mini",
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"type":         "response.output_item.added",
			"output_index": 0,
			"item": map[string]any{
				"type":      "function_call",
				"id":        "fc_terminal_read_alias",
				"call_id":   "call_terminal_read_alias",
				"name":      "command_read_output",
				"arguments": `{"process_id":"proc-1","description":"Read curl output","after_seq":0}`,
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"type":         "response.output_item.done",
			"output_index": 0,
			"item": map[string]any{
				"type":      "function_call",
				"id":        "fc_terminal_read_alias",
				"call_id":   "call_terminal_read_alias",
				"name":      "command_read_output",
				"arguments": `{"process_id":"proc-1","description":"Read curl output","after_seq":0}`,
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"type": "response.completed",
			"response": map[string]any{
				"id":     "resp_terminal_read_alias",
				"model":  "gpt-5-mini",
				"status": "completed",
				"usage": map[string]any{
					"input_tokens":  1,
					"output_tokens": 1,
				},
			},
		})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		f.Flush()
	}))
	t.Cleanup(srv.Close)

	adapter, err := newProviderAdapter("openai", strings.TrimSuffix(srv.URL, "/")+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	events := []StreamEvent{}
	res, err := adapter.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:    "gpt-5-mini",
		Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "read"}}}},
		Tools: []ToolDef{
			{Name: "command_read_output", InputSchema: json.RawMessage(`{"type":"object"}`)},
		},
	}, func(event StreamEvent) {
		if event.ToolCall != nil {
			events = append(events, event)
		}
	})
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if len(res.ToolCalls) != 1 {
		t.Fatalf("tool calls=%d, want 1", len(res.ToolCalls))
	}
	if got := strings.TrimSpace(res.ToolCalls[0].Name); got != "command_read_output" {
		t.Fatalf("tool name=%q, want command_read_output", got)
	}
	if len(events) == 0 {
		t.Fatal("missing streamed tool call events")
	}
	if got := strings.Join(streamEventTexts(events, StreamEventToolCallDelta), ""); got != `{"process_id":"proc-1","description":"Read curl output","after_seq":0}` {
		t.Fatalf("argument fragments=%q, want each received byte exactly once", got)
	}
	seenTypes := map[StreamEventType]bool{}
	for _, event := range events {
		seenTypes[event.Type] = true
		if got := strings.TrimSpace(event.ToolCall.Name); got != "command_read_output" {
			t.Fatalf("streamed tool name=%q, want command_read_output", got)
		}
	}
	for _, eventType := range []StreamEventType{StreamEventToolCallStart, StreamEventToolCallDelta, StreamEventToolCallEnd} {
		if !seenTypes[eventType] {
			t.Fatalf("missing streamed event type %q: %#v", eventType, events)
		}
	}
}

func TestOpenAICompatibleResponses_PreservesUnregisteredWireToolName(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		f := w.(http.Flusher)
		args := `{"query":"weather"}`
		writeOpenAISSEJSON(w, f, map[string]any{
			"type": "response.output_item.added", "output_index": 0,
			"item": map[string]any{
				"type": "function_call", "id": "fc_unknown", "call_id": "call_unknown", "name": "web_search", "arguments": args,
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"type": "response.output_item.done", "output_index": 0,
			"item": map[string]any{
				"type": "function_call", "id": "fc_unknown", "call_id": "call_unknown", "name": "web_search", "arguments": args,
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"type": "response.completed",
			"response": map[string]any{
				"id": "resp_unknown", "model": "gpt-5-mini", "status": "completed",
				"usage": map[string]any{"input_tokens": 1, "output_tokens": 1},
			},
		})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		f.Flush()
	}))
	t.Cleanup(srv.Close)

	adapter, err := newProviderAdapter("openai", strings.TrimSuffix(srv.URL, "/")+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	result, err := adapter.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:    "gpt-5-mini",
		Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "search"}}}},
		Tools:    []ToolDef{{Name: "command_run", InputSchema: json.RawMessage(`{"type":"object"}`)}},
	}, nil)
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if len(result.ToolCalls) != 1 || result.ToolCalls[0].Name != "web_search" {
		t.Fatalf("tool calls=%#v, want preserved web_search", result.ToolCalls)
	}
}

func TestBuildOpenAIInput_ReplaysUnknownToolCallAndResult(t *testing.T) {
	t.Parallel()

	aliases, err := newProviderToolContract([]ToolDef{{Name: "command_run"}})
	if err != nil {
		t.Fatalf("newProviderToolContract: %v", err)
	}
	calls := []ToolCall{{ID: "call_unknown", Name: "web_search", Args: map[string]any{"query": "weather"}}}
	history := []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "search"}}}}
	history = append(history, buildToolCallMessages(calls, "")...)
	history = append(history, buildToolResultMessages([]ToolResult{{
		ToolID: "call_unknown", ToolName: "web_search", Status: toolResultStatusError,
		Summary: `ERROR: unknown tool "web_search"`,
	}}, calls)...)

	input, _, err := buildOpenAIInput(history, aliases)
	if err != nil {
		t.Fatalf("buildOpenAIInput: %v", err)
	}
	raw, err := json.Marshal(input)
	if err != nil {
		t.Fatalf("marshal input: %v", err)
	}
	if !strings.Contains(string(raw), `"name":"web_search"`) {
		t.Fatalf("responses history did not preserve unknown tool name: %s", raw)
	}
	if !strings.Contains(string(raw), "unknown tool") || !strings.Contains(string(raw), "web_search") {
		t.Fatalf("responses history did not preserve unknown-tool result: %s", raw)
	}
}

func TestOpenAICompatibleChat_PreservesUnregisteredWireToolName(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		f := w.(http.Flusher)
		writeOpenAISSEJSON(w, f, map[string]any{
			"id": "chatcmpl_unknown_alias", "object": "chat.completion.chunk", "created": time.Now().Unix(), "model": "compat-model",
			"choices": []any{map[string]any{"index": 0, "finish_reason": nil, "delta": map[string]any{
				"role": "assistant", "tool_calls": []any{map[string]any{
					"index": 0, "id": "call_unknown_alias", "type": "function",
					"function": map[string]any{"name": "web_search", "arguments": `{"query":"weather"}`},
				}},
			}}},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id": "chatcmpl_unknown_alias", "object": "chat.completion.chunk", "created": time.Now().Unix(), "model": "compat-model",
			"choices": []any{map[string]any{"index": 0, "finish_reason": "tool_calls", "delta": map[string]any{}}},
		})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		f.Flush()
	}))
	t.Cleanup(srv.Close)

	adapter, err := newProviderAdapter("openai_compatible", strings.TrimSuffix(srv.URL, "/")+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	events := []StreamEvent{}
	result, err := adapter.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:    "compat-model",
		Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "run"}}}},
		Tools:    []ToolDef{{Name: "command_run", InputSchema: json.RawMessage(`{"type":"object"}`)}},
	}, func(event StreamEvent) {
		if event.ToolCall != nil {
			events = append(events, event)
		}
	})
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if len(result.ToolCalls) != 1 || result.ToolCalls[0].Name != "web_search" {
		t.Fatalf("tool calls=%#v, want preserved web_search", result.ToolCalls)
	}
	if len(events) != 3 {
		t.Fatalf("tool events=%#v, want start/delta/end", events)
	}
	for _, event := range events {
		if event.ToolCall.Name != "web_search" {
			t.Fatalf("tool event=%#v, want preserved web_search", event)
		}
	}
}

func TestOpenAICompatibleChat_ReplaysUnknownToolCallAndResult(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request map[string]any
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Fatalf("decode request: %v", err)
		}
		messages, _ := request["messages"].([]any)
		requestJSON, _ := json.Marshal(messages)
		if !strings.Contains(string(requestJSON), `"name":"web_search"`) {
			t.Fatalf("request did not preserve unknown assistant tool call: %s", requestJSON)
		}
		replayedUnknownResult := false
		for _, item := range messages {
			message, _ := item.(map[string]any)
			if strings.TrimSpace(anyString(message["role"])) != "tool" {
				continue
			}
			content := anyString(message["content"])
			if strings.Contains(content, "unknown tool") && strings.Contains(content, "web_search") {
				replayedUnknownResult = true
				break
			}
		}
		if !replayedUnknownResult {
			t.Fatalf("request did not replay unknown-tool result: %s", requestJSON)
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		f := w.(http.Flusher)
		writeOpenAISSEJSON(w, f, map[string]any{
			"id": "chatcmpl_replay_unknown", "object": "chat.completion.chunk", "created": time.Now().Unix(), "model": "compat-model",
			"choices": []any{map[string]any{"index": 0, "finish_reason": nil, "delta": map[string]any{"role": "assistant", "content": "continued"}}},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id": "chatcmpl_replay_unknown", "object": "chat.completion.chunk", "created": time.Now().Unix(), "model": "compat-model",
			"choices": []any{map[string]any{"index": 0, "finish_reason": "stop", "delta": map[string]any{}}},
		})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		f.Flush()
	}))
	t.Cleanup(srv.Close)

	history := []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "search"}}}}
	calls := []ToolCall{{ID: "call_unknown", Name: "web_search", Args: map[string]any{"query": "weather"}}}
	history = append(history, buildToolCallMessages(calls, "")...)
	history = append(history, buildToolResultMessages([]ToolResult{{
		ToolID: "call_unknown", ToolName: "web_search", Status: toolResultStatusError,
		Summary: `ERROR: unknown tool "web_search"`,
	}}, calls)...)

	adapter, err := newProviderAdapter("openai_compatible", strings.TrimSuffix(srv.URL, "/")+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	result, err := adapter.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:    "compat-model",
		Messages: history,
		Tools:    []ToolDef{{Name: "command_run", InputSchema: json.RawMessage(`{"type":"object"}`)}},
	}, nil)
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if result.Text != "continued" {
		t.Fatalf("text=%q, want continued", result.Text)
	}
}

func TestOpenAICompatibleChat_FileReadToolAliasRoundTrip(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/chat/completions") {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatalf("decode request: %v", err)
		}
		tools, _ := req["tools"].([]any)
		if len(tools) != 1 {
			t.Fatalf("tools=%d, want 1", len(tools))
		}
		tool, _ := tools[0].(map[string]any)
		fn, _ := tool["function"].(map[string]any)
		if got := strings.TrimSpace(anyString(fn["name"])); got != "file_read" {
			t.Fatalf("tool function name=%q, want file_read", got)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		f, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_file_read_alias",
			"object":  "chat.completion.chunk",
			"created": time.Now().Unix(),
			"model":   "gpt-5-mini",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"role": "assistant",
						"tool_calls": []any{
							map[string]any{
								"index": 0,
								"id":    "call_file_read_alias",
								"type":  "function",
								"function": map[string]any{
									"name": "file_read",
								},
							},
						},
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_file_read_alias",
			"object":  "chat.completion.chunk",
			"created": time.Now().Unix(),
			"model":   "gpt-5-mini",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"tool_calls": []any{
							map[string]any{
								"index": 0,
								"function": map[string]any{
									"arguments": `{"file_path":`,
								},
							},
						},
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_file_read_alias",
			"object":  "chat.completion.chunk",
			"created": time.Now().Unix(),
			"model":   "gpt-5-mini",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"tool_calls": []any{
							map[string]any{
								"index": 0,
								"function": map[string]any{
									"arguments": `"README.md"}`,
								},
							},
						},
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_file_read_alias",
			"object":  "chat.completion.chunk",
			"created": time.Now().Unix(),
			"model":   "gpt-5-mini",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": "tool_calls",
					"delta":         map[string]any{},
				},
			},
		})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		f.Flush()
	}))
	t.Cleanup(srv.Close)

	adapter, err := newProviderAdapter("openai_compatible", strings.TrimSuffix(srv.URL, "/")+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	events := []StreamEvent{}
	res, err := adapter.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:    "gpt-5-mini",
		Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "read"}}}},
		Tools: []ToolDef{
			{Name: "file_read", InputSchema: json.RawMessage(`{"type":"object","properties":{"file_path":{"type":"string"}},"required":["file_path"],"additionalProperties":false}`)},
		},
	}, func(event StreamEvent) {
		if event.ToolCall != nil {
			events = append(events, event)
		}
	})
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if len(res.ToolCalls) != 1 {
		t.Fatalf("tool calls=%d, want 1", len(res.ToolCalls))
	}
	if got := strings.TrimSpace(res.ToolCalls[0].Name); got != "file_read" {
		t.Fatalf("tool name=%q, want file_read", got)
	}
	if len(events) == 0 {
		t.Fatal("missing streamed tool call events")
	}
	for _, event := range events {
		if got := strings.TrimSpace(event.ToolCall.Name); got != "file_read" {
			t.Fatalf("streamed tool name=%q, want file_read", got)
		}
	}
}

func TestOpenAICompatibleBuiltinWebSearch_AttachesResponsesHostedTool(t *testing.T) {
	t.Parallel()

	requestBody := make(chan string, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/responses") {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		body, _ := io.ReadAll(r.Body)
		_ = r.Body.Close()
		select {
		case requestBody <- string(body):
		default:
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		f, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}
		writeOpenAISSEJSON(w, f, map[string]any{
			"type": "response.created",
			"response": map[string]any{
				"id":         "resp_builtin_search",
				"created_at": time.Now().Unix(),
				"model":      "compat-model",
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{"type": "response.output_text.delta", "delta": "ok"})
		writeOpenAISSEJSON(w, f, map[string]any{
			"type": "response.completed",
			"response": map[string]any{
				"id":     "resp_builtin_search",
				"model":  "compat-model",
				"status": "completed",
				"output": []any{map[string]any{"type": "message", "id": "resp_builtin_search-message", "role": "assistant", "status": "completed", "content": []any{map[string]any{"type": "output_text", "text": "ok", "annotations": []any{}}}}},
				"usage": map[string]any{
					"input_tokens":  1,
					"output_tokens": 1,
				},
			},
		})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		f.Flush()
	}))
	t.Cleanup(srv.Close)

	adapter, err := newProviderAdapter("openai_compatible", strings.TrimSuffix(srv.URL, "/")+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	res, err := adapter.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:         "compat-model",
		Messages:      []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "search"}}}},
		WebSearchMode: providerWebSearchModeOpenAIResponsesBuiltin,
		Protocol:      "openai-responses",
	}, nil)
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if strings.TrimSpace(res.Text) != "ok" {
		t.Fatalf("Text=%q, want ok", res.Text)
	}

	var rawBody string
	select {
	case rawBody = <-requestBody:
	default:
		t.Fatalf("missing request body")
	}
	var req map[string]any
	if err := json.Unmarshal([]byte(rawBody), &req); err != nil {
		t.Fatalf("unmarshal request body: %v\n%s", err, rawBody)
	}
	tools, ok := req["tools"].([]any)
	if !ok || len(tools) == 0 {
		t.Fatalf("tools=%v, want hosted web-search tool in request body %s", req["tools"], rawBody)
	}
	for _, rawTool := range tools {
		tool, _ := rawTool.(map[string]any)
		if strings.TrimSpace(anyString(tool["type"])) == "web_search" {
			return
		}
	}
	t.Fatalf("tools=%v, want web_search", tools)
}

func TestDecorateChatCompletionParams_WebSearchPayloads(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		mode       string
		wantSubstr []string
		denySubstr []string
	}{
		{
			name: "kimi_builtin",
			mode: providerWebSearchModeKimiBuiltin,
			wantSubstr: []string{
				`"type":"builtin_function"`,
				`"name":"$web_search"`,
			},
			denySubstr: []string{`"thinking"`},
		},
		{
			name: "glm_web_search",
			mode: providerWebSearchModeGLMWebSearchTool,
			wantSubstr: []string{
				`"type":"web_search"`,
				`"web_search":{"search_result":true}`,
			},
			denySubstr: []string{`"enable_search":true`},
		},
		{
			name:       "disabled",
			mode:       providerWebSearchModeDisabled,
			denySubstr: []string{`web_search`, `enable_search`, `$web_search`, `thinking`},
		},
	}

	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			params := openai.ChatCompletionNewParams{
				Model:    oshared.ChatModel("test-model"),
				Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
			}
			tools := []openai.ChatCompletionToolUnionParam{}
			if err := decorateChatCompletionParams(&params, ModelGatewayRequest{WebSearchMode: tc.mode}, &tools); err != nil {
				t.Fatal(err)
			}
			if len(tools) > 0 {
				params.Tools = tools
			}
			raw, err := json.Marshal(params)
			if err != nil {
				t.Fatalf("Marshal params: %v", err)
			}
			payload := string(raw)
			for _, want := range tc.wantSubstr {
				if !strings.Contains(payload, want) {
					t.Fatalf("payload missing %s: %s", want, payload)
				}
			}
			for _, deny := range tc.denySubstr {
				if strings.Contains(payload, deny) {
					t.Fatalf("payload unexpectedly contains %s: %s", deny, payload)
				}
			}
		})
	}
}

func TestApplyChatReasoning_KimiToggleUsesThinkingType(t *testing.T) {
	t.Parallel()

	params := openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("kimi-k2.6"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelOff},
		ReasoningCapability: config.AIReasoningCapability{
			Kind:             "toggle",
			SupportedLevels:  []string{"off", "default"},
			DefaultLevel:     "default",
			DisableSupported: true,
			WireShape:        "kimi_thinking_type",
			DisableShape:     "thinking.type=disabled",
			SourceURLs:       []string{"https://platform.moonshot.ai/docs/api/chat"},
			SourceCheckedAt:  "2026-06-23",
			Fixture:          "kimi_k2_toggle",
		},
	}); err != nil {
		t.Fatalf("applyChatReasoning: %v", err)
	}
	raw, err := json.Marshal(params)
	if err != nil {
		t.Fatalf("Marshal params: %v", err)
	}
	payload := string(raw)
	if !strings.Contains(payload, `"thinking":{"type":"disabled"}`) {
		t.Fatalf("payload missing Kimi disabled thinking: %s", payload)
	}
}

func TestDecorateResponsesParams_WebSearchPayloads(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		mode       string
		wantSubstr []string
		denySubstr []string
	}{
		{
			name: "openai_builtin",
			mode: providerWebSearchModeOpenAIResponsesBuiltin,
			wantSubstr: []string{
				`"type":"web_search"`,
				`"include":["web_search_call.action.sources"]`,
			},
		},
		{
			name: "qwen_responses_web_search",
			mode: providerWebSearchModeQwenResponsesWebSearch,
			wantSubstr: []string{
				`"type":"web_search"`,
			},
			denySubstr: []string{`"enable_search":true`, `web_search_call.action.sources`},
		},
		{
			name:       "disabled",
			mode:       providerWebSearchModeDisabled,
			denySubstr: []string{`web_search`, `enable_search`, `$web_search`, `thinking`},
		},
	}

	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			params := oresponses.ResponseNewParams{
				Model: oshared.ResponsesModel("test-model"),
				Input: oresponses.ResponseNewParamsInputUnion{OfInputItemList: oresponses.ResponseInputParam{
					oresponses.ResponseInputItemParamOfMessage("hello", oresponses.EasyInputMessageRoleUser),
				}},
			}
			tools := []oresponses.ToolUnionParam{}
			decorateResponsesParams(&params, tc.mode, &tools)
			if len(tools) > 0 {
				params.Tools = tools
			}
			raw, err := json.Marshal(params)
			if err != nil {
				t.Fatalf("Marshal params: %v", err)
			}
			payload := string(raw)
			for _, want := range tc.wantSubstr {
				if !strings.Contains(payload, want) {
					t.Fatalf("payload missing %s: %s", want, payload)
				}
			}
			for _, deny := range tc.denySubstr {
				if strings.Contains(payload, deny) {
					t.Fatalf("payload unexpectedly contains %s: %s", deny, payload)
				}
			}
		})
	}
}

func TestQwenResponsesBuiltinWebSearch_AttachesResponsesTool(t *testing.T) {
	t.Parallel()

	requestBody := make(chan string, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/responses") {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		body, _ := io.ReadAll(r.Body)
		_ = r.Body.Close()
		select {
		case requestBody <- string(body):
		default:
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		f, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}
		writeOpenAISSEJSON(w, f, map[string]any{
			"type": "response.created",
			"response": map[string]any{
				"id":         "resp_qwen_builtin_search",
				"created_at": time.Now().Unix(),
				"model":      "qwen3.6-plus",
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{"type": "response.output_text.delta", "delta": "ok"})
		writeOpenAISSEJSON(w, f, map[string]any{
			"type": "response.completed",
			"response": map[string]any{
				"id":     "resp_qwen_builtin_search",
				"model":  "qwen3.6-plus",
				"status": "completed",
				"output": []any{map[string]any{"type": "message", "id": "resp_qwen_builtin_search-message", "role": "assistant", "status": "completed", "content": []any{map[string]any{"type": "output_text", "text": "ok", "annotations": []any{}}}}},
				"usage": map[string]any{
					"input_tokens":  1,
					"output_tokens": 1,
				},
			},
		})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		f.Flush()
	}))
	t.Cleanup(srv.Close)

	adapter, err := newProviderAdapter("qwen", strings.TrimSuffix(srv.URL, "/")+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	res, err := adapter.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:         "qwen3.6-plus",
		Messages:      []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "search"}}}},
		WebSearchMode: providerWebSearchModeQwenResponsesWebSearch,
		Protocol:      "openai-responses",
	}, nil)
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if strings.TrimSpace(res.Text) != "ok" {
		t.Fatalf("Text=%q, want ok", res.Text)
	}

	var rawBody string
	select {
	case rawBody = <-requestBody:
	default:
		t.Fatalf("missing request body")
	}
	var req map[string]any
	if err := json.Unmarshal([]byte(rawBody), &req); err != nil {
		t.Fatalf("unmarshal request body: %v\n%s", err, rawBody)
	}
	tools, ok := req["tools"].([]any)
	if !ok || len(tools) == 0 {
		t.Fatalf("tools=%v, want hosted web-search tool in request body %s", req["tools"], rawBody)
	}
	for _, rawTool := range tools {
		tool, _ := rawTool.(map[string]any)
		if strings.TrimSpace(anyString(tool["type"])) == "web_search" {
			return
		}
	}
	t.Fatalf("tools=%v, want web_search", tools)
}

func TestQwenProviderReasoningUsesChatEndpoint(t *testing.T) {
	t.Parallel()

	requestBody := make(chan string, 1)
	requestPath := make(chan string, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/chat/completions") {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		body, _ := io.ReadAll(r.Body)
		_ = r.Body.Close()
		select {
		case requestPath <- strings.TrimSpace(r.URL.Path):
		default:
		}
		select {
		case requestBody <- string(body):
		default:
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		f, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_qwen_reasoning",
			"object":  "chat.completion.chunk",
			"choices": []any{map[string]any{"delta": map[string]any{"content": "ok"}}},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_qwen_reasoning",
			"object":  "chat.completion.chunk",
			"choices": []any{map[string]any{"finish_reason": "stop", "delta": map[string]any{}}},
			"usage":   map[string]any{"prompt_tokens": 1, "completion_tokens": 1},
		})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		f.Flush()
	}))
	t.Cleanup(srv.Close)

	adapter, err := newProviderAdapter("qwen", strings.TrimSuffix(srv.URL, "/")+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	res, err := adapter.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:    "qwen3.6-plus",
		Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "reason"}}}},
		ProviderControls: ProviderControls{
			ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelDefault, BudgetTokens: 4096},
			ReasoningCapability: config.AIReasoningCapabilityForModel("qwen", "qwen3.6-plus"),
		},
	}, nil)
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if strings.TrimSpace(res.Text) != "ok" {
		t.Fatalf("Text=%q, want ok", res.Text)
	}
	var path string
	select {
	case path = <-requestPath:
	default:
		t.Fatalf("missing request path")
	}
	if !strings.HasSuffix(path, "/chat/completions") {
		t.Fatalf("path=%s, want /chat/completions", path)
	}
	var rawBody string
	select {
	case rawBody = <-requestBody:
	default:
		t.Fatalf("missing request body")
	}
	for _, want := range []string{`"enable_thinking":true`, `"thinking_budget":4096`} {
		if !strings.Contains(rawBody, want) {
			t.Fatalf("request body missing %s: %s", want, rawBody)
		}
	}
}

func TestNewProviderAdapter_OpenAIStrictPolicy(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name     string
		typ      string
		baseURL  string
		override *bool
		expected bool
	}{
		{name: "openai", typ: "openai", baseURL: "https://api.openai.com/v1", expected: true},
		{name: "openai_official_default_base_url", typ: "openai", baseURL: "", expected: true},
		{name: "openai_custom_endpoint", typ: "openai", baseURL: "https://custom-openai.example.test/v1", expected: false},
		{name: "openai_compatible", typ: "openai_compatible", baseURL: "https://example.com/v1", expected: false},
		{name: "chatglm", typ: "chatglm", baseURL: "https://open.bigmodel.cn/api/paas/v4/", expected: false},
		{name: "deepseek", typ: "deepseek", baseURL: "https://api.deepseek.com", expected: false},
		{name: "qwen", typ: "qwen", baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", expected: false},
		{name: "moonshot", typ: "moonshot", baseURL: "https://api.moonshot.cn/v1", expected: false},
		{name: "openai_custom_endpoint_override_true", typ: "openai", baseURL: "https://endpoint.example/v1", override: boolPtr(true), expected: true},
		{name: "openai_official_override_false", typ: "openai", baseURL: "https://api.openai.com/v1", override: boolPtr(false), expected: false},
	}

	for _, tc := range cases {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			provider, err := newProviderAdapter(tc.typ, tc.baseURL, "sk-test", tc.override)
			if err != nil {
				t.Fatalf("newProviderAdapter error: %v", err)
			}
			strict := false
			switch p := provider.(type) {
			case *openAIProvider:
				strict = p.strictToolSchema
			case *moonshotProvider:
				strict = p.strictToolSchema
			case *deepSeekProvider:
				strict = p.strictTools
			default:
				t.Fatalf("unexpected provider type %T", provider)
			}
			if strict != tc.expected {
				t.Fatalf("strictToolSchema mismatch, got=%v want=%v", strict, tc.expected)
			}
		})
	}
}
