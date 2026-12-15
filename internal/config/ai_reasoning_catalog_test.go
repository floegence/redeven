package config

import (
	"testing"
	"time"
)

func TestAIReasoningCatalogRowsHaveProvenance(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name         string
		providerType string
		modelName    string
		wantWire     string
		wantLevels   []string
		wantDisable  bool
	}{
		{name: "openai_gpt_55", providerType: "openai", modelName: "gpt-5.5", wantWire: "openai_responses_reasoning_effort", wantLevels: []string{"off", "low", "medium", "high", "xhigh"}, wantDisable: true},
		{name: "openai_gpt_54", providerType: "openai", modelName: "gpt-5.4", wantWire: "openai_responses_reasoning_effort", wantLevels: []string{"off", "low", "medium", "high", "xhigh"}, wantDisable: true},
		{name: "openai_gpt_52", providerType: "openai", modelName: "gpt-5.2", wantWire: "openai_responses_reasoning_effort", wantLevels: []string{"off", "low", "medium", "high", "xhigh"}, wantDisable: true},
		{name: "openai_gpt_52_pro", providerType: "openai", modelName: "gpt-5.2-pro", wantWire: "openai_responses_reasoning_effort", wantLevels: []string{"medium", "high", "xhigh"}},
		{name: "openai_astra_63", providerType: "openai", modelName: "gpt-6.3-astra", wantWire: "openai_responses_reasoning_effort", wantLevels: []string{"low", "medium", "high", "xhigh", "max"}},
		{name: "openai_astra_62", providerType: "openai", modelName: "gpt-6.2-astra", wantWire: "openai_responses_reasoning_effort", wantLevels: []string{"low", "medium", "high", "xhigh", "max"}},
		{name: "openai_sol_62", providerType: "openai", modelName: "gpt-6.2-sol", wantWire: "openai_responses_reasoning_effort", wantLevels: []string{"low", "medium", "high", "xhigh", "max"}},
		{name: "gemini_neon", providerType: "google", modelName: "gemini-4-neon", wantWire: "google_interactions_thinking_level", wantLevels: []string{"low", "medium", "high", "xhigh"}},
		{name: "gemini_hydrogen", providerType: "google", modelName: "gemini-4-hydrogen", wantWire: "google_interactions_thinking_level", wantLevels: []string{"low", "medium", "high", "xhigh"}},
		{name: "anthropic", providerType: "anthropic", modelName: "claude-opus-4-7", wantWire: "anthropic_output_config_effort", wantLevels: []string{"low", "medium", "high", "xhigh", "max"}, wantDisable: true},
		{name: "anthropic_sonnet", providerType: "anthropic", modelName: "claude-sonnet-4-6", wantWire: "anthropic_output_config_effort", wantLevels: []string{"low", "medium", "high", "max"}, wantDisable: true},
		{name: "gemini3", providerType: "google", modelName: "gemini-3.8-flash", wantWire: "google_interactions_thinking_level", wantLevels: []string{"low", "medium", "high"}},
		{name: "kimi_effort", providerType: "moonshot", modelName: "kimi-k3.1-pro", wantWire: "kimi_reasoning_effort", wantLevels: []string{"low", "high", "max"}},
		{name: "glm_effort", providerType: "chatglm", modelName: "glm-5.2", wantWire: "glm_reasoning_effort", wantLevels: []string{"high", "max"}, wantDisable: true},
		{name: "openai_terra", providerType: "openai", modelName: "gpt-6.1-terra", wantWire: "openai_responses_reasoning_effort", wantLevels: []string{"off", "low", "medium", "high", "xhigh", "max"}, wantDisable: true},
		{name: "fable_52", providerType: "anthropic", modelName: "claude-fable-5-2", wantWire: "anthropic_output_config_effort", wantLevels: []string{"low", "medium", "high", "xhigh", "max"}},
		{name: "glm_54", providerType: "chatglm", modelName: "glm-5.4", wantWire: "glm_reasoning_effort", wantLevels: []string{"low", "high", "max"}},
		{name: "qwen4", providerType: "qwen", modelName: "qwen4-max", wantWire: "qwen_reasoning_effort", wantLevels: []string{"off", "low", "high", "xhigh"}, wantDisable: true},
		{name: "deepseek_flash", providerType: "deepseek", modelName: "deepseek-flash", wantWire: "deepseek_responses_reasoning_effort", wantLevels: []string{"low", "high", "max"}, wantDisable: true},
		{name: "gemini_carbon", providerType: "google", modelName: "gemini-4-carbon", wantWire: "google_interactions_thinking_level", wantLevels: []string{"low", "medium", "high"}},
		{name: "deepseek", providerType: "deepseek", modelName: "deepseek-v4-pro", wantWire: "deepseek_responses_reasoning_effort", wantLevels: []string{"low", "high", "max"}, wantDisable: true},
		{name: "qwen", providerType: "qwen", modelName: "qwen3.6-plus", wantWire: "qwen_enable_thinking", wantLevels: []string{"on"}, wantDisable: true},
		{name: "xai", providerType: "xai", modelName: "grok-4.3", wantWire: "openai_chat_reasoning_effort", wantLevels: []string{"off", "low", "medium", "high"}, wantDisable: true},
		{name: "groq_qwen", providerType: "groq", modelName: "qwen/qwen3.8-27b", wantWire: "openai_chat_reasoning_effort", wantLevels: []string{"off", "low", "medium", "high"}, wantDisable: true},
		{name: "groq_gpt_oss", providerType: "groq", modelName: "openai/gpt-oss-120b", wantWire: "openai_chat_reasoning_effort", wantLevels: []string{"low", "medium", "high"}},
	}
	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			capability := AIReasoningCapabilityForModel(tc.providerType, tc.modelName)
			if capability.IsZero() {
				t.Fatalf("capability is zero")
			}
			if err := capability.Validate(); err != nil {
				t.Fatalf("Validate: %v", err)
			}
			if capability.WireShape != tc.wantWire {
				t.Fatalf("wire_shape=%q, want %q", capability.WireShape, tc.wantWire)
			}
			if capability.DisableSupported != tc.wantDisable {
				t.Fatalf("disable_supported=%v, want %v", capability.DisableSupported, tc.wantDisable)
			}
			if got := capability.SupportedLevels; !sameStringSlice(got, tc.wantLevels) {
				t.Fatalf("supported_levels=%v, want %v", got, tc.wantLevels)
			}
			if _, err := time.Parse("2006-01-02", capability.SourceCheckedAt); err != nil || len(capability.SourceURLs) == 0 || capability.Fixture == "" {
				t.Fatalf("missing provenance: %+v", capability)
			}
		})
	}
}

func TestAIReasoningCatalogDoesNotGuessDynamicCompatibleModels(t *testing.T) {
	t.Parallel()

	for _, modelName := range []string{
		"openrouter/openai/gpt-oss-120b",
		"groq/qwen-qwq-32b",
		"ollama/deepseek-r1",
		"custom-gpt-oss",
		"gpt-5.2-future",
		"claude-future-4-8",
	} {
		if capability := AIReasoningCapabilityForModel("openai_compatible", modelName); !capability.IsZero() {
			t.Fatalf("%s capability=%+v, want zero without explicit provider metadata", modelName, capability)
		}
	}
}

func TestValidateAIReasoningSelectionRejectsOpenAIGPT52ProUnsupportedValues(t *testing.T) {
	t.Parallel()

	capability := AIReasoningCapabilityForModel("openai", "gpt-5.2-pro")
	for _, selection := range []AIReasoningSelection{
		{Level: AIReasoningLevelOff},
		{Level: AIReasoningLevelLow},
	} {
		if err := ValidateAIReasoningSelection(capability, selection); err == nil {
			t.Fatalf("%+v accepted for GPT-5.2 Pro, want unsupported level error", selection)
		}
	}
}

func TestAIReasoningCatalogDoesNotGuessProviderFamilies(t *testing.T) {
	t.Parallel()

	tests := []struct {
		providerType string
		modelName    string
	}{
		{providerType: "openai", modelName: "gpt-5.4-fictional"},
		{providerType: "openai", modelName: "gpt-5.2-future"},
		{providerType: "anthropic", modelName: "claude-haiku-fictional"},
		{providerType: "anthropic", modelName: "claude-future-4-8"},
		{providerType: "groq", modelName: "qwen-qwq-32b"},
		{providerType: "groq", modelName: "custom-gpt-oss"},
		{providerType: "xai", modelName: "grok-4.3-mini"},
	}
	for _, tc := range tests {
		tc := tc
		t.Run(tc.providerType+"/"+tc.modelName, func(t *testing.T) {
			t.Parallel()
			if capability := AIReasoningCapabilityForModel(tc.providerType, tc.modelName); !capability.IsZero() {
				t.Fatalf("capability=%+v, want zero for unlisted model", capability)
			}
		})
	}
}

func TestValidateAIReasoningSelectionRejectsUnsupportedLevel(t *testing.T) {
	t.Parallel()

	capability := AIReasoningCapabilityForModel("deepseek", "deepseek-v4-pro")
	if err := ValidateAIReasoningSelection(capability, AIReasoningSelection{Level: AIReasoningLevelMedium}); err == nil {
		t.Fatalf("medium accepted for DeepSeek V4, want unsupported level error")
	}
}

func TestValidateAIReasoningSelectionRejectsLegacyNoneLevel(t *testing.T) {
	t.Parallel()

	capability := AIReasoningCapabilityForModel("openai", "gpt-5.5")
	if err := ValidateAIReasoningSelection(capability, AIReasoningSelection{Level: AIReasoningLevel("none")}); err == nil {
		t.Fatalf("none accepted as product reasoning level, want explicit off instead")
	}
}

func TestValidateAIReasoningSelectionRejectsOffWithBudget(t *testing.T) {
	t.Parallel()

	capability := AIReasoningCapabilityForModel("qwen", "qwen3.6-plus")
	if err := ValidateAIReasoningSelection(capability, AIReasoningSelection{Level: AIReasoningLevelOff, BudgetTokens: 4096}); err == nil {
		t.Fatalf("off+budget accepted for Qwen, want invalid selection")
	}
}

func TestValidateAIReasoningSelectionRejectsAnthropicOpusBudget(t *testing.T) {
	t.Parallel()

	capability := AIReasoningCapabilityForModel("anthropic", "claude-opus-4-7")
	if err := ValidateAIReasoningSelection(capability, AIReasoningSelection{Level: AIReasoningLevelHigh, BudgetTokens: 4096}); err == nil {
		t.Fatalf("budget accepted for Claude Opus 4.7, want invalid selection")
	}
}

func TestValidateAIReasoningSelectionAcceptsAnthropicSonnetBudget(t *testing.T) {
	t.Parallel()

	capability := AIReasoningCapabilityForModel("anthropic", "claude-sonnet-4-6")
	if capability.BudgetShape != "anthropic_thinking_budget_tokens" || capability.MinBudgetTokens != 1024 {
		t.Fatalf("capability budget shape=%q min=%d, want Anthropic manual budget support", capability.BudgetShape, capability.MinBudgetTokens)
	}
	if err := ValidateAIReasoningSelection(capability, AIReasoningSelection{Level: AIReasoningLevelHigh, BudgetTokens: 4096}); err != nil {
		t.Fatalf("budget rejected for Claude Sonnet 4.6: %v", err)
	}
}

func sameStringSlice(left []string, right []string) bool {
	if len(left) != len(right) {
		return false
	}
	for i := range left {
		if left[i] != right[i] {
			return false
		}
	}
	return true
}

func TestCanonicalAIReasoningSelectionOmitsDefaultOnlyWithoutReasoningControls(t *testing.T) {
	t.Parallel()

	selection, err := CanonicalAIReasoningSelection(AIReasoningCapability{}, AIReasoningSelection{Level: " Default "})
	if err != nil || !selection.IsZero() {
		t.Fatalf("Default without controls=%+v err=%v, want omitted", selection, err)
	}
	for _, rejected := range []AIReasoningSelection{
		{Level: AIReasoningLevelDefault, BudgetTokens: 4096},
		{Level: AIReasoningLevelOff},
		{Level: AIReasoningLevelHigh},
	} {
		if _, err := CanonicalAIReasoningSelection(AIReasoningCapability{}, rejected); err == nil {
			t.Fatalf("%+v accepted without reasoning controls", rejected)
		}
	}
	capability := AIReasoningCapabilityForModel("openai", "gpt-5.5")
	selection, err = CanonicalAIReasoningSelection(capability, AIReasoningSelection{Level: AIReasoningLevelDefault})
	if err != nil || selection != (AIReasoningSelection{Level: AIReasoningLevelDefault}) {
		t.Fatalf("Default with controls=%+v err=%v, want explicit Default", selection, err)
	}
}
