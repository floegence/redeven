package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	flprovider "github.com/floegence/floret/v7/provider"
)

func TestProviderPreparationFreezesDispatchedWireAndEstimate(t *testing.T) {
	cases := []struct{ provider, model, protocol, source string }{
		{"openai", "gpt-4o", "openai-responses", "o200k_base"},
		{"openai", "gpt-4o", "openai-chat-completions", "o200k_base"},
		{"anthropic", "claude-sonnet", "", "proxy_bpe"},
		{"moonshot", "kimi-k2.6", "", "proxy_bpe"},
		{"kimi_code", "k3.1-pro", "openai-responses", "proxy_bpe"},
		{"openrouter", "openai/gpt-4o", "", "o200k_base"},
		{"ollama", "local-model", "", "proxy_bpe"},
		{"qwen", "qwen-model", "", "proxy_bpe"},
		{"openai_compatible", "gpt-4o", "", "proxy_bpe"},
	}
	for _, tc := range cases {
		t.Run(tc.provider+tc.protocol, func(t *testing.T) {
			var calls atomic.Int32
			wire := make(chan []byte, 1)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				raw, err := io.ReadAll(r.Body)
				if err != nil {
					t.Error(err)
				}
				wire <- raw
				if tc.provider == "anthropic" {
					r.Body = io.NopCloser(bytes.NewReader(raw))
					(&anthropicMock{token: "ok"}).handle(w, r)
					return
				}
				if strings.HasSuffix(r.URL.Path, "/responses") {
					writeOpenAIResponsesSSE(w, r, tc.model, "resp_test", "ok")
					return
				}
				w.Header().Set("Content-Type", "text/event-stream")
				fmt.Fprint(w, "data: {\"id\":\"chat-test\",\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"ok\",\"reasoning_content\":\"reasoning\"},\"finish_reason\":null}]}\n\n")
				fmt.Fprint(w, "data: {\"id\":\"chat-test\",\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
			}))
			defer server.Close()
			key := "sk-test"
			if tc.provider == "anthropic" {
				key = "sk-ant-test"
			}
			gateway, err := newProviderAdapter(tc.provider, server.URL+"/v1", key, nil)
			if err != nil {
				t.Fatal(err)
			}
			request := ModelGatewayRequest{Model: tc.model, Protocol: tc.protocol, Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: strings.Repeat("Review the source code and explain the changes.\n", 100)}}}}, Tools: []ToolDef{{Name: "file_write", Strict: true, InputSchema: json.RawMessage(`{"type":"object","properties":{"content":{"type":"string"},"file_path":{"type":"string"}},"required":["file_path","content"],"additionalProperties":false}`)}}}
			request.ProviderControls.ReasoningCapability.Kind = "toggle"
			request.ProviderControls.ReasoningCapability.ResponseReasoningFields = []string{"reasoning_content"}
			prepared, err := gateway.(modelGatewayRequestPreparer).prepareTurn(context.Background(), request)
			if err != nil {
				t.Fatal(err)
			}
			original := prepared.RenderedPayloadFingerprint()
			fitted, err := prepared.(interface {
				withMaxOutputTokens(context.Context, int64) (preparedModelGatewayTurn, error)
			}).withMaxOutputTokens(t.Context(), 1234)
			if err != nil {
				t.Fatal(err)
			}
			if fitted.RenderedPayloadFingerprint() == original || prepared.RenderedPayloadFingerprint() != original {
				t.Fatal("refit must create a new frozen body")
			}
			if err := prepared.Close(); err != nil {
				t.Fatal(err)
			}
			prepared = fitted
			defer prepared.Close()
			if calls.Load() != 0 {
				t.Fatal("preparation dispatched network work")
			}
			var raw []byte
			if native, ok := prepared.(*preparedModelWire); ok {
				raw = bytes.Clone(native.payload)
			}
			estimate := prepared.TokenEstimate()
			if !strings.Contains(estimate.Source, tc.source) || estimate.EstimatedInputTokens >= 2500 {
				t.Fatalf("estimate not optimized: %+v", estimate)
			}
			request.Messages[0].Content[0].Text = "MUTATED"
			request.Tools[0].InputSchema[0] = '!'
			request.ProviderControls.ReasoningCapability.ResponseReasoningFields[0] = "mutated"
			result, err := prepared.StreamTurn(context.Background(), nil)
			if err != nil {
				t.Fatal(err)
			}
			actual := <-wire
			if !bytes.Contains(actual, []byte(`"properties":{"file_path":`)) {
				t.Fatalf("schema order lost after SDK encoding: %s", actual)
			}
			var final map[string]any
			if err := json.Unmarshal(actual, &final); err != nil {
				t.Fatal(err)
			}
			field := "max_tokens"
			if native, ok := prepared.(*preparedModelWire); ok {
				field = native.outputField
			}
			if final[field] != float64(1234) {
				t.Fatalf("final output limit: %v", final[field])
			}
			if (raw != nil && !bytes.Equal(raw, actual)) || prepared.RenderedPayloadFingerprint() != fmt.Sprintf("sha256:%x", sha256.Sum256(actual)) {
				t.Fatal("dispatched bytes differ from prepared fingerprint")
			}
			if tc.protocol == "openai-responses" {
				if estimate.Characters == nil {
					t.Fatal("frozen character attribution missing")
				}
				if got := independentResponseCharacters(t, actual); got != estimate.Characters.TotalCharacters {
					t.Fatalf("independent chars=%d frozen chars=%d", got, estimate.Characters.TotalCharacters)
				}
				estimate.Characters.Categories[0].Characters = -1
				if prepared.TokenEstimate().Characters.Validate() != nil {
					t.Fatal("prepared character copy aliases caller")
				}
			}
			if strings.Contains(string(actual), "MUTATED") || result.Text != "ok" {
				t.Fatalf("request/result changed: %q", result.Text)
			}
			if tc.provider != "anthropic" && tc.protocol != "openai-responses" && result.Reasoning != "reasoning" {
				t.Fatalf("caller mutation changed response parsing: %q", result.Reasoning)
			}
			if calls.Load() != 1 {
				t.Fatalf("dispatch count=%d", calls.Load())
			}
			if _, err := prepared.StreamTurn(context.Background(), nil); err == nil {
				t.Fatal("prepared request reused")
			}
			t.Logf("wire bytes=%d, estimated input tokens=%d, source=%s", len(actual), estimate.EstimatedInputTokens, estimate.Source)
		})
	}
}

func TestPreparedOpaqueReasoningKeepsWireWithoutInflatingBudget(t *testing.T) {
	var baseline int64
	for i, size := range []int{0, 285984} {
		encrypted := strings.Repeat("A", size)
		params := map[string]any{"instructions": "System.", "input": []any{map[string]any{"type": "reasoning", "encrypted_content": encrypted}, map[string]any{"role": "user", "content": "Continue."}}}
		var sent []byte
		prepared, err := newPreparedModelWire("openai", "gpt-6.1-sol", flprovider.RequestFormatOpenAIResponses, params, ModelGatewayRequest{}, providerToolContract{}, func(_ context.Context, _ ModelGatewayRequest, raw []byte, _ func(StreamEvent)) (ModelGatewayResult, error) {
			sent = bytes.Clone(raw)
			return ModelGatewayResult{Text: "done"}, nil
		})
		if err != nil {
			t.Fatal(err)
		}
		estimate := prepared.TokenEstimate()
		if i == 0 {
			baseline = estimate.EstimatedInputTokens
		}
		if estimate.EstimatedInputTokens != baseline || estimate.Breakdown.OpaqueBytes != int64(size) || estimate.Breakdown.AttributionCoverage != "partial" {
			t.Fatalf("invalid opaque estimate: %+v", estimate)
		}
		frozen := bytes.Clone(prepared.payload)
		replay, err := prepared.replay(t.Context(), flprovider.Request{})
		if err != nil {
			t.Fatal(err)
		}
		if err := prepared.Close(); err != nil {
			t.Fatal(err)
		}
		if _, err := replay.StreamTurn(t.Context(), nil); err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(sent, frozen) || !bytes.Contains(sent, []byte(encrypted)) {
			t.Fatal("opaque reasoning changed during prepared replay")
		}
		if err := replay.Close(); err != nil {
			t.Fatal(err)
		}
	}
}

func TestBatchedResponsesHistoryMatchesCompleteSDKInput(t *testing.T) {
	text := func(role, body string) Message {
		return Message{Role: role, Content: []ContentPart{{Type: "text", Text: body}}}
	}
	history := []Message{text("system", "First instruction")}
	for i := 1; i < 511; i++ {
		history = append(history, text("user", fmt.Sprintf("历史 <%d> 👩‍💻", i)))
	}
	history = append(history, Message{Role: "assistant", Content: []ContentPart{{Type: "tool_call", ToolName: "read_file", ToolCallID: "call_1", ArgsJSON: `{"p":"a"}`}}}, Message{Role: "tool", Content: []ContentPart{{Type: "tool_result", ToolCallID: "call_1", Text: "résultat"}}}, text("system", "Second instruction"), text("assistant", "ok"))
	aliases, err := newProviderToolContract([]ToolDef{{Name: "read_file"}})
	if err != nil {
		t.Fatal(err)
	}
	items, prompt, err := buildOpenAIResponsesInput(history, aliases, false)
	if err != nil {
		t.Fatal(err)
	}
	for _, ns := range []string{"", chatGPTToolNamespace} {
		p := openAIProvider{chatGPT: ns != ""}
		want, err := canonicalResponsesInput(items, ns)
		if err != nil {
			t.Fatal(err)
		}
		got, instructions, err := p.canonicalResponseMessages(history, aliases)
		if err != nil || instructions != prompt || len(got) != len(want) {
			t.Fatalf("batched request changed: %v, %q, %d", err, instructions, len(got))
		}
		for i := range want {
			if !bytes.Equal(got[i], want[i]) {
				t.Fatalf("namespace %q changed item %d", ns, i)
			}
		}
	}
}
func TestDetachedMessagePreparation(t *testing.T) {
	req := ModelGatewayRequest{Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "initial"}}}}}
	prepared, err := prepareModelGatewayImages(t.Context(), req)
	if err != nil {
		t.Fatal(err)
	}
	req.Messages[0].Content[0].Text = "replacement"
	req.Messages[0].Role = "system"
	if prepared.Messages[0].Role != "user" || prepared.Messages[0].Content[0].Text != "initial" {
		t.Fatal("prepared request retained caller storage")
	}
}
