package ai

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/floegence/redeven/internal/chatgpt"
	"github.com/floegence/redeven/internal/config"
)

type resolvedProviderAdapter struct {
	Adapter      ModelGateway
	ProviderType string
	ModelName    string
}

func (s *Service) initResolvedProviderAdapter(resolved resolvedRunModel) (resolvedProviderAdapter, error) {
	return s.resolvedProviderAdapterContext(context.Background(), resolved)
}

func (s *Service) auxiliaryProvider(ctx context.Context, resolver *run, model resolvedRunModel) (resolvedProviderAdapter, error) {
	if model.Provider.Type != platformGatewayProviderType {
		return s.resolvedProviderAdapterContext(ctx, model)
	}
	resolved, err := resolver.resolveModelGatewayForModel(model.ID, model.ProviderID, true)
	if err != nil {
		return resolvedProviderAdapter{}, err
	}
	return resolvedProviderAdapter{Adapter: resolved.adapterOverride, ModelName: resolved.modelName, ProviderType: resolved.providerType}, nil
}

func (s *Service) resolvedProviderAdapterContext(ctx context.Context, resolved resolvedRunModel) (resolvedProviderAdapter, error) {
	if s == nil {
		return resolvedProviderAdapter{}, errors.New("nil service")
	}
	providerType := strings.ToLower(strings.TrimSpace(resolved.Provider.Type))
	modelName := strings.TrimSpace(resolved.WireModelName)
	if modelName == "" {
		modelName = strings.TrimSpace(resolved.ModelName)
	}
	if modelName == "" {
		modelName = strings.TrimSpace(resolved.ID)
	}

	switch providerType {
	case "openai", "anthropic", "google", "moonshot", "kimi_code", "chatglm", "deepseek", "qwen", "openrouter", "xai", "groq", "ollama", "openai_compatible":
	case DesktopModelSourceProviderType:
		s.mu.Lock()
		modelSource := s.desktopModelSource
		s.mu.Unlock()
		if modelSource == nil {
			return resolvedProviderAdapter{}, ErrNotConfigured
		}
		modelID := strings.TrimSpace(resolved.DesktopModelSourceModelID)
		if modelID == "" {
			modelID = strings.TrimSpace(resolved.ID)
		}
		if !isDesktopModelSourceModelID(modelID) {
			return resolvedProviderAdapter{}, fmt.Errorf("invalid desktop model source model %q", resolved.ID)
		}
		return resolvedProviderAdapter{Adapter: modelSource.ModelGateway(modelID), ProviderType: providerType, ModelName: modelID}, nil
	default:
		return resolvedProviderAdapter{}, fmt.Errorf("unsupported provider type %q", strings.TrimSpace(resolved.Provider.Type))
	}

	apiKey, available, err := resolveProviderCredential(ctx, resolved.Provider, s.resolveProviderKey, s.chatGPT)
	if err != nil {
		return resolvedProviderAdapter{}, fmt.Errorf("resolve provider key failed: %w", err)
	}
	if !available {
		return resolvedProviderAdapter{}, fmt.Errorf("%w: provider %q", errModelGatewayMissingKey, resolved.ProviderID)
	}
	adapter, err := newProviderAdapter(providerType, strings.TrimSpace(resolved.Provider.BaseURL), strings.TrimSpace(apiKey), resolved.Provider.StrictToolSchema)
	if err != nil {
		return resolvedProviderAdapter{}, fmt.Errorf("init provider adapter failed: %w", err)
	}
	configureChatGPTAdapter(adapter, resolved.Provider, s.chatGPT)
	configureResponsesContinuation(adapter, resolved.Provider)
	configureOpenAIConnections(adapter, resolved.Provider.ID, resolved.Provider.BaseURL, string(resolved.Provider.EffectiveAuthMethod())+":"+resolved.Provider.AccountID, s.openAIConnectionPool())
	if err := s.deepSeekFiles().configure(adapter, resolved.Provider.ID); err != nil {
		return resolvedProviderAdapter{}, err
	}
	return resolvedProviderAdapter{Adapter: adapter, ProviderType: providerType, ModelName: modelName}, nil
}

func (s *Service) initStructuredOutputProvider(resolved resolvedRunModel) (ModelGateway, string, error) {
	adapter, err := s.initResolvedProviderAdapter(resolved)
	if err != nil {
		return nil, "", err
	}
	responseFormat := "json_object"
	switch adapter.ProviderType {
	case "google", "openai_compatible", "moonshot", "kimi_code", "chatglm", "deepseek", "qwen", "openrouter", "xai", "groq", "ollama":
		responseFormat = ""
	}
	return adapter.Adapter, responseFormat, nil
}

// Optional endpoint authentication still uses a configured key for discovery
// and execution. Every execution route uses the same decision.
func resolveModelProviderKey(provider config.AIProvider, resolve func(string) (string, bool, error)) (string, bool, error) {
	optional := provider.KeyOptional()
	if resolve == nil {
		if optional {
			return "", true, nil
		}
		return "", false, errors.New("missing provider key resolver")
	}
	key, available, err := resolve(provider.ID)
	key = strings.TrimSpace(key)
	return key, optional || (available && key != ""), err
}

// One authentication decision serves Runtime, Desktop, discovery and execution.
func resolveProviderCredential(ctx context.Context, p config.AIProvider, resolve func(string) (string, bool, error), accountClient *chatgpt.Client) (string, bool, error) {
	if p.EffectiveAuthMethod() == config.AIAuthChatGPT {
		if err := p.ValidateAuthentication(); err != nil {
			return "", false, err
		}
		if accountClient == nil {
			return "", false, chatgpt.Failure("authorization_required")
		}
		token, err := accountClient.AccessToken(ctx, p.AccountID)
		return token, token != "" && err == nil, err
	}
	return resolveModelProviderKey(p, resolve)
}
func configureChatGPTAdapter(adapter ModelGateway, p config.AIProvider, client *chatgpt.Client) {
	if p.EffectiveAuthMethod() != config.AIAuthChatGPT {
		return
	}
	if gateway, ok := adapter.(*openAIProvider); ok {
		gateway.chatGPT = true
		gateway.measurementCredential = ""
		gateway.chatGPTToken = func(ctx context.Context) (string, error) { return client.AccessToken(ctx, p.AccountID) }
		gateway.chatGPTFailure = func(ctx context.Context, token string, err error) {
			client.ObserveRequestFailure(ctx, p.AccountID, token, err)
		}
		gateway.chatGPTWatch = func(ctx context.Context, stop func(error)) (func(), error) {
			return client.WatchSession(ctx, p.AccountID, stop)
		}
	}
}

func configureResponsesContinuation(adapter ModelGateway, p config.AIProvider) {
	if gateway, ok := adapter.(*openAIProvider); ok {
		gateway.responsesContinuation = p.EffectiveResponsesContinuation()
	}
}
