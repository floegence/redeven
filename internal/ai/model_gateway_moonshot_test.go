package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/config"
)

func TestMoonshotProvider_StreamTurn_TextResponse(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Fatalf("method=%s, want POST", r.Method)
		}
		if !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/chat/completions") {
			t.Fatalf("path=%s, want /chat/completions", r.URL.Path)
		}
		if got := strings.TrimSpace(r.Header.Get("Authorization")); got != "Bearer sk-test" {
			t.Fatalf("authorization=%q, want Bearer sk-test", got)
		}

		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatalf("decode request: %v", err)
		}
		if strings.TrimSpace(reqString(req, "model")) != "kimi-k2.6" {
			t.Fatalf("model=%q, want kimi-k2.6", reqString(req, "model"))
		}
		if !anyBool(req["stream"]) {
			t.Fatalf("stream=%v, want true", req["stream"])
		}

		f, ok := w.(http.Flusher)
		if !ok {
			t.Fatalf("response writer does not support flushing")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_1",
			"object":  "chat.completion.chunk",
			"created": 123,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"role": "assistant",
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_1",
			"object":  "chat.completion.chunk",
			"created": 123,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"content": "MOON",
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_1",
			"object":  "chat.completion.chunk",
			"created": 123,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"content": "SHOT_OK",
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_1",
			"object":  "chat.completion.chunk",
			"created": 123,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": "stop",
					"delta":         map[string]any{},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_1",
			"object":  "chat.completion.chunk",
			"created": 123,
			"model":   "kimi-k2.6",
			"choices": []any{},
			"usage": map[string]any{
				"prompt_tokens":     10,
				"completion_tokens": 3,
				"total_tokens":      13,
				"completion_tokens_details": map[string]any{
					"reasoning_tokens": 2,
				},
			},
		})
	}))
	defer srv.Close()

	provider, err := newProviderAdapter("moonshot", srv.URL+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}

	events := make([]StreamEvent, 0, 4)
	result, err := provider.StreamTurn(context.Background(), ModelGatewayRequest{
		Model: "kimi-k2.6",
		Messages: []Message{
			{Role: "user", Content: []ContentPart{{Type: "text", Text: "hello"}}},
		},
		Budgets: TurnBudgets{MaxOutputToken: 128},
	}, func(event StreamEvent) {
		events = append(events, event)
	})
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if result.Text != "MOONSHOT_OK" {
		t.Fatalf("text=%q, want MOONSHOT_OK", result.Text)
	}
	if result.FinishReason != "stop" {
		t.Fatalf("finish_reason=%q, want stop", result.FinishReason)
	}
	if len(result.ToolCalls) != 0 {
		t.Fatalf("tool_calls=%d, want 0", len(result.ToolCalls))
	}
	if result.Usage.InputTokens != 10 || result.Usage.OutputTokens != 3 || result.Usage.ReasoningTokens != 2 {
		t.Fatalf("usage=%+v, want prompt=10 completion=3 reasoning=2", result.Usage)
	}

	if countStreamEvent(events, StreamEventTextDelta) != 2 {
		t.Fatalf("text delta count=%d, want 2", countStreamEvent(events, StreamEventTextDelta))
	}
	if !containsStreamEvent(events, StreamEventFinishReason) {
		t.Fatalf("missing finish reason event")
	}
	if got := strings.Join(streamEventTexts(events, StreamEventTextDelta), ""); got != "MOONSHOT_OK" {
		t.Fatalf("text deltas=%q, want MOONSHOT_OK", got)
	}
}

func TestMoonshotProvider_Turn_ToolCallResponse(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/chat/completions") {
			t.Fatalf("path=%s, want /chat/completions", r.URL.Path)
		}
		if got := strings.TrimSpace(r.Header.Get("Authorization")); got != "Bearer sk-test" {
			t.Fatalf("authorization=%q, want Bearer sk-test", got)
		}

		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatalf("decode request: %v", err)
		}
		if strings.TrimSpace(reqString(req, "model")) != "kimi-k2.6" {
			t.Fatalf("model=%q, want kimi-k2.6", reqString(req, "model"))
		}
		if got := extractOpenAIToolNames(req); len(got) != 1 || got[0] != "user_ask" {
			t.Fatalf("tool_names=%v, want [user_ask]", got)
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":      "chatcmpl_turn_tool_1",
			"object":  "chat.completion",
			"created": 125,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": "tool_calls",
					"message": map[string]any{
						"role":              "assistant",
						"content":           "",
						"reasoning_content": "Ask the user for the next decision.",
						"tool_calls": []any{
							map[string]any{
								"id":   "user_ask:0",
								"type": "function",
								"function": map[string]any{
									"name":      "user_ask",
									"arguments": `{"questions":[{"id":"direction","header":"Direction","question":"Which direction should I take?","is_secret":false,"response_mode":"select_or_write","choices_exhaustive":false,"choices":[{"choice_id":"a","label":"Option A","kind":"select"}]}],"reason_code":"user_decision_required","required_from_user":["Choose the next direction."],"evidence_refs":[]}`,
								},
							},
						},
					},
				},
			},
			"usage": map[string]any{
				"prompt_tokens":     20,
				"completion_tokens": 12,
				"total_tokens":      32,
				"completion_tokens_details": map[string]any{
					"reasoning_tokens": 4,
				},
			},
		})
	}))
	defer srv.Close()

	provider, err := newProviderAdapter("moonshot", srv.URL+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	direct, ok := provider.(directModelGateway)
	if !ok {
		t.Fatalf("provider does not implement directModelGateway")
	}

	result, err := direct.Turn(context.Background(), ModelGatewayRequest{
		Model: "kimi-k2.6",
		Messages: []Message{
			{Role: "user", Content: []ContentPart{{Type: "text", Text: "ask the user"}}},
		},
		Tools: []ToolDef{{Name: "user_ask"}},
	})
	if err != nil {
		t.Fatalf("Turn: %v", err)
	}
	if result.FinishReason != "tool_calls" {
		t.Fatalf("finish_reason=%q, want tool_calls", result.FinishReason)
	}
	if strings.TrimSpace(result.Reasoning) != "Ask the user for the next decision." {
		t.Fatalf("reasoning=%q", result.Reasoning)
	}
	if len(result.ToolCalls) != 1 {
		t.Fatalf("tool_calls=%d, want 1", len(result.ToolCalls))
	}
	if result.ToolCalls[0].Name != "user_ask" {
		t.Fatalf("tool_name=%q, want user_ask", result.ToolCalls[0].Name)
	}
	if got := strings.TrimSpace(anyString(result.ToolCalls[0].Args["reason_code"])); got != AskUserReasonUserDecisionRequired {
		t.Fatalf("tool_args=%v, want reason_code=%s", result.ToolCalls[0].Args, AskUserReasonUserDecisionRequired)
	}
}

func TestMoonshotProvider_PreservesUnknownToolNamesInStreamAndDirectResponses(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request map[string]any
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Fatalf("decode request: %v", err)
		}
		if anyBool(request["stream"]) {
			f := w.(http.Flusher)
			w.Header().Set("Content-Type", "text/event-stream")
			writeOpenAISSEJSON(w, f, map[string]any{
				"id": "chatcmpl_unknown_stream", "object": "chat.completion.chunk", "created": 126, "model": "kimi-k2.6",
				"choices": []any{map[string]any{"index": 0, "finish_reason": nil, "delta": map[string]any{
					"role": "assistant", "tool_calls": []any{map[string]any{
						"index": 0, "id": "call_unknown_stream", "type": "function",
						"function": map[string]any{"name": "web_search", "arguments": `{"query":"weather"}`},
					}},
				}}},
			})
			writeOpenAISSEJSON(w, f, map[string]any{
				"id": "chatcmpl_unknown_stream", "object": "chat.completion.chunk", "created": 126, "model": "kimi-k2.6",
				"choices": []any{map[string]any{"index": 0, "finish_reason": "tool_calls", "delta": map[string]any{}}},
			})
			return
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": "chatcmpl_unknown_direct", "object": "chat.completion", "created": 126, "model": "kimi-k2.6",
			"choices": []any{map[string]any{
				"index": 0, "finish_reason": "tool_calls",
				"message": map[string]any{
					"role": "assistant", "content": "",
					"tool_calls": []any{map[string]any{
						"id": "call_unknown_direct", "type": "function",
						"function": map[string]any{"name": "web_search", "arguments": `{"query":"weather"}`},
					}},
				},
			}},
			"usage": map[string]any{"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
		})
	}))
	t.Cleanup(srv.Close)

	provider, err := newProviderAdapter("moonshot", srv.URL+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}
	request := ModelGatewayRequest{
		Model:    "kimi-k2.6",
		Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "search"}}}},
		Tools:    []ToolDef{{Name: "terminal_exec", InputSchema: json.RawMessage(`{"type":"object"}`)}},
	}
	streamResult, err := provider.StreamTurn(context.Background(), request, nil)
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if len(streamResult.ToolCalls) != 1 || streamResult.ToolCalls[0].Name != "web_search" {
		t.Fatalf("stream tool calls=%#v, want preserved web_search", streamResult.ToolCalls)
	}

	direct := provider.(directModelGateway)
	directResult, err := direct.Turn(context.Background(), request)
	if err != nil {
		t.Fatalf("Turn: %v", err)
	}
	if len(directResult.ToolCalls) != 1 || directResult.ToolCalls[0].Name != "web_search" {
		t.Fatalf("direct tool calls=%#v, want preserved web_search", directResult.ToolCalls)
	}
}

func TestMoonshotProvider_StreamTurn_PreservesReasoningFragmentWhitespace(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/chat/completions") {
			t.Fatalf("path=%s, want /chat/completions", r.URL.Path)
		}

		f, ok := w.(http.Flusher)
		if !ok {
			t.Fatalf("response writer does not support flushing")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_reasoning_spacing_1",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"role":              "assistant",
						"reasoning_content": "Let",
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_reasoning_spacing_1",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"reasoning_content": " me",
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_reasoning_spacing_1",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"reasoning_content": " think clearly.",
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_reasoning_spacing_1",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": "stop",
					"delta":         map[string]any{},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_reasoning_spacing_1",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{},
			"usage": map[string]any{
				"prompt_tokens":     14,
				"completion_tokens": 4,
				"total_tokens":      18,
				"completion_tokens_details": map[string]any{
					"reasoning_tokens": 3,
				},
			},
		})
	}))
	defer srv.Close()

	provider, err := newProviderAdapter("moonshot", srv.URL+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}

	events := make([]StreamEvent, 0, 5)
	result, err := provider.StreamTurn(context.Background(), ModelGatewayRequest{
		Model: "kimi-k2.6",
		Messages: []Message{
			{Role: "user", Content: []ContentPart{{Type: "text", Text: "think out loud"}}},
		},
	}, func(event StreamEvent) {
		events = append(events, event)
	})
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}

	if result.Reasoning != "Let me think clearly." {
		t.Fatalf("reasoning=%q, want %q", result.Reasoning, "Let me think clearly.")
	}
	if got := strings.Join(streamEventTexts(events, StreamEventThinkingDelta), ""); got != "Let me think clearly." {
		t.Fatalf("thinking deltas=%q, want %q", got, "Let me think clearly.")
	}
	if countStreamEvent(events, StreamEventThinkingDelta) != 3 {
		t.Fatalf("thinking delta count=%d, want 3", countStreamEvent(events, StreamEventThinkingDelta))
	}
}

func TestMoonshotProvider_StreamTurn_ToolCallAliasRoundTrip(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/chat/completions") {
			t.Fatalf("path=%s, want /chat/completions", r.URL.Path)
		}

		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatalf("decode request: %v", err)
		}
		if !anyBool(req["stream"]) {
			t.Fatalf("stream=%v, want true", req["stream"])
		}

		tools, _ := req["tools"].([]any)
		if len(tools) != 1 {
			t.Fatalf("tools=%d, want 1", len(tools))
		}
		tool, _ := tools[0].(map[string]any)
		fn, _ := tool["function"].(map[string]any)
		if got := strings.TrimSpace(anyString(fn["name"])); got != "terminal_exec" {
			t.Fatalf("tool function name=%q, want terminal_exec", got)
		}

		f, ok := w.(http.Flusher)
		if !ok {
			t.Fatalf("response writer does not support flushing")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_2",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"role": "assistant",
						"tool_calls": []any{
							map[string]any{
								"index": 0,
								"id":    "call_1",
								"type":  "function",
								"function": map[string]any{
									"name": "terminal_exec",
								},
							},
						},
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_2",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"tool_calls": []any{
							map[string]any{
								"index": 0,
								"function": map[string]any{
									"arguments": `{"cmd":`,
								},
							},
						},
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_2",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"tool_calls": []any{
							map[string]any{
								"index": 0,
								"function": map[string]any{
									"arguments": `"pwd"}`,
								},
							},
						},
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_2",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": "tool_calls",
					"delta":         map[string]any{},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_test_2",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{},
			"usage": map[string]any{
				"prompt_tokens":     20,
				"completion_tokens": 5,
				"total_tokens":      25,
			},
		})
	}))
	defer srv.Close()

	provider, err := newProviderAdapter("moonshot", srv.URL+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}

	events := make([]StreamEvent, 0, 8)
	result, err := provider.StreamTurn(context.Background(), ModelGatewayRequest{
		Model: "kimi-k2.6",
		Messages: []Message{
			{Role: "user", Content: []ContentPart{{Type: "text", Text: "run pwd"}}},
		},
		Tools: []ToolDef{
			{
				Name:        "terminal_exec",
				Description: "Run shell command",
				InputSchema: json.RawMessage(`{"type":"object","properties":{"cmd":{"type":"string"}},"required":["cmd"]}`),
			},
		},
	}, func(event StreamEvent) {
		events = append(events, event)
	})
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}

	if result.FinishReason != "tool_calls" {
		t.Fatalf("finish_reason=%q, want tool_calls", result.FinishReason)
	}
	if len(result.ToolCalls) != 1 {
		t.Fatalf("tool_calls=%d, want 1", len(result.ToolCalls))
	}
	call := result.ToolCalls[0]
	if call.ID != "call_1" {
		t.Fatalf("tool_call.id=%q, want call_1", call.ID)
	}
	if call.Name != "terminal_exec" {
		t.Fatalf("tool_call.name=%q, want terminal_exec", call.Name)
	}
	if got := strings.TrimSpace(anyString(call.Args["cmd"])); got != "pwd" {
		t.Fatalf("tool_call.args.cmd=%q, want pwd", got)
	}
	if !containsStreamEvent(events, StreamEventToolCallStart) || !containsStreamEvent(events, StreamEventToolCallEnd) {
		t.Fatalf("missing tool call stream events")
	}
	if got := strings.Join(streamEventTexts(events, StreamEventToolCallDelta), ""); got != `{"cmd":"pwd"}` {
		t.Fatalf("argument fragments=%q, want each received byte exactly once", got)
	}
	if countStreamEvent(events, StreamEventToolCallDelta) != 2 {
		t.Fatalf("tool call delta count=%d, want 2", countStreamEvent(events, StreamEventToolCallDelta))
	}
}

func TestMoonshotProvider_StreamTurn_ToolCallHistoryKeepsReasoningContent(t *testing.T) {
	t.Parallel()

	var requestCount atomic.Int32
	const reasoningContent = "I should inspect system metrics before summarizing."

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqIndex := requestCount.Add(1)
		if !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/chat/completions") {
			t.Fatalf("path=%s, want /chat/completions", r.URL.Path)
		}

		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatalf("decode request: %v", err)
		}

		switch reqIndex {
		case 1:
			f, ok := w.(http.Flusher)
			if !ok {
				t.Fatalf("response writer does not support flushing")
			}
			w.Header().Set("Content-Type", "text/event-stream")
			writeOpenAISSEJSON(w, f, map[string]any{
				"id":      "chatcmpl_reasoning_1",
				"object":  "chat.completion.chunk",
				"created": 125,
				"model":   "kimi-k3.1-pro",
				"choices": []any{
					map[string]any{
						"index":         0,
						"finish_reason": nil,
						"delta": map[string]any{
							"role":              "assistant",
							"reasoning_content": reasoningContent,
							"tool_calls": []any{
								map[string]any{
									"index": 0,
									"id":    "call_reasoning_1",
									"type":  "function",
									"function": map[string]any{
										"name":      "terminal_exec",
										"arguments": `{"cmd":"uptime"}`,
									},
								},
							},
						},
					},
				},
			})
			writeOpenAISSEJSON(w, f, map[string]any{
				"id":      "chatcmpl_reasoning_1",
				"object":  "chat.completion.chunk",
				"created": 125,
				"model":   "kimi-k3.1-pro",
				"choices": []any{
					map[string]any{
						"index":         0,
						"finish_reason": "tool_calls",
						"delta":         map[string]any{},
					},
				},
			})
			writeOpenAISSEJSON(w, f, map[string]any{
				"id":      "chatcmpl_reasoning_1",
				"object":  "chat.completion.chunk",
				"created": 125,
				"model":   "kimi-k3.1-pro",
				"choices": []any{},
				"usage": map[string]any{
					"prompt_tokens":     30,
					"completion_tokens": 6,
					"total_tokens":      36,
					"completion_tokens_details": map[string]any{
						"reasoning_tokens": 4,
					},
				},
			})
		case 2:
			messages, _ := req["messages"].([]any)
			var assistantWithTool map[string]any
			for _, item := range messages {
				msg, _ := item.(map[string]any)
				if msg == nil {
					continue
				}
				if strings.TrimSpace(anyString(msg["role"])) != "assistant" {
					continue
				}
				if toolCalls, ok := msg["tool_calls"].([]any); ok && len(toolCalls) > 0 {
					assistantWithTool = msg
					break
				}
			}
			if assistantWithTool == nil {
				t.Fatalf("missing assistant tool_call history message")
			}
			gotReasoning := strings.TrimSpace(anyString(assistantWithTool["reasoning_content"]))
			if gotReasoning != reasoningContent {
				t.Fatalf("reasoning_content=%q, want %q", gotReasoning, reasoningContent)
			}

			f, ok := w.(http.Flusher)
			if !ok {
				t.Fatalf("response writer does not support flushing")
			}
			w.Header().Set("Content-Type", "text/event-stream")
			writeOpenAISSEJSON(w, f, map[string]any{
				"id":      "chatcmpl_reasoning_2",
				"object":  "chat.completion.chunk",
				"created": 126,
				"model":   "kimi-k3.1-pro",
				"choices": []any{
					map[string]any{
						"index":         0,
						"finish_reason": nil,
						"delta": map[string]any{
							"role":    "assistant",
							"content": "done",
						},
					},
				},
			})
			writeOpenAISSEJSON(w, f, map[string]any{
				"id":      "chatcmpl_reasoning_2",
				"object":  "chat.completion.chunk",
				"created": 126,
				"model":   "kimi-k3.1-pro",
				"choices": []any{
					map[string]any{
						"index":         0,
						"finish_reason": "stop",
						"delta":         map[string]any{},
					},
				},
			})
			writeOpenAISSEJSON(w, f, map[string]any{
				"id":      "chatcmpl_reasoning_2",
				"object":  "chat.completion.chunk",
				"created": 126,
				"model":   "kimi-k3.1-pro",
				"choices": []any{},
				"usage": map[string]any{
					"prompt_tokens":     12,
					"completion_tokens": 2,
					"total_tokens":      14,
				},
			})
		default:
			t.Fatalf("unexpected request count=%d", reqIndex)
		}
	}))
	defer srv.Close()

	provider, err := newProviderAdapter("moonshot", srv.URL+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}

	firstResult, err := provider.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:            "kimi-k3.1-pro",
		ProviderControls: ProviderControls{ReasoningCapability: config.AIReasoningCapabilityForModel("moonshot", "kimi-k3.1-pro")},
		Messages: []Message{
			{Role: "user", Content: []ContentPart{{Type: "text", Text: "check load"}}},
		},
		Tools: []ToolDef{
			{
				Name:        "terminal_exec",
				Description: "Run shell command",
				InputSchema: json.RawMessage(`{"type":"object","properties":{"cmd":{"type":"string"}},"required":["cmd"]}`),
			},
		},
	}, nil)
	if err != nil {
		t.Fatalf("first StreamTurn: %v", err)
	}
	if strings.TrimSpace(firstResult.Reasoning) != reasoningContent {
		t.Fatalf("first reasoning=%q, want %q", firstResult.Reasoning, reasoningContent)
	}
	if len(firstResult.ToolCalls) != 1 {
		t.Fatalf("first tool_calls=%d, want 1", len(firstResult.ToolCalls))
	}

	history := []Message{
		{Role: "user", Content: []ContentPart{{Type: "text", Text: "check load"}}},
	}
	history = append(history, buildToolCallMessages(firstResult.ToolCalls, firstResult.Reasoning)...)
	history = append(history, buildToolResultMessages([]ToolResult{
		{
			ToolID:   firstResult.ToolCalls[0].ID,
			ToolName: firstResult.ToolCalls[0].Name,
			Status:   toolResultStatusSuccess,
			Summary:  "ok",
		},
	}, firstResult.ToolCalls)...)
	history = append(history, Message{Role: "user", Content: []ContentPart{{Type: "text", Text: "continue"}}})

	secondResult, err := provider.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:            "kimi-k3.1-pro",
		Messages:         history,
		ProviderControls: ProviderControls{ReasoningCapability: config.AIReasoningCapabilityForModel("moonshot", "kimi-k3.1-pro")},
	}, nil)
	if err != nil {
		t.Fatalf("second StreamTurn: %v", err)
	}
	if strings.TrimSpace(secondResult.Text) != "done" {
		t.Fatalf("second text=%q, want done", secondResult.Text)
	}
	if requestCount.Load() != 2 {
		t.Fatalf("request_count=%d, want 2", requestCount.Load())
	}
}

func TestMoonshotProvider_StreamTurn_AddsBuiltinWebSearchTool(t *testing.T) {
	t.Parallel()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(strings.TrimSpace(r.URL.Path), "/chat/completions") {
			t.Fatalf("path=%s, want /chat/completions", r.URL.Path)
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
		if got := strings.TrimSpace(anyString(tool["type"])); got != "builtin_function" {
			t.Fatalf("tool type=%q, want builtin_function", got)
		}
		fn, _ := tool["function"].(map[string]any)
		if got := strings.TrimSpace(anyString(fn["name"])); got != "$web_search" {
			t.Fatalf("builtin tool name=%q, want $web_search", got)
		}
		if _, ok := req["thinking"]; ok {
			t.Fatalf("web search must not mutate reasoning controls: %v", req["thinking"])
		}

		f, ok := w.(http.Flusher)
		if !ok {
			t.Fatalf("response writer does not support flushing")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_web_search_1",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": nil,
					"delta": map[string]any{
						"role":    "assistant",
						"content": "searched",
					},
				},
			},
		})
		writeOpenAISSEJSON(w, f, map[string]any{
			"id":      "chatcmpl_web_search_1",
			"object":  "chat.completion.chunk",
			"created": 124,
			"model":   "kimi-k2.6",
			"choices": []any{
				map[string]any{
					"index":         0,
					"finish_reason": "stop",
					"delta":         map[string]any{},
				},
			},
		})
		fmt.Fprint(w, "data: [DONE]\n\n")
		f.Flush()
	}))
	defer srv.Close()

	provider, err := newProviderAdapter("moonshot", srv.URL+"/v1", "sk-test", nil)
	if err != nil {
		t.Fatalf("newProviderAdapter: %v", err)
	}

	result, err := provider.StreamTurn(context.Background(), ModelGatewayRequest{
		Model:         "kimi-k2.6",
		WebSearchMode: providerWebSearchModeKimiBuiltin,
		Messages: []Message{
			{Role: "user", Content: []ContentPart{{Type: "text", Text: "latest docs"}}},
		},
	}, nil)
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if strings.TrimSpace(result.Text) != "searched" {
		t.Fatalf("text=%q, want searched", result.Text)
	}
}

func containsStreamEvent(events []StreamEvent, typ StreamEventType) bool {
	for _, event := range events {
		if event.Type == typ {
			return true
		}
	}
	return false
}

func countStreamEvent(events []StreamEvent, typ StreamEventType) int {
	count := 0
	for _, event := range events {
		if event.Type == typ {
			count += 1
		}
	}
	return count
}

func streamEventTexts(events []StreamEvent, typ StreamEventType) []string {
	out := make([]string, 0, len(events))
	for _, event := range events {
		if event.Type == typ {
			out = append(out, event.Text)
		}
	}
	return out
}

func reqString(req map[string]any, key string) string {
	if req == nil {
		return ""
	}
	return anyString(req[key])
}

func anyString(v any) string {
	switch val := v.(type) {
	case string:
		return val
	default:
		return ""
	}
}

func anyBool(v any) bool {
	switch val := v.(type) {
	case bool:
		return val
	case fmt.Stringer:
		return strings.EqualFold(strings.TrimSpace(val.String()), "true")
	default:
		return false
	}
}

func TestKimiK3UsesCompletionTokenLimitAndEffort(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		if body["max_completion_tokens"] != float64(8192) || body["max_tokens"] != nil || body["reasoning_effort"] != "high" {
			t.Errorf("incorrect Kimi K3 controls: %+v", body)
		}
		if body["stream"] == true {
			w.Header().Set("Content-Type", "text/event-stream")
			writeOpenAISSEJSON(w, w.(http.Flusher), map[string]any{"id": "kimi-result", "object": "chat.completion.chunk", "model": "kimi-k3", "choices": []any{map[string]any{"index": 0, "delta": map[string]any{"content": "ok"}, "finish_reason": "stop"}}})
		} else {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":"kimi-result","object":"chat.completion","model":"kimi-k3","choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}]}`))
		}
	}))
	defer server.Close()
	gateway, err := newProviderAdapter("moonshot", server.URL, "test-key", nil)
	if err != nil {
		t.Fatal(err)
	}
	req := ModelGatewayRequest{Model: "kimi-k3", Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "hello"}}}}, Budgets: TurnBudgets{MaxOutputToken: 8192}, ProviderControls: ProviderControls{ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelHigh}, ReasoningCapability: config.AIReasoningCapabilityForModel("moonshot", "kimi-k3")}}
	if result, err := gateway.StreamTurn(context.Background(), req, nil); err != nil || result.Text != "ok" {
		t.Fatalf("stream: %+v, %v", result, err)
	}
	if result, err := gateway.(*moonshotProvider).Turn(context.Background(), req); err != nil || result.Text != "ok" {
		t.Fatalf("turn: %+v, %v", result, err)
	}
}
