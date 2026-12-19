package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	flconfig "github.com/floegence/floret/v7/config"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	contextmodel "github.com/floegence/redeven/internal/ai/context/model"
	"github.com/floegence/redeven/internal/config"
)

func (r *run) prepareFloretHostedAgent(ctx context.Context, req RunRequest, providerCfg config.AIProvider, apiKey string, adapterOverride ...ModelGateway) (*flruntime.Agent, error) {
	if r == nil {
		return nil, errors.New("nil run")
	}
	providerType := strings.ToLower(strings.TrimSpace(providerCfg.Type))
	_, modelName, ok := strings.Cut(strings.TrimSpace(req.Model), "/")
	if !ok {
		modelName = strings.TrimSpace(req.Model)
	}
	modelName = strings.TrimSpace(modelName)
	if modelName == "" {
		return nil, r.failRun("Invalid model id", fmt.Errorf("invalid model id %q", strings.TrimSpace(req.Model)))
	}

	capability := contextmodel.NormalizeCapability(req.ModelCapability)
	if capability.ModelName == "" {
		capability.ModelName = modelName
	}
	if capability.WireModelName == "" {
		capability.WireModelName = modelName
	}
	if capability.ProviderID == "" {
		providerID, _, _ := strings.Cut(strings.TrimSpace(req.Model), "/")
		capability.ProviderID = strings.TrimSpace(providerID)
	}
	req.ModelCapability = capability
	if providerType == "google" {
		if req.Options.Temperature != nil || req.Options.TopP != nil {
			return nil, errors.New("Google Interactions does not support temperature or top_p controls")
		}
		responseFormat := strings.ToLower(strings.TrimSpace(req.Options.ResponseFormat))
		if responseFormat != "" && responseFormat != "text" {
			return nil, fmt.Errorf("Google Interactions does not support response format %q", responseFormat)
		}
		cacheControl := strings.ToLower(strings.TrimSpace(req.Options.CacheControl))
		if cacheControl != "" && cacheControl != "off" {
			return nil, fmt.Errorf("Google Interactions does not support cache control %q", cacheControl)
		}
		capability.ReasoningCapability = googleInteractionsReasoningCapability(capability.ReasoningCapability)
		reasoningSelection, err := config.CanonicalAIReasoningSelection(capability.ReasoningCapability, req.Options.ReasoningSelection)
		if err != nil {
			return nil, fmt.Errorf("Google Interactions reasoning selection: %w", err)
		}
		req.Options.ReasoningSelection = reasoningSelection
		req.ModelCapability = capability
	}
	if !capability.SupportsStrictJSONSchema && strings.EqualFold(strings.TrimSpace(req.Options.ResponseFormat), "json_schema") {
		req.Options.ResponseFormat = "json_object"
	}

	var adapter ModelGateway
	if len(adapterOverride) > 0 && adapterOverride[0] != nil {
		adapter = adapterOverride[0]
	} else {
		var err error
		adapter, err = newProviderAdapter(providerType, strings.TrimSpace(providerCfg.BaseURL), strings.TrimSpace(apiKey), providerCfg.StrictToolSchema)
		if err != nil {
			return nil, r.failRun("Failed to initialize provider adapter", err)
		}
	}

	configureChatGPTAdapter(adapter, providerCfg, r.chatGPT)
	configureResponsesContinuation(adapter, providerCfg)
	configureOpenAIConnections(adapter, providerCfg.ID, providerCfg.BaseURL, string(providerCfg.EffectiveAuthMethod())+":"+providerCfg.AccountID, r.host.openAIConnections)
	if r.host.deepSeekImageFiles != nil {
		if err := r.host.deepSeekImageFiles.configure(adapter, providerCfg.ID); err != nil {
			return nil, err
		}
	}

	webSearchCapability := config.ResolveAIWebSearch(providerCfg, modelName, true)
	if webSearchCapability.Mode == config.AIWebSearchBrave {
		configured := false
		if r.resolveWebSearchKey != nil {
			key, found, err := r.resolveWebSearchKey(providerCfg.ID)
			if err != nil {
				return nil, fmt.Errorf("resolve web search credential: %w", err)
			}
			configured = found && strings.TrimSpace(key) != ""
		}
		webSearchCapability = config.ResolveAIWebSearch(providerCfg, modelName, configured)
	}
	if webSearchCapability.Reason == "invalid_configuration" {
		return nil, errors.New("invalid web search configuration")
	}
	if developmentRequest(r.sessionMeta) != "" {
		webSearchCapability.Mode = providerWebSearchModeDisabled
	}
	r.webSearch = webSearchCapability
	r.bindWebTools(providerCfg)
	r.attachmentToolReadEnabled = req.ModelCapability.SupportsTools && r.host.openLiveAttachment != nil
	r.ensureSkillManager()

	contextWindow := modelGatewayDefaultContextWindowTokens
	if req.ModelCapability.MaxContextTokens > 0 {
		contextWindow = req.ModelCapability.MaxContextTokens
	}
	hostLabels := floretHostLabelsForRun(r)
	surfaceConfig := r.buildRunToolSurfaceConfig(req.ModelCapability.SupportsAskUserQuestionBatches, hostLabels)
	permission, childLimit, err := r.liveThreadPermissions(ctx)
	if err != nil {
		return nil, err
	}
	surfaceConfig.childLimit = childLimit
	initialSurface, err := r.buildRunToolSurface(surfaceConfig, permission)
	if err != nil {
		return nil, r.failRun("Failed to initialize run tool surface", err)
	}
	searchStatus, searchReason := webSearchCapability.Status, webSearchCapability.Reason
	localSearch, hostedSearch := false, len(initialSurface.HostedTools) > 0
	for _, name := range initialSurface.CapabilityContract.AllowedTools {
		if name == "web_search_pages" {
			localSearch = true
		}
	}
	if searchStatus == "available" && !localSearch && !hostedSearch {
		searchStatus, searchReason = "unavailable", "tool_restricted"
	}
	r.recordRunDiagnostic("web_search.config", RealtimeStreamKindLifecycle, map[string]any{
		"resolved": webSearchCapability.Mode, "reason": searchReason,
		"status": searchStatus, "resolved_status": webSearchCapability.Status, "declaration_status": webSearchCapability.DeclarationStatus,
		"web_search_tool": localSearch, "hosted_search_tool": hostedSearch,
		"provider_type": providerType, "provider_base_url": strings.TrimSpace(providerCfg.BaseURL),
		"model": modelName, "wire_model": capability.WireModelName,
		"protocol": config.AIProviderProtocol(providerType, webSearchCapability.Mode),
	})
	r.recordRunDiagnostic("floret.host_turn.start", RealtimeStreamKindLifecycle, map[string]any{
		"engine":                        "floret",
		"provider_type":                 providerType,
		"parallel_tool_calls_wire_mode": string(resolveParallelToolCallsWireMode(providerType, strings.TrimSpace(providerCfg.BaseURL))),
		"model":                         modelName,
		"permission_type":               permissionTypeString(initialSurface.PermissionType),
	})
	r.recordRunDiagnostic("capability.contract.resolved", RealtimeStreamKindLifecycle, initialSurface.CapabilityContract.eventPayload())
	flProvider := newFloretProviderAdapter(
		adapter,
		providerType,
		capability.WireModelName,
		ProviderControls{
			ReasoningSelection:  req.Options.ReasoningSelection,
			ReasoningCapability: req.ModelCapability.ReasoningCapability,
			CacheControl:        req.Options.CacheControl,
			ResponseFormat:      req.Options.ResponseFormat,
			Temperature:         req.Options.Temperature,
			TopP:                req.Options.TopP,
		},
		TurnBudgets{
			MaxOutputToken: req.Options.MaxOutputTokens,
			MaxCostUSD:     req.Options.MaxCostUSD,
		},
		r.webSearch.Mode,
		withFloretAttachmentToolRead(r.attachmentToolReadEnabled),
		withFloretRequestAdmission(r.admitFloretProviderRequest),
	)
	flProvider.onToolDecision = r.ruleScope.decidingRequest
	if r.product.workspaceLifetime != nil {
		flProvider.workspaceDetached = r.cloudDetached
	}
	if capability.OutputControl != "" {
		flProvider.outputControl = flprovider.OutputControl(capability.OutputControl)
	}
	labels := flruntime.RunLabels{Correlation: map[string]string{
		"thread_id":  strings.TrimSpace(r.threadID),
		"turn_id":    strings.TrimSpace(r.turnID),
		"message_id": strings.TrimSpace(r.messageID),
	}, Host: initialSurface.HostContext}
	gatewayIdentity, err := flProvider.resolvedIdentity(providerCfg)
	if err != nil {
		return nil, r.failRun("Failed to initialize Floret model identity", err)
	}
	var frozenAttachments map[string]frozenFloretAttachment
	if req.Retry == nil && req.TurnKind == "" {
		contextProjection, err := floretContextProjectionForInput(req.Input, r.canonicalReferenceAuthority, tessivenContextResolver(ctx, r.host.tessiven))
		if err != nil {
			return nil, r.failRun("Failed to prepare linked context", err)
		}
		turnInput, err := r.floretTurnInput(ctx, req.Input, contextProjection.References)
		if err != nil {
			return nil, r.failRun("Failed to prepare message attachments", err)
		}
		_, frozenAttachments, err = r.preflightFloretTurnAttachments(ctx, turnInput, flProvider)
		if err != nil {
			return nil, r.failRun("Failed to validate message attachments", err)
		}
	}
	r.bindFloretAttachments(flProvider, capability, frozenAttachments)
	flProvider.identity = gatewayIdentity
	r.workerProvider = flProvider
	r.workerContext = floretModelContextPolicy(contextWindow, req.Options.MaxOutputTokens, req.ModelCapability.MaxOutputTokens)
	agent, err := buildFloretThreadAgent(
		r,
		initialSurface,
		surfaceConfig,
		labels,
		r.workerContext,
		req.Options,
		flProvider,
	)
	if err != nil {
		return nil, r.failRun("Failed to initialize Floret host", err)
	}
	return agent, nil
}

// buildFloretThreadAgent is the Redeven effect adapter boundary. It assembles
// provider, tools, authorization and observation capabilities; it does not
// admit a turn, register a run, wait for a receipt, or publish a projection.
// ThreadRuntime owns those lifecycle decisions after this function returns.
func buildFloretThreadAgent(
	r *run,
	surface runToolSurface,
	surfaceConfig runToolSurfaceConfig,
	labels flruntime.RunLabels,
	contextPolicy flconfig.ContextPolicy,
	options RunOptions,
	provider *floretProviderAdapter,
) (*flruntime.Agent, error) {
	if r == nil || provider == nil {
		return nil, errors.New("floret effect adapter requires a run and provider")
	}
	surfaceConfig.provider = provider
	agentOptions := []flruntime.AgentOption{
		flruntime.WithAgentUserInput(!r.noUserInteraction && r.allowsBuiltinCapability("user_ask")),
		flruntime.WithAgentBuiltinToolNames(flruntime.BuiltinToolNames{AskUser: "user_ask", Goal: "goal_manage"}),
		flruntime.WithAgentProviderRequestTimeoutPolicy(r.providerRequestTimeoutPolicy),
		flruntime.WithAgentDynamicToolSurface(r.liveFloretToolSurface(surfaceConfig)),
		flruntime.WithAgentRunLabels(labels),
		flruntime.WithAgentEffectAuthorization(floretEffectAuthorizationGateForRun(r)),
		flruntime.WithAgentEventSink(floretEventSink{run: r}),
		flruntime.WithAgentThreadTitleMode(flruntime.ThreadTitleModeProvider),
		flruntime.WithAgentLoopLimits(flruntime.LoopLimits{NoProgressLimit: 2, DuplicateToolLimit: 3}),
	}
	coordinator, err := r.projectCoordinator(context.Background())
	if err != nil {
		return nil, err
	}
	if !coordinator && r.allowsBuiltinCapability("goal_manage") {
		agentOptions = append(agentOptions, flruntime.WithAgentGoals())
	}
	return flruntime.NewAgent(
		redevenFloretAgentConfig(surface.SystemPrompt, contextPolicy, options.ReasoningSelection),
		provider,
		agentOptions...,
	)
}

func redevenFloretAgentConfig(systemPrompt string, contextPolicy flconfig.ContextPolicy, reasoning config.AIReasoningSelection) flconfig.AgentConfig {
	return flconfig.AgentConfig{
		Profile:      flconfig.AgentProfile{ID: "redeven-flower", Name: "Redi"},
		SystemPrompt: systemPrompt,
		Context:      contextPolicy,
		Reasoning:    reasoning,
	}
}

func (p *floretProviderAdapter) resolvedIdentity(cfg config.AIProvider) (flprovider.Identity, error) {
	id, err := redevenFloretGatewayIdentity(cfg.ID, p.providerType, cfg.BaseURL, p.modelName, p.stateCompatibilityRoute(), cfg.EffectiveAuthMethod(), cfg.AccountID)
	if err != nil {
		return flprovider.Identity{}, err
	}
	if policy := p.Capabilities().ReasoningHistory; policy != "" {
		id.StateCompatibilityKey += ":reasoning_history=" + string(policy)
	}
	return id, nil
}

func redevenFloretGatewayIdentity(providerID string, providerType string, baseURL string, modelName string, route string, authIdentity ...string) (flprovider.Identity, error) {
	providerID = strings.TrimSpace(providerID)
	providerType = strings.ToLower(strings.TrimSpace(providerType))
	modelName = strings.TrimSpace(modelName)
	route = strings.TrimSpace(route)
	if providerID == "" || providerType == "" || modelName == "" || route == "" {
		return flprovider.Identity{}, errors.New("floret model gateway identity requires provider, type, model, and route")
	}
	if providerType == "google" {
		baseURL = config.GoogleProviderBaseURL(baseURL)
	}
	endpoint, err := normalizedFloretGatewayBaseURL(baseURL)
	if err != nil {
		return flprovider.Identity{}, err
	}
	identity := []string{providerID, providerType, endpoint, modelName, route, flowerModelImagePolicy}
	if len(authIdentity) > 0 && authIdentity[0] == config.AIAuthChatGPT {
		identity = append(identity, authIdentity...)
	}
	digest := sha256.Sum256([]byte(strings.Join(identity, "\x00")))
	return flprovider.Identity{
		Provider:              providerID,
		Model:                 modelName,
		StateCompatibilityKey: hex.EncodeToString(digest[:]),
	}, nil
}

func normalizedFloretGatewayBaseURL(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "default", nil
	}
	u, err := url.Parse(raw)
	if err != nil || strings.TrimSpace(u.Scheme) == "" || strings.TrimSpace(u.Host) == "" {
		return "", fmt.Errorf("invalid provider base URL %q", raw)
	}
	if u.User != nil {
		return "", errors.New("provider base URL must not contain user information")
	}
	u.Scheme = strings.ToLower(u.Scheme)
	u.Host = strings.ToLower(u.Host)
	u.Path = strings.TrimRight(u.Path, "/")
	u.RawPath = ""
	u.RawQuery = ""
	u.Fragment = ""
	return u.String(), nil
}

func floretModelContextPolicy(contextWindow int, requestedMaxOutput int, capabilityMaxOutput int) flconfig.ContextPolicy {
	if contextWindow <= 0 {
		contextWindow = modelGatewayDefaultContextWindowTokens
	}
	return flconfig.ContextPolicy{
		ContextWindowTokens: int64(contextWindow), ModelMaxOutputTokens: int64(capabilityMaxOutput),
		MaxOutputTokens: int64(requestedMaxOutput), MaxCompactionFailures: 2,
	}
}

func floretThreadStorePath(stateDir string) (string, error) {
	stateDir = strings.TrimSpace(stateDir)
	if stateDir == "" {
		return "", errors.New("missing state dir for Floret thread store")
	}
	dir := filepath.Join(stateDir, "ai")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	return filepath.Join(dir, "floret_threads.sqlite"), nil
}
