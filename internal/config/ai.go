package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
)

// AIConfig configures the optional Flower (AI assistant) feature (model gateway).
//
// Notes:
//   - Secrets (api keys) must never be stored in this config. Keys are managed via a separate local secrets file.
//   - Field names are snake_case to match the rest of the runtime config surface.
type AIConfig struct {
	// An explicit false disables new side forks. Existing side conversations remain accessible.
	SideThreadCreationEnabled *bool             `json:"side_thread_creation_enabled,omitempty"`
	ModelSources              string            `json:"model_sources,omitempty"`
	PreviousModels            *AIModelProfile   `json:"previous_models,omitempty"`
	RetiredModelBindings      map[string]string `json:"retired_model_bindings,omitempty"`
	// Providers is the provider registry available to the runtime and UI.
	//
	// Notes:
	// - Providers own their allowed model list (provider + model are always configured together).
	Providers []AIProvider `json:"providers,omitempty"`

	// CurrentModelID points to the model used by default for new chats.
	//
	// Format: <provider_id>/<model_name>
	CurrentModelID string `json:"current_model_id,omitempty"`

	// AutoUpdateModelCatalog controls whether the runtime periodically contacts
	// configured providers to refresh their model inventories. It is disabled
	// by default; an explicit true value is required before any background
	// provider catalog requests are made.
	AutoUpdateModelCatalog *bool `json:"auto_update_model_catalog,omitempty"`

	// PermissionType controls the Flower tool surface and approval behavior.
	//
	// Supported values:
	// - "readonly": safe readonly tools only
	// - "workspace": fixed, user-configured sandbox
	// - "auto_approval": sandbox with reviewed, single-use exceptions
	// - "approval_required": standard tools with shell/mutation approval
	// - "full_access": standard tools without per-tool approval
	PermissionType string `json:"permission_type,omitempty"`

	// ComputerUseEnabled controls whether Flower exposes typed browser and
	// desktop interaction tools. Omitted legacy configurations default to true.
	ComputerUseEnabled *bool `json:"computer_use_enabled,omitempty"`

	// ToolRecoveryEnabled controls runtime-level recovery orchestration.
	//
	// When enabled, the Go runtime can continue attempts after recoverable tool failures
	// instead of ending the turn immediately.
	ToolRecoveryEnabled *bool `json:"tool_recovery_enabled,omitempty"`

	// ToolRecoveryAllowPathRewrite controls deterministic path normalization/rewrite strategies.
	ToolRecoveryAllowPathRewrite *bool `json:"tool_recovery_allow_path_rewrite,omitempty"`

	// ToolRecoveryAllowProbeTools is reserved for strategy diversification retries in runtime recovery.
	ToolRecoveryAllowProbeTools *bool `json:"tool_recovery_allow_probe_tools,omitempty"`

	// ToolRecoveryFailOnRepeatedSignature controls fail-fast behavior when the same failure signature
	// repeats across recovery attempts.
	ToolRecoveryFailOnRepeatedSignature *bool `json:"tool_recovery_fail_on_repeated_signature,omitempty"`
}

// IsSideThreadCreationEnabled resolves the creation rollout for this Runtime.
func (c *AIConfig) IsSideThreadCreationEnabled() bool {
	if c == nil {
		return false
	}
	if c.SideThreadCreationEnabled != nil {
		return *c.SideThreadCreationEnabled
	}
	return strings.TrimSpace(os.Getenv("REDEVEN_DESKTOP_DEV_INSTANCE_ID")) != ""
}

// IsAutoUpdateModelCatalogEnabled reports whether background provider catalog
// refreshes were explicitly enabled by the user.
func (c *AIConfig) IsAutoUpdateModelCatalogEnabled() bool {
	return c != nil && c.AutoUpdateModelCatalog != nil && *c.AutoUpdateModelCatalog
}

// IsComputerUseEnabled preserves the enabled-by-default behavior for existing
// configuration files while allowing the Flower settings switch to disable the
// interaction tool surface explicitly.
func (c *AIConfig) IsComputerUseEnabled() bool {
	return c == nil || c.ComputerUseEnabled == nil || *c.ComputerUseEnabled
}

// AIModelProfile is the complete environment-local model registry used by
// Flower. The persisted AIConfig remains flat, while this value object keeps
// model availability and validation separate from Flower defaults.
type AIModelProfile struct {
	Providers      []AIProvider `json:"providers"`
	CurrentModelID string       `json:"current_model_id"`
}

type AIProvider struct {
	RequireAPIKey bool `json:"require_api_key,omitempty"`
	// Enabled defaults to true. Disabling preserves configuration and credentials.
	Enabled *bool `json:"enabled,omitempty"`

	// ID is a stable internal id (primary key). It must not change once used for secrets/model routing.
	ID string `json:"id"`

	// Name is a human-friendly display name (safe to rename at any time).
	Name string `json:"name,omitempty"`

	// Type is one of:
	// - "openai"
	// - "anthropic"
	// - "google"
	// - "moonshot"
	// - "kimi_code"
	// - "chatglm"
	// - "deepseek"
	// - "qwen"
	// - "openrouter"
	// - "xai"
	// - "groq"
	// - "ollama"
	// - "openai_compatible"
	// - "redeven_platform" (global Platform AI Gateway; no local API key)
	Type string `json:"type"`

	// AuthMethod defaults to API key for existing connections. AccountID is an
	// opaque local registration reference; credentials never belong to config.
	AuthMethod string `json:"auth_method,omitempty"`
	AccountID  string `json:"account_id,omitempty"`

	// ResponsesContinuation controls whether OpenAI Responses requests may
	// reference the previous provider response alongside canonical history.
	// It is opt-in for API key connections because compatible gateways may
	// not retain or accept OpenAI response IDs.
	ResponsesContinuation *bool `json:"responses_continuation,omitempty"`

	// BaseURL overrides the provider endpoint (example: "https://api.openai.com/v1").
	// When empty, provider defaults apply.
	//
	// Required provider types:
	// - moonshot
	// - chatglm
	// - deepseek
	// - qwen
	// - openrouter
	// - xai
	// - groq
	// - ollama
	// - openai_compatible
	BaseURL string `json:"base_url,omitempty"`

	// StrictToolSchema overrides provider tool schema strictness.
	//
	// When unset, runtime falls back to built-in policy:
	// - openai official endpoints: strict
	// - openai custom endpoints: non-strict
	// - openai_compatible: non-strict
	// - moonshot/kimi_code/chatglm/deepseek/qwen: non-strict
	StrictToolSchema *bool `json:"strict_tool_schema,omitempty"`

	// WebSearch holds provider-wide search intent. Model preferences form a second gate.
	WebSearch *AIProviderWebSearch `json:"web_search,omitempty"`
	WebFetch  *AIProviderWebFetch  `json:"web_fetch,omitempty"`

	// Models is the explicit selection for OpenRouter/custom endpoints, or a legacy brand list.
	Models           []AIProviderModel `json:"models,omitempty"`
	ModelSelection   *AIModelSelection `json:"model_selection,omitempty"`
	discoveredModels []AIProviderModel
	catalogResolved  bool
}

type AIProviderWebSearch struct {
	Enabled bool   `json:"enabled"`
	Source  string `json:"source"`
	legacy  bool
}

type AIProviderModel struct {
	// CapabilitySource identifies explicit serving facts, never user selection.
	CapabilitySource string   `json:"capability_source,omitempty"`
	CapabilityFields []string `json:"capability_fields,omitempty"`
	WebSearchEnabled *bool    `json:"web_search_enabled,omitempty"`
	PlatformProtocol string   `json:"-"`
	SupportsTools    *bool    `json:"supports_tools,omitempty"`
	// Discovery metadata is presentation-only and is never selection authority.
	ModelDigest                   string                `json:"model_digest,omitempty"`
	Quantization                  string                `json:"quantization,omitempty"`
	HostedWebSearch               bool                  `json:"hosted_web_search,omitempty"`
	DisplayName                   string                `json:"display_name,omitempty"`
	Status                        string                `json:"status,omitempty"`
	ModelName                     string                `json:"model_name"`
	WireModelName                 string                `json:"wire_model_name,omitempty"`
	ContextWindow                 int                   `json:"context_window,omitempty"`
	MaxOutputTokens               int                   `json:"max_output_tokens,omitempty"`
	EffectiveContextWindowPercent int                   `json:"effective_context_window_percent,omitempty"`
	InputModalities               []string              `json:"input_modalities,omitempty"`
	ReasoningCapability           AIReasoningCapability `json:"reasoning_capability,omitempty"`
	DefaultReasoningSelection     AIReasoningSelection  `json:"default_reasoning_selection,omitempty"`
}

const (
	AIPermissionWorkspace        = "workspace"
	AIPermissionAutoApproval     = "auto_approval"
	AIPermissionReadonly         = "readonly"
	AIPermissionApprovalRequired = "approval_required"
	AIPermissionFullAccess       = "full_access"
)

const (
	defaultAIToolRecoveryEnabled                 = true
	defaultAIToolRecoveryAllowPathRewrite        = true
	defaultAIToolRecoveryAllowProbeTools         = true
	defaultAIToolRecoveryFailOnRepeatedSignature = true

	defaultAIEffectiveContextWindowPercent int = 95
)

const (
	AIInputModalityText  = "text"
	AIInputModalityImage = "image"
)

func (m AIProviderModel) EffectiveContextWindowPercentValue() int {
	if m.EffectiveContextWindowPercent <= 0 {
		return defaultAIEffectiveContextWindowPercent
	}
	return m.EffectiveContextWindowPercent
}

func (m AIProviderModel) EffectiveInputWindowTokens() int {
	contextWindow := m.ContextWindow
	if contextWindow <= 0 {
		return 0
	}
	percent := m.EffectiveContextWindowPercentValue()
	if percent <= 0 {
		return 0
	}
	effective := (contextWindow * percent) / 100
	if effective <= 0 {
		return 1
	}
	return effective
}

func (m AIProviderModel) NormalizedInputModalities() []string {
	if len(m.InputModalities) == 0 {
		return []string{AIInputModalityText}
	}
	out := make([]string, 0, len(m.InputModalities))
	seen := make(map[string]struct{}, len(m.InputModalities))
	for _, item := range m.InputModalities {
		modality := strings.ToLower(strings.TrimSpace(item))
		if modality == "" {
			continue
		}
		if _, ok := seen[modality]; ok {
			continue
		}
		seen[modality] = struct{}{}
		out = append(out, modality)
	}
	if len(out) == 0 {
		return []string{AIInputModalityText}
	}
	return out
}

func (m AIProviderModel) SupportsImageInput() bool {
	for _, modality := range m.NormalizedInputModalities() {
		if modality == AIInputModalityImage {
			return true
		}
	}
	return false
}

func (m AIProviderModel) EffectiveWireModelName() string {
	if wireModelName := strings.TrimSpace(m.WireModelName); wireModelName != "" {
		return wireModelName
	}
	return strings.TrimSpace(m.ModelName)
}

func validateAIInputModalities(modalities []string) error {
	if len(modalities) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(modalities))
	hasText := false
	for _, raw := range modalities {
		modality := strings.ToLower(strings.TrimSpace(raw))
		if modality == "" {
			return errors.New("empty input modality")
		}
		if _, ok := seen[modality]; ok {
			return fmt.Errorf("duplicate input modality %q", modality)
		}
		seen[modality] = struct{}{}
		switch modality {
		case AIInputModalityText:
			hasText = true
		case AIInputModalityImage:
		default:
			return fmt.Errorf("unsupported input modality %q", modality)
		}
	}
	if !hasText {
		return fmt.Errorf("input_modalities must include %q", AIInputModalityText)
	}
	return nil
}

func requiresExplicitAIProviderBaseURL(providerType string) bool {
	switch strings.ToLower(strings.TrimSpace(providerType)) {
	case "moonshot", "kimi_code", "chatglm", "deepseek", "qwen", "openrouter", "xai", "groq", "ollama", "openai_compatible":
		return true
	default:
		return false
	}
}

// AIProviderAPIKeyOptional defines local-profile authentication requirements.
// A configured optional key is still used by discovery and execution.
func AIProviderAPIKeyOptional(providerType string) bool {
	switch strings.ToLower(strings.TrimSpace(providerType)) {
	case "ollama", "openai_compatible":
		return true
	default:
		return false
	}
}

func IsCuratedNativeAIProviderModel(providerType string, modelName string) bool {
	_, ok := AIModelCatalogEntry(providerType, strings.TrimSpace(modelName))
	return ok
}

func (m AIProviderModel) EffectiveReasoningCapability(providerType string) AIReasoningCapability {
	if !m.ReasoningCapability.IsZero() {
		return m.ReasoningCapability.Normalize()
	}
	return AIReasoningCapabilityForModel(providerType, m.EffectiveWireModelName())
}

func (m AIProviderModel) EffectiveDefaultReasoningSelection(providerType string) AIReasoningSelection {
	capability := m.EffectiveReasoningCapability(providerType)
	selection := NormalizeAIReasoningSelection(m.DefaultReasoningSelection)
	if !selection.IsZero() {
		return selection
	}
	if capability.IsZero() {
		return AIReasoningSelection{}
	}
	if strings.TrimSpace(capability.DefaultLevel) != "" {
		return AIReasoningSelection{Level: AIReasoningLevel(capability.DefaultLevel)}
	}
	return AIReasoningSelection{}
}

func (c *AIConfig) ModelProfile() AIModelProfile {
	if c == nil {
		return AIModelProfile{}
	}
	return AIModelProfile{
		Providers:      c.Providers,
		CurrentModelID: c.CurrentModelID,
	}
}

func (c *AIConfig) HasModelProfile() bool {
	return c != nil && len(c.Providers) > 0
}

func (c *AIConfig) Validate() error {
	if c == nil {
		return errors.New("nil config")
	}
	if c.ModelSources != "" && c.ModelSources != SourcesConnected && c.ModelSources != SourcesConfigured {
		return errors.New("invalid model sources")
	}
	for _, provider := range c.Providers {
		if binding, exists := c.RetiredModelBindings[strings.TrimSpace(provider.ID)]; exists && binding != provider.ConnectionFingerprint() {
			return errors.New("provider ID is bound to a different connection; choose a new ID")
		}
	}
	if c.PreviousModels != nil {
		if !c.ConfiguredModelsOnly() || c.PreviousModels.Validate() != nil {
			return errors.New("invalid retained model profile")
		}
		if err := CheckModelBindings(c.PreviousModels.Providers, c.Providers); err != nil {
			return err
		}
	}

	if strings.TrimSpace(c.PermissionType) != "" {
		switch strings.ToLower(strings.TrimSpace(c.PermissionType)) {
		case AIPermissionReadonly, AIPermissionWorkspace, AIPermissionAutoApproval, AIPermissionApprovalRequired, AIPermissionFullAccess:
		default:
			return fmt.Errorf("invalid ai permission_type %q", c.PermissionType)
		}
	}

	profile := c.ModelProfile()
	if len(profile.Providers) == 0 && strings.TrimSpace(profile.CurrentModelID) == "" {
		return nil
	}
	return profile.Validate()
}

func (p *AIModelProfile) Validate() error {
	if p == nil {
		return errors.New("nil model profile")
	}

	// Validate providers.
	if len(p.Providers) == 0 {
		if p.Providers != nil && strings.TrimSpace(p.CurrentModelID) == "" {
			return nil
		}
		return errors.New("missing providers")
	}
	seen := make(map[string]struct{}, len(p.Providers))
	for i := range p.Providers {
		provider := p.Providers[i]
		id := strings.TrimSpace(provider.ID)
		if id == "" {
			return fmt.Errorf("providers[%d]: missing id", i)
		}
		if strings.Contains(id, "/") {
			return fmt.Errorf("providers[%d]: invalid id %q (must not contain /)", i, id)
		}
		if _, ok := seen[id]; ok {
			return fmt.Errorf("providers[%d]: duplicate id %q", i, id)
		}
		seen[id] = struct{}{}

		t := strings.ToLower(strings.TrimSpace(provider.Type))
		switch t {
		case "openai", "anthropic", "google", "moonshot", "kimi_code", "chatglm", "deepseek", "qwen", "openrouter", "xai", "groq", "ollama", "openai_compatible", "redeven_platform":
		default:
			return fmt.Errorf("providers[%d]: invalid type %q", i, t)
		}

		if t == "kimi_code" {
			if err := validateKimiCodeProvider(provider); err != nil {
				return fmt.Errorf("providers[%d]: %w", i, err)
			}
		}
		baseURL := strings.TrimSpace(provider.BaseURL)
		if requiresExplicitAIProviderBaseURL(t) && baseURL == "" {
			return fmt.Errorf("providers[%d]: base_url is required for %s", i, t)
		}
		if baseURL != "" {
			u, err := url.Parse(baseURL)
			if err != nil || u == nil {
				return fmt.Errorf("providers[%d]: invalid base_url: %w", i, err)
			}
			scheme := strings.ToLower(strings.TrimSpace(u.Scheme))
			if scheme != "http" && scheme != "https" {
				return fmt.Errorf("providers[%d]: invalid base_url scheme %q", i, u.Scheme)
			}
			if strings.TrimSpace(u.Host) == "" {
				return fmt.Errorf("providers[%d]: invalid base_url host", i)
			}
		}

		if err := provider.validateWebFetch(); err != nil {
			return fmt.Errorf("providers[%d]: %w", i, err)
		}
		if err := provider.validateWebSearch(); err != nil {
			return fmt.Errorf("providers[%d]: %w", i, err)
		}

		if err := provider.ValidateAuthentication(); err != nil {
			return fmt.Errorf("providers[%d]: %w", i, err)
		}
		if err := provider.validateModelSelection(); err != nil {
			return fmt.Errorf("providers[%d]: %w", i, err)
		}
		// Validate both active models and retained overrides/custom entries.
		provider.Models = provider.modelsForValidation()
		// Validate models (provider-owned list).
		modelNames := make(map[string]struct{}, len(provider.Models))
		for j := range provider.Models {
			m := provider.Models[j]
			name := strings.TrimSpace(m.ModelName)
			if name == "" {
				return fmt.Errorf("providers[%d].models[%d]: missing model_name", i, j)
			}
			if strings.Contains(name, "/") {
				return fmt.Errorf("providers[%d].models[%d]: invalid model_name %q (must not contain /)", i, j, name)
			}
			if strings.Contains(strings.TrimSpace(m.WireModelName), "\x00") {
				return fmt.Errorf("providers[%d].models[%d]: invalid wire_model_name", i, j)
			}
			if _, ok := modelNames[name]; ok {
				return fmt.Errorf("providers[%d].models[%d]: duplicate model_name %q", i, j, name)
			}
			modelNames[name] = struct{}{}
			if provider.ModelSelection == nil && (t == "moonshot" || t == "chatglm" || t == "deepseek" || t == "qwen") {
				if _, legacy := legacyModelPreset(t, name); !legacy && !IsCuratedNativeAIProviderModel(t, name) {
					return fmt.Errorf("providers[%d].models[%d]: unsupported %s model %q", i, j, t, name)
				}
			}

			contextWindow := m.ContextWindow
			if t == "openai_compatible" || t == "openrouter" || t == "xai" || t == "groq" || t == "ollama" {
				if contextWindow <= 0 && provider.ModelSelection == nil {
					return fmt.Errorf("providers[%d].models[%d]: context_window is required for %s", i, j, t)
				}
			}
			if contextWindow < 0 {
				return fmt.Errorf("providers[%d].models[%d]: invalid context_window %d", i, j, contextWindow)
			}

			if m.MaxOutputTokens < 0 {
				return fmt.Errorf("providers[%d].models[%d]: invalid max_output_tokens %d", i, j, m.MaxOutputTokens)
			}
			if contextWindow > 0 && m.MaxOutputTokens > contextWindow {
				return fmt.Errorf("providers[%d].models[%d]: max_output_tokens %d exceeds context_window %d", i, j, m.MaxOutputTokens, contextWindow)
			}

			if m.EffectiveContextWindowPercent != 0 {
				if m.EffectiveContextWindowPercent < 1 || m.EffectiveContextWindowPercent > 100 {
					return fmt.Errorf("providers[%d].models[%d]: invalid effective_context_window_percent %d (must be in [1,100])", i, j, m.EffectiveContextWindowPercent)
				}
			}
			if contextWindow > 0 && m.EffectiveInputWindowTokens() <= 0 {
				return fmt.Errorf("providers[%d].models[%d]: effective input window is invalid", i, j)
			}
			if err := validateAIInputModalities(m.InputModalities); err != nil {
				return fmt.Errorf("providers[%d].models[%d]: invalid input_modalities: %w", i, j, err)
			}
			reasoningCapability := provider.reasoningForValidation(t, m)
			if err := ValidateAIProviderReasoningCapability(t, reasoningCapability); err != nil {
				return fmt.Errorf("providers[%d].models[%d]: %w", i, j, err)
			}
			if err := reasoningCapability.Validate(); err != nil {
				return fmt.Errorf("providers[%d].models[%d]: invalid reasoning_capability: %w", i, j, err)
			}
			if err := ValidateAIReasoningSelection(reasoningCapability, m.EffectiveDefaultReasoningSelection(t)); err != nil {
				return fmt.Errorf("providers[%d].models[%d]: invalid default_reasoning_selection: %w", i, j, err)
			}
		}
	}

	currentModelID := strings.TrimSpace(p.CurrentModelID)
	if currentModelID == "" {
		return nil
	}
	pid, name, ok := strings.Cut(currentModelID, "/")
	if !ok || pid == "" || name == "" || strings.Contains(name, "/") {
		return errors.New("invalid current_model_id")
	}

	allowed := false
	for _, provider := range p.Providers {
		if strings.TrimSpace(provider.ID) != pid {
			continue
		}
		if provider.ModelSelection != nil {
			allowed = true
			break
		}
		for _, model := range provider.Models {
			if strings.TrimSpace(model.ModelName) == name {
				allowed = true
				break
			}
		}
	}
	if !allowed {
		return fmt.Errorf("current_model_id is not in providers[].models[]: %s", currentModelID)
	}

	return nil
}

func (p AIProvider) IsEnabled() bool {
	return p.Enabled == nil || *p.Enabled
}

func (p AIProvider) KeyOptional() bool { return !p.RequireAPIKey && AIProviderAPIKeyOptional(p.Type) }

func (c *AIConfig) ProviderModelByID(modelID string) (AIProvider, AIProviderModel, bool) {
	if c == nil {
		return AIProvider{}, AIProviderModel{}, false
	}
	raw := strings.TrimSpace(modelID)
	pid, mn, ok := strings.Cut(raw, "/")
	pid = strings.TrimSpace(pid)
	mn = strings.TrimSpace(mn)
	if !ok || pid == "" || mn == "" {
		return AIProvider{}, AIProviderModel{}, false
	}
	for _, p := range c.Providers {
		if !p.IsEnabled() || strings.TrimSpace(p.ID) != pid {
			continue
		}
		for _, m := range p.EffectiveModels() {
			if strings.TrimSpace(m.ModelName) == mn {
				return p, m, true
			}
		}
		return AIProvider{}, AIProviderModel{}, false
	}
	return AIProvider{}, AIProviderModel{}, false
}

// IsAllowedModelID reports whether the model belongs to an enabled provider.
func (c *AIConfig) IsAllowedModelID(modelID string) bool {
	_, _, found := c.ProviderModelByID(modelID)
	return found
}

func (c *AIConfig) EffectivePermissionType() string {
	if c == nil {
		return AIPermissionApprovalRequired
	}
	switch strings.ToLower(strings.TrimSpace(c.PermissionType)) {
	case AIPermissionReadonly:
		return AIPermissionReadonly
	case AIPermissionAutoApproval:
		return AIPermissionAutoApproval
	case AIPermissionWorkspace:
		return AIPermissionWorkspace
	case AIPermissionFullAccess:
		return AIPermissionFullAccess
	case AIPermissionApprovalRequired:
		return AIPermissionApprovalRequired
	}
	return AIPermissionApprovalRequired
}

func (c *AIConfig) EffectiveToolRecoveryEnabled() bool {
	if c == nil || c.ToolRecoveryEnabled == nil {
		return defaultAIToolRecoveryEnabled
	}
	return *c.ToolRecoveryEnabled
}

func (c *AIConfig) EffectiveToolRecoveryAllowPathRewrite() bool {
	if c == nil || c.ToolRecoveryAllowPathRewrite == nil {
		return defaultAIToolRecoveryAllowPathRewrite
	}
	return *c.ToolRecoveryAllowPathRewrite
}

func (c *AIConfig) EffectiveToolRecoveryAllowProbeTools() bool {
	if c == nil || c.ToolRecoveryAllowProbeTools == nil {
		return defaultAIToolRecoveryAllowProbeTools
	}
	return *c.ToolRecoveryAllowProbeTools
}

func (c *AIConfig) EffectiveToolRecoveryFailOnRepeatedSignature() bool {
	if c == nil || c.ToolRecoveryFailOnRepeatedSignature == nil {
		return defaultAIToolRecoveryFailOnRepeatedSignature
	}
	return *c.ToolRecoveryFailOnRepeatedSignature
}

const (
	AIAuthAPIKey  = "api_key"
	AIAuthChatGPT = "chatgpt"
)

func (p AIProvider) EffectiveAuthMethod() string {
	if p.AuthMethod == "" {
		return AIAuthAPIKey
	}
	return p.AuthMethod
}

// EffectiveResponsesContinuation resolves the one provider policy used by all
// runtime adapter initialization paths.
//
// Official ChatGPT accounts always use their native Responses continuation.
// API key connections require an explicit opt-in. Other provider types never
// use this OpenAI-specific state.
func (p AIProvider) EffectiveResponsesContinuation() bool {
	if strings.ToLower(strings.TrimSpace(p.Type)) != "openai" {
		return false
	}
	if p.EffectiveAuthMethod() == AIAuthChatGPT {
		return true
	}
	return p.EffectiveAuthMethod() == AIAuthAPIKey && p.ResponsesContinuation != nil && *p.ResponsesContinuation
}

func (p AIProvider) ValidateAuthentication() error {
	switch p.EffectiveAuthMethod() {
	case AIAuthAPIKey:
		if p.AccountID != "" {
			return errors.New("API key connections cannot bind a ChatGPT account")
		}
	case AIAuthChatGPT:
		if p.Type != "openai" || p.BaseURL != "" && p.BaseURL != "https://api.openai.com/v1" {
			return errors.New("ChatGPT requires the official OpenAI Responses endpoint")
		}
		if p.AccountID == "" || strings.ContainsAny(p.AccountID, "/\\\x00\r\n") {
			return errors.New("missing or invalid ChatGPT account")
		}
		if p.ModelSelection == nil || len(p.ModelSelection.CustomModels) != 0 {
			return errors.New("ChatGPT models must use the reviewed account catalog")
		}
	default:
		return errors.New("unsupported provider authentication method")
	}
	return nil
}
