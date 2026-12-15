package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestModelSelectionUsesCatalogWithoutPersistingExpansion(t *testing.T) {
	p := AIProvider{ID: "brand", Type: "openai", ModelSelection: &AIModelSelection{SelectedModels: []string{"gpt-6-astra"}}}
	if len(p.EffectiveModels()) != 1 {
		t.Fatal("only selected models should be enabled")
	}
	old := modelCatalog["openai"]
	defer func() { modelCatalog["openai"] = old }()
	modelCatalog["openai"] = append(append([]AIProviderModel{}, old...), AIProviderModel{ModelName: "future-agent", ContextWindow: 128000})
	cfg := &AIConfig{Providers: []AIProvider{p}, CurrentModelID: "brand/gpt-6-astra"}
	if cfg.IsAllowedModelID("brand/future-agent") || cfg.IsAllowedModelID("brand/gpt-5.5") {
		t.Fatal("catalog updates must preserve selections without enabling additions")
	}
	if len(p.Models) != 0 {
		t.Fatal("resolution mutated persistent models")
	}
}

func TestModelSelectionMigrationPreservesUserIntentAndRestarts(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	old := cloneAIModels(legacyModelCatalog["openai"][:1])
	old[0].ContextWindow = 800000
	custom := AIProviderModel{ModelName: "my-model", ContextWindow: 64000}
	cfg := &Config{AI: &AIConfig{CurrentModelID: "brand/gpt-5.5", Providers: []AIProvider{{ID: "brand", Type: "openai", Models: append(old, custom)}}}}
	if err := Save(path, cfg); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(path)
	readonly, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if readonly.AI.Providers[0].ModelSelection != nil {
		t.Fatal("read-only load migrated")
	}
	next, err := LoadForStartup(path)
	if err != nil {
		t.Fatal(err)
	}
	if next.AI.CurrentModelID != cfg.AI.CurrentModelID {
		t.Fatal("migration changed current model")
	}
	p := next.AI.Providers[0]
	if len(p.Models) != 0 || len(p.ModelSelection.CustomModels) != 1 || len(p.ModelSelection.ModelOverrides) != 1 {
		t.Fatalf("preferences = %+v", p)
	}
	_, m, ok := next.AI.ProviderModelByID("brand/gpt-5.5")
	if !ok || m.ContextWindow != 800000 {
		t.Fatal("custom context override lost")
	}
	current, _ := AIModelCatalogEntry("openai", "gpt-5.5")
	if m.ReasoningCapability.SourceCheckedAt != current.ReasoningCapability.SourceCheckedAt {
		t.Fatal("old preset reasoning remained pinned")
	}
	if next.AI.IsAllowedModelID("brand/gpt-6-astra") || !next.AI.IsAllowedModelID("brand/my-model") {
		t.Fatal("migration must retain the explicit selection without enabling additions")
	}
	after, _ := os.ReadFile(path)
	if bytes.Equal(before, after) {
		t.Fatal("migration was not persisted")
	}
	if _, err = LoadForStartup(path); err != nil {
		t.Fatal(err)
	}
	again, _ := os.ReadFile(path)
	if !bytes.Equal(after, again) {
		t.Fatal("restart rewrote current configuration")
	}
}

func TestModelSelectionMigrationWriteFailureRetainsOriginal(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	cfg := &Config{AI: &AIConfig{CurrentModelID: "brand/gpt-5.5", Providers: []AIProvider{{ID: "brand", Type: "openai", Models: cloneAIModels(legacyModelCatalog["openai"][:1])}}}}
	if err := Save(path, cfg); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(path)
	persistence := defaultConfigPersistence()
	persistence.writeConfig = func(string, *Config) error { return errors.New("write denied") }
	if next, err := loadConfigForStartup(path, persistence); err == nil || next != nil {
		t.Fatal("failed migration published a config")
	}
	after, _ := os.ReadFile(path)
	if !bytes.Equal(before, after) {
		t.Fatal("failed write modified original")
	}
}

func TestRetiredCurrentModelIsPreservedButUnavailable(t *testing.T) {
	old := AIProviderModel{ModelName: "gpt-5.2-mini", ContextWindow: 123456}
	cfg := &AIConfig{CurrentModelID: "brand/gpt-5.2-mini", Providers: []AIProvider{{ID: "brand", Type: "openai", Models: []AIProviderModel{old}}}}
	if !migrateAIModelSelection(cfg) {
		t.Fatal("not migrated")
	}
	if err := cfg.Validate(); err != nil {
		t.Fatal(err)
	}
	if cfg.CurrentModelID != "brand/gpt-5.2-mini" || cfg.IsAllowedModelID(cfg.CurrentModelID) {
		t.Fatal("retired model was substituted or re-enabled")
	}
	if got := cfg.Providers[0].ModelSelection.ModelOverrides[0]; got.ContextWindow != 123456 {
		t.Fatal("retired model override lost")
	}
}

func TestRetiredPresetReasoningSurvivesStartup(t *testing.T) {
	for _, tc := range []struct {
		name, provider, model, wire string
		level                       AIReasoningLevel
		custom, invalid             bool
	}{
		{"valid effort", "google", "gemini-4-argon", "", AIReasoningLevelMedium, false, false},
		{"saved toggle", "moonshot", "kimi-k2.6", "", AIReasoningLevelOn, false, false},
		{"unsupported effort", "google", "gemini-4-argon", "", AIReasoningLevelMax, false, true},
		{"another wire ID", "google", "gemini-4-argon", "other", AIReasoningLevelMedium, false, true},
		{"custom model", "google", "gemini-4-argon", "", AIReasoningLevelMedium, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "config.json")
			model := AIProviderModel{ModelName: tc.model, WireModelName: tc.wire, DefaultReasoningSelection: AIReasoningSelection{Level: tc.level}}
			selection := &AIModelSelection{SelectedModels: []string{tc.model}}
			if tc.custom {
				model.ContextWindow = 64000
				selection.CustomModels = []AIProviderModel{model}
			} else {
				selection.ModelOverrides = []AIProviderModel{model}
			}
			cfg := &Config{AI: &AIConfig{CurrentModelID: "brand/" + tc.model, Providers: []AIProvider{{ID: "brand", Type: tc.provider, BaseURL: "https://example.test/v1", ModelSelection: selection}}}}
			raw, err := json.Marshal(cfg)
			if err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, raw, 0600); err != nil {
				t.Fatal(err)
			}
			next, err := LoadForStartup(path)
			if tc.invalid {
				if err == nil {
					t.Fatal("accepted an effort without a matching capability")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			saved := next.AI.Providers[0].ModelSelection.ModelOverrides[0]
			if next.AI.CurrentModelID != cfg.AI.CurrentModelID || next.AI.IsAllowedModelID(cfg.AI.CurrentModelID) || saved.DefaultReasoningSelection.Level != tc.level || !saved.ReasoningCapability.IsZero() {
				t.Fatalf("lost inactive model preferences: %+v", next.AI)
			}
		})
	}
}

func TestRetiredPresetsRemainReadableAcrossStartup(t *testing.T) {
	for _, tc := range []struct{ provider, model string }{
		{"qwen", "qwen3.5-plus"},
		{"qwen", "qwen-flash"},
		{"anthropic", "claude-opus-4-5"},
		{"moonshot", "kimi-k2.6"},
		{"moonshot", "kimi-k2.7-code"},
		{"google", "gemini-4-argon"},
		{"groq", "qwen%2Fqwen3.6-27b"},
		{"qwen", "qwen3.6-max-preview"},
		{"qwen", "qwen3-coder-plus"},
		{"anthropic", "claude-sonnet-4-5"},
		{"openai", "gpt-5.3-codex"},
		{"google", "gemini-3.7-flash"},
	} {
		t.Run(tc.provider+"/"+tc.model, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "config.json")
			old := &Config{AI: &AIConfig{CurrentModelID: "brand/" + tc.model, Providers: []AIProvider{{
				ID: "brand", Type: tc.provider, BaseURL: "https://example.test/v1",
				Models: []AIProviderModel{{ModelName: tc.model, ContextWindow: 87654, MaxOutputTokens: 16000}},
			}}}}
			raw, err := json.Marshal(old)
			if err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, raw, 0600); err != nil {
				t.Fatal(err)
			}
			next, err := LoadForStartup(path)
			if err != nil {
				t.Fatal(err)
			}
			if next.AI.CurrentModelID != old.AI.CurrentModelID || next.AI.IsAllowedModelID(next.AI.CurrentModelID) {
				t.Fatalf("retired selection was substituted or enabled: %+v", next.AI)
			}
			selection := next.AI.Providers[0].ModelSelection
			if selection == nil || len(selection.CustomModels) != 0 || len(selection.ModelOverrides) != 1 || selection.ModelOverrides[0].ContextWindow != 87654 || selection.ModelOverrides[0].MaxOutputTokens != 16000 {
				t.Fatalf("retired preset lost user overrides or became a custom model: %+v", selection)
			}
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := LoadForStartup(path); err != nil {
				t.Fatal(err)
			}
			after, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(before, after) {
				t.Fatal("restart rewrote migrated preferences")
			}
		})
	}
}

func TestCatalogAdditionPreservesMatchingCustomModel(t *testing.T) {
	entry := AIProviderCatalog("deepseek")[0]
	custom := entry
	custom.ContextWindow = 87654
	custom.MaxOutputTokens = 16000
	p := AIProvider{ID: "brand", Type: "deepseek", BaseURL: "https://api.deepseek.com", ModelSelection: &AIModelSelection{CustomModels: []AIProviderModel{custom}}}
	cfg := &AIConfig{CurrentModelID: "brand/" + entry.ModelName, Providers: []AIProvider{p}}
	if err := cfg.Validate(); err != nil {
		t.Fatal(err)
	}
	found := 0
	for _, m := range p.EffectiveModels() {
		if m.ModelName == entry.ModelName {
			found++
			if m.ContextWindow != custom.ContextWindow {
				t.Fatal("catalog replaced custom parameters")
			}
		}
	}
	if found != 1 {
		t.Fatalf("model duplicated: %d", found)
	}
}

func TestModelMigrationPreservesSmallerContextWithInheritedOutputLimit(t *testing.T) {
	cfg := &AIConfig{CurrentModelID: "brand/gpt-5.5", Providers: []AIProvider{{ID: "brand", Type: "openai", Models: []AIProviderModel{{ModelName: "gpt-5.5", ContextWindow: 32000}}}}}
	if err := cfg.Validate(); err != nil {
		t.Fatal(err)
	}
	if !migrateAIModelSelection(cfg) {
		t.Fatal("not migrated")
	}
	if err := cfg.Validate(); err != nil {
		t.Fatal(err)
	}
	_, model, ok := cfg.ProviderModelByID(cfg.CurrentModelID)
	if !ok || model.ContextWindow != 32000 || model.MaxOutputTokens > model.ContextWindow {
		t.Fatalf("context override lost: %+v", model)
	}
}

func TestChatGPTModelOverridesRemainBoundToReviewedAccountInventory(t *testing.T) {
	first, _ := AIModelCatalogEntry("openai", "gpt-6.1-sol")
	second, _ := AIModelCatalogEntry("openai", "gpt-5.4-mini")
	for _, wire := range []string{"unavailable", second.ModelName} {
		t.Run(wire, func(t *testing.T) {
			selection := &AIModelSelection{SelectedModels: []string{first.ModelName}, ModelOverrides: []AIProviderModel{{ModelName: first.ModelName, WireModelName: wire, MaxOutputTokens: 1234}}}
			p := AIProvider{Type: "openai", AuthMethod: AIAuthChatGPT, AccountID: "account", ModelSelection: selection}.WithDiscoveredModels([]AIProviderModel{first, second})
			models := p.EffectiveModels()
			if wire == "unavailable" {
				if len(models) != 0 {
					t.Fatalf("wire override bypassed account inventory: %+v", models)
				}
			} else if len(models) != 1 || models[0].ModelName != first.ModelName || models[0].EffectiveWireModelName() != second.ModelName || models[0].ContextWindow != second.ContextWindow || !sameStringSlice(models[0].ReasoningCapability.SupportedLevels, second.ReasoningCapability.SupportedLevels) || len(models[0].InputModalities) != len(second.InputModalities) || models[0].MaxOutputTokens != 1234 {
				t.Fatalf("override lost identity, target capabilities, or user parameters: %+v", models)
			}
			if selection.SelectedModels[0] != first.ModelName || selection.ModelOverrides[0].WireModelName != wire {
				t.Fatal("inventory resolution mutated saved preferences")
			}
		})
	}
}
