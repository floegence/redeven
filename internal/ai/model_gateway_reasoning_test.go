package ai

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/config"
	openai "github.com/openai/openai-go/v3"
	oresponses "github.com/openai/openai-go/v3/responses"
	oshared "github.com/openai/openai-go/v3/shared"
)

func TestApplyResponsesReasoningOpenAIEffort(t *testing.T) {
	t.Parallel()

	params := oresponses.ResponseNewParams{
		Model: oshared.ResponsesModel("gpt-5.4"),
		Input: oresponses.ResponseNewParamsInputUnion{
			OfString: openai.String("hello"),
		},
	}
	if err := applyResponsesReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelXHigh},
		ReasoningCapability: config.AIReasoningCapabilityForModel("openai", "gpt-5.4"),
	}); err != nil {
		t.Fatalf("applyResponsesReasoning: %v", err)
	}
	payload := mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"reasoning":{"effort":"xhigh"}`) {
		t.Fatalf("payload missing OpenAI reasoning effort: %s", payload)
	}
}

func TestApplyChatReasoningGLM52OffUsesThinkingToggle(t *testing.T) {
	params := openai.ChatCompletionNewParams{Model: "glm-5.2", Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")}}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelOff},
		ReasoningCapability: config.AIReasoningCapabilityForModel("chatglm", "glm-5.2"),
	}); err != nil {
		t.Fatal(err)
	}
	payload := mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"thinking":{"type":"disabled"}`) || strings.Contains(payload, `"reasoning_effort"`) {
		t.Fatalf("GLM Off must use its thinking toggle: %s", payload)
	}
}

func TestCurrentCatalogReasoningReachesFinalWire(t *testing.T) {
	for _, model := range []string{"gemini-4-argon", "gemini-4-carbon"} {
		params := openai.ChatCompletionNewParams{Model: oshared.ChatModel(model), Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")}}
		if err := applyChatReasoning(&params, ProviderControls{
			ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelMedium},
			ReasoningCapability: config.AIReasoningCapabilityForModel("google", model),
		}); err != nil {
			t.Fatal(err)
		}
		if payload := mustMarshalPayload(t, params); !strings.Contains(payload, `"reasoning_effort":"medium"`) {
			t.Fatalf("Gemini effort missing: %s", payload)
		}
	}
	wire, err := anthropicWireForTest(t, ModelGatewayRequest{Model: "claude-fable-5-2", Budgets: TurnBudgets{MaxOutputToken: 8192}, ProviderControls: ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelXHigh},
		ReasoningCapability: config.AIReasoningCapabilityForModel("anthropic", "claude-fable-5-2"),
	}})
	if err != nil {
		t.Fatal(err)
	}
	payload := mustMarshalPayload(t, wire)
	if !strings.Contains(payload, `"type":"adaptive"`) || !strings.Contains(payload, `"output_config":{"effort":"xhigh"}`) {
		t.Fatalf("Fable adaptive effort missing: %s", payload)
	}
}

func TestApplyResponsesReasoningRejectsOpenAIGPT54Minimal(t *testing.T) {
	t.Parallel()

	params := oresponses.ResponseNewParams{
		Model: oshared.ResponsesModel("gpt-5.4"),
		Input: oresponses.ResponseNewParamsInputUnion{
			OfString: openai.String("hello"),
		},
	}
	err := applyResponsesReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelMinimal},
		ReasoningCapability: config.AIReasoningCapabilityForModel("openai", "gpt-5.4"),
	})
	if err == nil {
		t.Fatalf("applyResponsesReasoning accepted minimal for GPT-5.4")
	}
}

func TestApplyResponsesReasoningQwenOffAndRejectsBudget(t *testing.T) {
	t.Parallel()

	params := oresponses.ResponseNewParams{
		Model: oshared.ResponsesModel("qwen3.6-plus"),
		Input: oresponses.ResponseNewParamsInputUnion{
			OfString: openai.String("hello"),
		},
	}
	err := applyResponsesReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelDefault, BudgetTokens: 4096},
		ReasoningCapability: config.AIReasoningCapabilityForModel("qwen", "qwen3.6-plus"),
	})
	if err == nil {
		t.Fatalf("applyResponsesReasoning accepted qwen budget on Responses route")
	}

	params = oresponses.ResponseNewParams{
		Model: oshared.ResponsesModel("qwen3.6-plus"),
		Input: oresponses.ResponseNewParamsInputUnion{
			OfString: openai.String("hello"),
		},
	}
	if err := applyResponsesReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelOff},
		ReasoningCapability: config.AIReasoningCapabilityForModel("qwen", "qwen3.6-plus"),
	}); err != nil {
		t.Fatalf("applyResponsesReasoning qwen off: %v", err)
	}
	payload := mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"reasoning":{"effort":"none"}`) {
		t.Fatalf("payload=%s, want qwen Responses reasoning none", payload)
	}
}

func TestApplyChatReasoningQwenBudgetAndOff(t *testing.T) {
	t.Parallel()

	capability := config.AIReasoningCapabilityForModel("qwen", "qwen3.6-plus")
	params := openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("qwen3.6-plus"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelDefault, BudgetTokens: 4096},
		ReasoningCapability: capability,
	}); err != nil {
		t.Fatalf("applyChatReasoning budget: %v", err)
	}
	payload := mustMarshalPayload(t, params)
	for _, want := range []string{`"enable_thinking":true`, `"thinking_budget":4096`} {
		if !strings.Contains(payload, want) {
			t.Fatalf("payload missing %s: %s", want, payload)
		}
	}

	params = openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("qwen3.6-plus"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelOff},
		ReasoningCapability: capability,
	}); err != nil {
		t.Fatalf("applyChatReasoning off: %v", err)
	}
	payload = mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"enable_thinking":false`) || strings.Contains(payload, `"thinking_budget"`) {
		t.Fatalf("payload=%s, want qwen off without thinking_budget", payload)
	}
}

func TestApplyChatReasoningRejectsQwenOffWithBudget(t *testing.T) {
	t.Parallel()

	params := openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("qwen3.6-plus"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelOff, BudgetTokens: 4096},
		ReasoningCapability: config.AIReasoningCapabilityForModel("qwen", "qwen3.6-plus"),
	})
	if err == nil {
		t.Fatalf("applyChatReasoning accepted qwen off+budget")
	}
}

func TestApplyChatReasoningRejectsUnsupportedGroqQwenMax(t *testing.T) {
	t.Parallel()

	capability := config.AIReasoningCapabilityForModel("groq", "qwen/qwen3.8-27b")
	params := openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("qwen/qwen3.8-27b"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelMax},
		ReasoningCapability: capability,
	})
	if err == nil {
		t.Fatalf("applyChatReasoning accepted max for Groq Qwen")
	}
}

func TestApplyChatReasoningGroqQwenDefaultAndOff(t *testing.T) {
	t.Parallel()

	capability := config.AIReasoningCapabilityForModel("groq", "qwen/qwen3.8-27b")
	params := openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("qwen/qwen3.8-27b"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelDefault},
		ReasoningCapability: capability,
	}); err != nil {
		t.Fatalf("applyChatReasoning default: %v", err)
	}
	payload := mustMarshalPayload(t, params)
	if strings.Contains(payload, `"reasoning_effort"`) {
		t.Fatalf("payload=%s, want Groq Qwen default to omit effort", payload)
	}

	params = openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("qwen/qwen3.8-27b"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelOff},
		ReasoningCapability: capability,
	}); err != nil {
		t.Fatalf("applyChatReasoning off: %v", err)
	}
	payload = mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"reasoning_effort":"none"`) {
		t.Fatalf("payload=%s, want Groq Qwen none effort", payload)
	}
}

func TestApplyChatReasoningXAIOffAndHigh(t *testing.T) {
	t.Parallel()

	capability := config.AIReasoningCapabilityForModel("xai", "grok-4.3")
	params := openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("grok-4.3"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelOff},
		ReasoningCapability: capability,
	}); err != nil {
		t.Fatalf("applyChatReasoning off: %v", err)
	}
	payload := mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"reasoning_effort":"none"`) {
		t.Fatalf("payload=%s, want xAI none effort", payload)
	}

	params = openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("grok-4.3"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelHigh},
		ReasoningCapability: capability,
	}); err != nil {
		t.Fatalf("applyChatReasoning high: %v", err)
	}
	payload = mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"reasoning_effort":"high"`) {
		t.Fatalf("payload=%s, want xAI high effort", payload)
	}
}

func TestApplyChatReasoningGeminiBudget(t *testing.T) {
	t.Parallel()

	params := openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("gemini-2.5-flash-lite"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelDefault, BudgetTokens: 1024},
		ReasoningCapability: config.AIReasoningCapabilityForModel("google", "gemini-2.5-flash-lite"),
	}); err != nil {
		t.Fatalf("applyChatReasoning: %v", err)
	}
	payload := mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"thinking_budget":1024`) {
		t.Fatalf("payload=%s, want Gemini thinking budget", payload)
	}
}

func TestApplyChatReasoningGeminiOffUsesBudgetZero(t *testing.T) {
	t.Parallel()

	params := openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("gemini-2.5-flash-lite"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelOff},
		ReasoningCapability: config.AIReasoningCapabilityForModel("google", "gemini-2.5-flash-lite"),
	}); err != nil {
		t.Fatalf("applyChatReasoning: %v", err)
	}
	payload := mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"thinking_budget":0`) {
		t.Fatalf("payload=%s, want Gemini thinking_budget=0", payload)
	}
	if strings.Contains(payload, `"reasoning_effort":"none"`) {
		t.Fatalf("payload=%s, want no reasoning_effort fallback", payload)
	}
}

func TestApplyChatReasoningGLM52Effort(t *testing.T) {
	t.Parallel()

	params := openai.ChatCompletionNewParams{
		Model:    oshared.ChatModel("glm-5.2"),
		Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")},
	}
	if err := applyChatReasoning(&params, ProviderControls{
		ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelMax},
		ReasoningCapability: config.AIReasoningCapabilityForModel("chatglm", "glm-5.2"),
	}); err != nil {
		t.Fatalf("applyChatReasoning: %v", err)
	}
	payload := mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"reasoning_effort":"max"`) {
		t.Fatalf("payload=%s, want GLM 5.2 max effort", payload)
	}
}

func TestApplyAnthropicReasoningSonnetBudgetAndEffort(t *testing.T) {
	wire, err := anthropicWireForTest(t, ModelGatewayRequest{Model: "claude-sonnet-4-6", Budgets: TurnBudgets{MaxOutputToken: 2048}, ProviderControls: ProviderControls{ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelMedium, BudgetTokens: 1024}, ReasoningCapability: config.AIReasoningCapabilityForModel("anthropic", "claude-sonnet-4-6")}})
	if err != nil {
		t.Fatal(err)
	}
	payload := mustMarshalPayload(t, wire)
	for _, want := range []string{`"budget_tokens":1024`, `"type":"enabled"`, `"output_config":{"effort":"medium"}`} {
		if !strings.Contains(payload, want) {
			t.Fatalf("missing %s: %s", want, payload)
		}
	}
}
func TestApplyAnthropicManualThinkingBudgetDoesNotSendToggleAsEffort(t *testing.T) {
	capability := config.AIReasoningCapability{Kind: "budget", WireShape: "anthropic_thinking_budget_tokens", BudgetShape: "anthropic_thinking_budget_tokens", SupportedLevels: []string{"on"}, DisableSupported: true, MinBudgetTokens: 1024}
	wire, err := anthropicWireForTest(t, ModelGatewayRequest{Budgets: TurnBudgets{MaxOutputToken: 4096}, ProviderControls: ProviderControls{ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelOn, BudgetTokens: 1024}, ReasoningCapability: capability}})
	if err != nil {
		t.Fatal(err)
	}
	payload := mustMarshalPayload(t, wire)
	if !strings.Contains(payload, `"budget_tokens":1024`) || strings.Contains(payload, `"effort":"on"`) {
		t.Fatalf("payload=%s", payload)
	}
}
func TestApplyAnthropicReasoningRejectsOpusBudget(t *testing.T) {
	_, err := anthropicWireForTest(t, ModelGatewayRequest{Model: "claude-opus-4-7", Budgets: TurnBudgets{MaxOutputToken: 8192}, ProviderControls: ProviderControls{ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelHigh, BudgetTokens: 4096}, ReasoningCapability: config.AIReasoningCapabilityForModel("anthropic", "claude-opus-4-7")}})
	if err == nil {
		t.Fatal("accepted unsupported manual budget")
	}
}

func mustMarshalPayload(t *testing.T, value any) string {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	return string(raw)
}

func TestQwenNewEffortUsesOneReasoningControl(t *testing.T) {
	params := openai.ChatCompletionNewParams{Model: "qwen3.8-flash", Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")}}
	controls := ProviderControls{ReasoningCapability: config.AIReasoningCapabilityForModel("qwen", "qwen3.8-flash"), ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelXHigh}}
	if err := applyChatReasoning(&params, controls); err != nil {
		t.Fatal(err)
	}
	payload := mustMarshalPayload(t, params)
	if !strings.Contains(payload, `"reasoning_effort":"xhigh"`) || strings.Contains(payload, `"thinking_budget"`) {
		t.Fatalf("wrong Qwen effort: %s", payload)
	}
	controls.ReasoningSelection.BudgetTokens = 8192
	if err := applyChatReasoning(&params, controls); err == nil {
		t.Fatal("accepted mutually exclusive effort and budget")
	}
}

func TestApplyResponsesReasoningQwenExplicitOnAndEffort(t *testing.T) {
	for _, tc := range []struct {
		model    string
		level    config.AIReasoningLevel
		expected string
	}{
		{"qwen3.6-plus", config.AIReasoningLevelOn, `"enable_thinking":true`},
		{"qwen3.8-flash", config.AIReasoningLevelXHigh, `"reasoning":{"effort":"xhigh"}`},
	} {
		t.Run(tc.model, func(t *testing.T) {
			var params oresponses.ResponseNewParams
			if err := applyResponsesReasoning(&params, ProviderControls{
				ReasoningCapability: config.AIReasoningCapabilityForModel("qwen", tc.model),
				ReasoningSelection:  config.AIReasoningSelection{Level: tc.level},
			}); err != nil {
				t.Fatal(err)
			}
			payload := mustMarshalPayload(t, params)
			if !strings.Contains(payload, tc.expected) {
				t.Fatalf("payload=%s, want %s", payload, tc.expected)
			}
		})
	}
}

func TestApplyChatReasoningExplicitOnForBooleanProviders(t *testing.T) {
	for _, tc := range []struct{ provider, model, expected string }{
		{"qwen", "qwen3.6-plus", `"enable_thinking":true`},
		{"moonshot", "kimi-k2.6", `"thinking":{"type":"enabled"}`},
		{"chatglm", "glm-5.1", `"thinking":{"type":"enabled"}`},
	} {
		t.Run(tc.provider, func(t *testing.T) {
			var params openai.ChatCompletionNewParams
			if err := applyChatReasoning(&params, ProviderControls{
				ReasoningCapability: config.AIReasoningCapabilityForModel(tc.provider, tc.model),
				ReasoningSelection:  config.AIReasoningSelection{Level: config.AIReasoningLevelOn},
			}); err != nil {
				t.Fatal(err)
			}
			payload := mustMarshalPayload(t, params)
			if !strings.Contains(payload, tc.expected) {
				t.Fatalf("payload=%s, want %s", payload, tc.expected)
			}
		})
	}
}

func TestGatewayDeclaredUltraEffortReachesBothWireProtocols(t *testing.T) {
	for _, shape := range []string{"openai_responses_reasoning_effort", "openai_chat_reasoning_effort"} {
		t.Run(shape, func(t *testing.T) {
			cap := config.AIReasoningCapability{Kind: "effort", WireShape: shape, SupportedLevels: []string{"low", "ultra"}, SourceURLs: []string{"https://example.test/v1/models"}, SourceCheckedAt: "2026-11-04", Fixture: "openai_models"}
			controls := ProviderControls{ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelUltra}, ReasoningCapability: cap}
			var payload string
			if shape == "openai_responses_reasoning_effort" {
				params := oresponses.ResponseNewParams{Model: "auto/agent", Input: oresponses.ResponseNewParamsInputUnion{OfString: openai.String("hello")}}
				if err := applyResponsesReasoning(&params, controls); err != nil {
					t.Fatal(err)
				}
				payload = mustMarshalPayload(t, params)
				if !strings.Contains(payload, `"reasoning":{"effort":"ultra"}`) {
					t.Fatal(payload)
				}
			} else {
				params := openai.ChatCompletionNewParams{Model: "auto/agent", Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("hello")}}
				if err := applyChatReasoning(&params, controls); err != nil {
					t.Fatal(err)
				}
				payload = mustMarshalPayload(t, params)
				if !strings.Contains(payload, `"reasoning_effort":"ultra"`) {
					t.Fatal(payload)
				}
			}
			cap.SupportedLevels = []string{"low"}
			if err := config.ValidateAIReasoningSelection(cap, controls.ReasoningSelection); err == nil {
				t.Fatal("unadvertised ultra accepted")
			}
		})
	}
}
