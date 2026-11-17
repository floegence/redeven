package ai

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/floegence/redeven/internal/pluginflower"
)

type pluginMCPCallInput struct {
	Slot      string         `json:"slot"`
	Tool      string         `json:"tool"`
	Arguments map[string]any `json:"arguments"`
}

// A direct call has no canonical approval interaction. Only an explicitly
// reviewed full-access binding may execute it; other modes use a conversation
// so the existing trusted approval surface owns the decision.
func pluginMCPCall(ctx context.Context, c pluginClientScope, in pluginMCPCallInput) (json.RawMessage, error) {
	binding, err := c.service.pluginFlower.Get(ctx, c.owner, c.bindingID)
	if err != nil {
		return nil, err
	}
	profile, err := pluginflower.DecodeProfile(binding.Profile)
	if err != nil {
		return nil, err
	}
	grants, err := pluginflower.DecodeGrants(binding.Grants, profile)
	if err != nil {
		return nil, err
	}
	if grants.PermissionType != "full_access" {
		return nil, errors.New("direct MCP calls require a reviewed full-access binding; use a conversation for tool approval")
	}
	authority, ok := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
	if !ok {
		return nil, pluginflower.ErrUnavailable
	}
	for _, grant := range grants.MCP {
		if grant.Slot != in.Slot || !grant.Tools || grant.Access.ToolDigests[in.Tool] == "" {
			continue
		}
		native, _ := ctx.Value(pluginNativeMCPKey{}).([]mcpServerRecord)
		run := &pluginFlowerRun{grants: pluginflower.Grants{MCP: []pluginflower.MCPSelection{grant}}, nativeMCP: native, authorize: func(ctx context.Context) error {
			return c.service.validatePluginFlowerResult(ctx, c.meta, c.owner, c.bindingID, authority.Source)
		}}
		return c.service.mcpManager.Call(context.WithValue(ctx, pluginMCPAuthorityKey{}, run), in.Tool, in.Arguments)
	}
	return nil, pluginflower.ErrUnavailable
}

type pluginMCPConnection struct {
	Slot      string `json:"slot"`
	Name      string `json:"name"`
	Tools     bool   `json:"tools"`
	Resources bool   `json:"resources"`
	Prompts   bool   `json:"prompts"`
	Available bool   `json:"available"`
}

func (c pluginClientScope) mcpSelections(ctx context.Context) ([]pluginflower.MCPSelection, error) {
	b, err := c.service.pluginFlower.Get(ctx, c.owner, c.bindingID)
	if err != nil {
		return nil, err
	}
	p, err := pluginflower.DecodeProfile(b.Profile)
	if err != nil {
		return nil, err
	}
	g, err := pluginflower.DecodeGrants(b.Grants, p)
	return g.MCP, err
}

func pluginMCPConnections(ctx context.Context, c pluginClientScope, _ pluginEmpty) ([]pluginMCPConnection, error) {
	selections, err := c.mcpSelections(ctx)
	if err != nil {
		return nil, err
	}
	out := []pluginMCPConnection{}
	for _, grant := range selections {
		record, err := c.service.mcpManager.selectedMCPServer(ctx, MCPConnectionSelection{ID: grant.ID, Revision: grant.Revision})
		out = append(out, pluginMCPConnection{Slot: grant.Slot, Name: record.Name, Tools: grant.Tools, Resources: grant.Resources, Prompts: grant.Prompts, Available: err == nil})
	}
	return out, nil
}

type pluginMCPContentInput struct {
	Slot    string            `json:"slot"`
	Request MCPContentRequest `json:"request"`
}

func pluginMCPContent(ctx context.Context, c pluginClientScope, in pluginMCPContentInput) (json.RawMessage, error) {
	selections, err := c.mcpSelections(ctx)
	if err != nil {
		return nil, err
	}
	authority, ok := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
	if !ok {
		return nil, pluginflower.ErrUnavailable
	}
	for _, grant := range selections {
		if grant.Slot != in.Slot {
			continue
		}
		return c.service.mcpManager.content(ctx, MCPConnectionSelection{ID: grant.ID, Revision: grant.Revision, Tools: grant.Tools, Resources: grant.Resources, Prompts: grant.Prompts, Access: &grant.Access}, in.Request, mcpSessionHooks{authorize: func(ctx context.Context) error {
			return c.service.validatePluginFlowerResult(ctx, c.meta, c.owner, c.bindingID, authority.Source)
		}})
	}
	return nil, pluginflower.ErrUnavailable
}
