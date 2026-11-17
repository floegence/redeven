package ai

import (
	"context"
	"errors"
	"slices"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type mcpContentCatalog struct {
	Capabilities mcpContentCapabilities  `json:"capabilities"`
	Tools        []PluginFlowerMCPTool   `json:"tools"`
	Resources    []*mcp.Resource         `json:"resources"`
	Templates    []*mcp.ResourceTemplate `json:"templates"`
	Prompts      []*mcp.Prompt           `json:"prompts"`
}

// Negotiated server support alone does not mean the carrier can handle a
// protocol feature. Publish only the end-to-end product subset.
type mcpContentCapabilities struct {
	Tools                 bool `json:"tools"`
	Resources             bool `json:"resources"`
	Prompts               bool `json:"prompts"`
	Progress              bool `json:"progress"`
	CatalogNotifications  bool `json:"catalog_notifications"`
	ResourceSubscriptions bool `json:"resource_subscriptions"`
	Elicitation           bool `json:"elicitation"`
	Sampling              bool `json:"sampling"`
}

func discoverMCPToolViews(ctx context.Context, session *mcp.ClientSession, server mcpServerRecord, access *pluginflower.MCPAccess) ([]PluginFlowerMCPTool, error) {
	tools := []PluginFlowerMCPTool{}
	count := 0
	for tool, err := range discoveredMCPTools(ctx, session) {
		if err != nil {
			return nil, errors.New("MCP tool discovery failed")
		}
		count++
		if count > 128 {
			return nil, errors.New("MCP server exposes more than 128 tools")
		}
		record, err := discoveredMCPTool(tool)
		if err != nil {
			return nil, err
		}
		server.Tools = []mcpToolRecord{record}
		definition := mcpToolsForServers([]mcpServerRecord{server})[0]
		digest := pluginflower.Digest(record.Schema)
		if access == nil || access.ToolDigests[definition.Name] == digest {
			tools = append(tools, PluginFlowerMCPTool{ToolDef: definition, SchemaDigest: digest, Definition: &record})
		}
	}
	return tools, nil
}

func discoverMCPContentCatalog(ctx context.Context, session *mcp.ClientSession, server mcpServerRecord, selection MCPConnectionSelection) (mcpContentCatalog, error) {
	out := mcpContentCatalog{Tools: []PluginFlowerMCPTool{}, Resources: []*mcp.Resource{}, Templates: []*mcp.ResourceTemplate{}, Prompts: []*mcp.Prompt{}}
	var err error
	if selection.Tools {
		out.Tools, err = discoverMCPToolViews(ctx, session, server, selection.Access)
		if err != nil {
			return out, err
		}
	}
	capabilities := session.InitializeResult().Capabilities
	out.Capabilities = mcpContentCapabilities{Tools: selection.Tools && capabilities.Tools != nil, Resources: selection.Resources && capabilities.Resources != nil, Prompts: selection.Prompts && capabilities.Prompts != nil}
	if selection.Resources && capabilities.Resources != nil {
		for resource, err := range session.Resources(ctx, nil) {
			if err != nil || resource == nil || len(out.Resources) >= 512 {
				return out, errors.New("MCP resource catalog is unavailable or exceeds its limit")
			}
			out.Resources = append(out.Resources, resource)
		}
		for template, err := range session.ResourceTemplates(ctx, nil) {
			if err != nil || template == nil || len(out.Templates) >= 512 {
				return out, errors.New("MCP template catalog is unavailable or exceeds its limit")
			}
			out.Templates = append(out.Templates, template)
		}
	}
	if selection.Prompts && capabilities.Prompts != nil {
		for prompt, err := range session.Prompts(ctx, nil) {
			if err != nil || prompt == nil || len(out.Prompts) >= 512 {
				return out, errors.New("MCP prompt catalog is unavailable or exceeds its limit")
			}
			out.Prompts = append(out.Prompts, prompt)
		}
	}
	if access := selection.Access; access != nil {
		out.Resources = slices.DeleteFunc(out.Resources, func(r *mcp.Resource) bool { return !access.AllowsResource(r.URI) })
		out.Templates = slices.DeleteFunc(out.Templates, func(r *mcp.ResourceTemplate) bool {
			return !slices.ContainsFunc(access.ResourceTemplates, func(t pluginflower.MCPResourceTemplate) bool { return t.URI == r.URITemplate })
		})
		out.Prompts = slices.DeleteFunc(out.Prompts, func(p *mcp.Prompt) bool { return !slices.Contains(access.PromptNames, p.Name) })
	}
	return out, nil
}
