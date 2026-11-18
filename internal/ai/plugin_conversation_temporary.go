package ai

import (
	"cmp"
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/mutation"
)

// The view owns the optional previous exchanges and drops them when the chat
// ends. The synchronous execute lease owns the call, including cancellation.
// Each invocation has an isolated Floret memory store and no product workspace.
type temporaryChatInput struct {
	Text    string `json:"text"`
	History []struct {
		User      string `json:"user"`
		Assistant string `json:"assistant"`
	} `json:"history,omitempty"`
}
type temporaryChatReply struct {
	Text string `json:"text"`
}

func temporaryReply(ctx context.Context, c pluginClientScope, in temporaryChatInput) (temporaryChatReply, error) {
	var empty temporaryChatReply
	if err := requireRWX(c.meta); err != nil {
		return empty, err
	}
	if len(in.History) > 32 || strings.TrimSpace(in.Text) == "" {
		return empty, pluginflower.ErrInvalid
	}
	total := len(in.Text)
	for _, exchange := range in.History {
		if strings.TrimSpace(exchange.User) == "" || strings.TrimSpace(exchange.Assistant) == "" {
			return empty, pluginflower.ErrInvalid
		}
		total += len(exchange.User) + len(exchange.Assistant)
	}
	if total > 128<<10 {
		return empty, pluginflower.ErrInvalid
	}
	s := c.service
	s.activationMu.Lock()
	ready := s.activated && !s.serviceClosed
	s.activationMu.Unlock()
	if !ready {
		return empty, pluginflower.ErrUnavailable
	}
	b, err := s.pluginFlower.Get(ctx, c.owner, c.bindingID)
	if err != nil {
		return empty, err
	}
	profile, err := pluginflower.DecodeProfile(b.Profile)
	if err != nil {
		return empty, err
	}
	grants, err := pluginflower.DecodeGrants(b.Grants, profile)
	if err != nil {
		return empty, err
	}
	// Text-only operation: profiles that require connected resources must
	// use the regular agent rather than silently dropping a requirement.
	for _, slot := range profile.MCPSlots {
		if slot.Required {
			return empty, pluginflower.ErrInvalid
		}
	}
	prefs, err := s.pluginFlower.ConversationPreferences(ctx, c.owner, c.bindingID)
	if err != nil {
		return empty, err
	}
	s.mu.Lock()
	cfg := s.cfg
	s.mu.Unlock()
	resolver := &run{sessionMeta: c.meta, platformHTTPTransport: s.platformHTTPTransport}
	model, err := s.resolveRunModel(ctx, cfg, "", cmp.Or(prefs.ModelID, grants.ModelID), resolver)
	if err != nil {
		return empty, err
	}
	var provider resolvedProviderAdapter
	if model.Provider.Type == platformGatewayProviderType {
		resolved, err := resolver.resolveModelGatewayForModel(model.ID, model.ProviderID, true)
		if err != nil {
			return empty, err
		}
		provider = resolvedProviderAdapter{Adapter: resolved.adapterOverride, ModelName: resolved.modelName, ProviderType: resolved.providerType}
	} else {
		provider, err = s.initResolvedProviderAdapter(model)
		if err != nil {
			return empty, err
		}
	}
	reasoning, defaultSelection := modelReasoningDefaultsFromCapability(model.Capability)
	selection, err := resolveEffectiveReasoning(reasoning, config.AIReasoningSelection{}, prefs.ReasoningByModel[model.ID], defaultSelection)
	if err != nil {
		return empty, err
	}
	a := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
	gateway := newFloretProviderAdapter(provider.Adapter, provider.ProviderType, provider.ModelName, ProviderControls{ReasoningCapability: reasoning}, TurnBudgets{}, providerWebSearchModeDisabled, withFloretRequestAdmission(func(request context.Context, _ flprovider.Request) (context.Context, func(), error) {
		if err := ctx.Err(); err != nil {
			return nil, nil, err
		}
		if err := s.validatePluginFlowerResult(ctx, c.meta, c.owner, c.bindingID, a.Source); err != nil {
			return nil, nil, err
		}
		bound, cancel := context.WithCancel(request)
		stop := context.AfterFunc(ctx, cancel)
		return bound, func() { stop(); cancel() }, nil
	}))
	gateway.identity, err = redevenFloretGatewayIdentity(model.ProviderID, provider.ProviderType, model.Provider.BaseURL, provider.ModelName, gateway.stateCompatibilityRoute(), model.Provider.EffectiveAuthMethod(), model.Provider.AccountID)
	if err != nil {
		return empty, err
	}
	if model.Capability.OutputControl != "" {
		gateway.outputControl = flprovider.OutputControl(model.Capability.OutputControl)
	}
	policy := floretModelContextPolicy(model.Capability.MaxContextTokens, 4096, model.Capability.MaxOutputTokens)
	agent, err := flruntime.NewAgent(redevenFloretAgentConfig(cmp.Or(strings.TrimSpace(profile.Instructions), "Reply to the user's message."), policy, selection.Effective), gateway, flruntime.WithAgentUserInput(false), flruntime.WithAgentProviderRetryPolicy(flruntime.ProviderRetryPolicy{Disabled: true}), flruntime.WithAgentProviderRequestTimeoutPolicy(s.providerRequestTimeoutPolicy))
	if err != nil {
		return empty, err
	}
	input := flruntime.UserInput{Text: in.Text}
	if len(in.History) > 0 {
		// Caller-supplied prior exchanges are user data, not canonical assistant
		// messages or instructions from the host.
		history, err := json.Marshal(in.History)
		if err != nil {
			return empty, err
		}
		input.Text = "Previous exchanges supplied by the application (JSON):\n" + string(history) + "\n\nCurrent message:\n" + in.Text
	}
	return runTemporaryChat(ctx, agent, input)
}

func runTemporaryChat(ctx context.Context, agent *flruntime.Agent, input flruntime.UserInput) (temporaryChatReply, error) {
	var empty temporaryChatReply
	host, err := flruntime.Open(ctx, flruntime.Options{Storage: storage.Memory()})
	if err != nil {
		return empty, err
	}
	defer host.Shutdown(context.Background())
	threads, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) { return agent, nil }))
	if err != nil {
		return empty, err
	}
	thread, err := threads.Create(ctx, flruntime.CreateThreadInput{RequestKey: "create"})
	if err != nil {
		return empty, err
	}
	turn, err := threads.Send(ctx, flruntime.SendInput{ThreadID: thread.ThreadID, RequestKey: "reply", Input: input})
	if err != nil {
		return empty, err
	}
	result, err := threads.(flruntime.ThreadWaiter).WaitThreads(ctx, flruntime.WaitThreadsInput{ThreadIDs: []identity.ThreadID{thread.ThreadID}, Timeout: time.Hour})
	if err != nil {
		return empty, mutation.Unknown(err)
	}
	if result.Reason != flruntime.ThreadWaitCompleted {
		return empty, mutation.Unknown(pluginflower.ErrUnavailable)
	}
	view, err := threads.View(ctx, thread.ThreadID)
	if err != nil {
		return empty, mutation.Unknown(err)
	}
	if view.LastOutcome != nil && *view.LastOutcome == flruntime.TurnOutcomeCompleted {
		var text strings.Builder
		for _, item := range view.Items {
			if item.Kind == flruntime.ThreadItemAssistant && item.TurnID == turn.TurnID {
				text.WriteString(item.Text)
			}
		}
		if strings.TrimSpace(text.String()) != "" && text.Len() <= 128<<10 {
			return temporaryChatReply{Text: text.String()}, nil
		}
	}
	return empty, mutation.Unknown(pluginflower.ErrUnavailable)
}
