package ai

import (
	"context"
	"encoding/json"
	"errors"
	"iter"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/mutation"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	uritemplate "github.com/yosida95/uritemplate/v3"
)

// MCPConnectionSelection is stored only after trusted host configuration. A
// profile may request a slot, but cannot grant itself a connection or revision.
type MCPConnectionSelection struct {
	ID        string                  `json:"id"`
	Revision  int64                   `json:"revision"`
	Tools     bool                    `json:"tools"`
	Resources bool                    `json:"resources"`
	Prompts   bool                    `json:"prompts"`
	Access    *pluginflower.MCPAccess `json:"access,omitempty"`
}

type MCPContentRequest struct {
	Operation  string              `json:"operation"`
	Cursor     string              `json:"cursor,omitempty"`
	URI        string              `json:"uri,omitempty"`
	Template   string              `json:"template,omitempty"`
	Name       string              `json:"name,omitempty"`
	Arguments  map[string]string   `json:"arguments,omitempty"`
	Completion *mcp.CompleteParams `json:"completion,omitempty"`
}

// Hooks belong to one trusted caller and one selected connection. They never
// use a global browser target or let an MCP server choose a business owner.
type mcpSessionHooks struct {
	authorize       func(context.Context) error
	elicit          func(context.Context, *mcp.ElicitRequest) (*mcp.ElicitResult, error)
	progress        func(context.Context, *mcp.ProgressNotificationClientRequest)
	listChanged     func(string)
	resourceUpdated func(context.Context, *mcp.ResourceUpdatedNotificationRequest)
}

func discoveredMCPTools(ctx context.Context, session *mcp.ClientSession) iter.Seq2[*mcp.Tool, error] {
	return func(yield func(*mcp.Tool, error) bool) {
		initialized := session.InitializeResult()
		if initialized == nil || initialized.Capabilities.Tools == nil {
			return
		}
		for tool, err := range session.Tools(ctx, nil) {
			if !yield(tool, err) {
				return
			}
		}
	}
}

func (m *mcpManager) selectedMCPServer(ctx context.Context, selection MCPConnectionSelection) (mcpServerRecord, error) {
	if m == nil || selection.ID == "" || selection.Revision <= 0 {
		return mcpServerRecord{}, errMCPConflict
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	for _, record := range m.scopedServersLocked(ctx) {
		if record.ID == selection.ID && record.Revision == selection.Revision && record.Enabled && record.CheckedAt > 0 {
			return record, nil
		}
	}
	return mcpServerRecord{}, errMCPConflict
}

func (m *mcpManager) connectSelectedMCP(ctx context.Context, selection MCPConnectionSelection, hooks mcpSessionHooks) (*mcp.ClientSession, func(), error) {
	noop := func() {}
	if hooks.authorize == nil {
		return nil, noop, errors.New("MCP connection authority is unavailable")
	}
	if err := hooks.authorize(ctx); err != nil {
		return nil, noop, err
	}
	selected, err := m.selectedMCPServer(ctx, selection)
	if err != nil {
		return nil, noop, err
	}
	config, err := m.resolveMCPInput(selected)
	if err != nil {
		return nil, noop, err
	}
	release := noop
	if selected.pluginID != "" {
		in, releasePlugin, err := m.plugins.Acquire(selected.pluginID, selected.Revision, selected.componentKey)
		if err != nil {
			return nil, noop, err
		}
		release = releasePlugin
		config, err = m.pluginMCPInput(in, selected.componentKey)
		if err != nil {
			release()
			return nil, noop, err
		}
	}
	authorize := func(ctx context.Context) error {
		if err := hooks.authorize(ctx); err != nil {
			return err
		}
		_, err := m.selectedMCPServer(ctx, selection)
		return err
	}
	options := &mcp.ClientOptions{Capabilities: &mcp.ClientCapabilities{}}
	if hooks.elicit != nil {
		options.ElicitationHandler = func(ctx context.Context, request *mcp.ElicitRequest) (*mcp.ElicitResult, error) {
			if err := authorize(ctx); err != nil {
				return nil, err
			}
			result, err := hooks.elicit(ctx, request)
			if err != nil {
				return nil, err
			}
			if err := authorize(ctx); err != nil {
				return nil, err
			}
			return result, nil
		}
	}
	if hooks.progress != nil {
		options.ProgressNotificationHandler = func(ctx context.Context, request *mcp.ProgressNotificationClientRequest) {
			if authorize(ctx) == nil {
				hooks.progress(ctx, request)
			}
		}
	}
	if hooks.resourceUpdated != nil {
		options.ResourceUpdatedHandler = func(ctx context.Context, request *mcp.ResourceUpdatedNotificationRequest) {
			if authorize(ctx) == nil {
				hooks.resourceUpdated(ctx, request)
			}
		}
	}
	if hooks.listChanged != nil {
		options.ToolListChangedHandler = func(ctx context.Context, _ *mcp.ToolListChangedRequest) {
			if authorize(ctx) == nil && selection.Tools {
				hooks.listChanged("tools")
			}
		}
		options.PromptListChangedHandler = func(ctx context.Context, _ *mcp.PromptListChangedRequest) {
			if authorize(ctx) == nil && selection.Prompts {
				hooks.listChanged("prompts")
			}
		}
		options.ResourceListChangedHandler = func(ctx context.Context, _ *mcp.ResourceListChangedRequest) {
			if authorize(ctx) == nil && selection.Resources {
				hooks.listChanged("resources")
			}
		}
	}
	var session *mcp.ClientSession
	if selected.nativeConnect != nil {
		session, err = selected.nativeConnect(ctx, options)
	} else {
		session, err = connectMCP(ctx, config, options)
	}
	if err != nil {
		release()
		if outcome, explicit := mutation.Explicit(err); explicit {
			return nil, noop, &mutation.Error{Outcome: outcome, Err: errors.New("MCP connection outcome is unknown")}
		}
		return nil, noop, errors.New("MCP connection failed before content access")
	}
	close := func() { _ = session.Close(); release() }
	if _, err := m.selectedMCPServer(ctx, selection); err != nil {
		close()
		return nil, noop, err
	}
	if err := hooks.authorize(ctx); err != nil {
		close()
		return nil, noop, err
	}
	return session, close, nil
}

func expandMCPResourceTemplate(input MCPContentRequest, selection MCPConnectionSelection) (MCPContentRequest, error) {
	if input.Template == "" {
		return input, nil
	}
	if input.Operation != "resources/read" || input.URI != "" || len(input.Template) > 8192 || len(input.Arguments) > 64 {
		return input, errors.New("invalid MCP resource template request")
	}
	if !selection.Resources || selection.Access != nil && !slices.ContainsFunc(selection.Access.ResourceTemplates, func(t pluginflower.MCPResourceTemplate) bool { return t.URI == input.Template }) {
		return input, errors.New("MCP resource template is outside the selected scope")
	}
	template, err := uritemplate.New(input.Template)
	if err != nil {
		return input, err
	}
	values := uritemplate.Values{}
	for name, value := range input.Arguments {
		if !slices.Contains(template.Varnames(), name) || len(value) > 32768 || !utf8.ValidString(value) {
			return input, errors.New("invalid MCP template parameter")
		}
		values[name] = uritemplate.String(value)
	}
	for _, name := range template.Varnames() {
		if _, ok := values[name]; !ok {
			return input, errors.New("MCP template parameter is required: " + name)
		}
	}
	input.URI, err = template.Expand(values)
	input.Template = ""
	input.Arguments = nil
	return input, err
}

func validateMCPContentRequest(input MCPContentRequest, selection MCPConnectionSelection) error {
	valid := func(value string, limit int) bool {
		return len(value) <= limit && utf8.ValidString(value) && !strings.ContainsFunc(value, unicode.IsControl)
	}
	if !valid(input.Cursor, 8192) || !valid(input.URI, 8192) || !valid(input.Name, 128) || len(input.Arguments) > 64 {
		return errors.New("invalid MCP content request")
	}
	for name, value := range input.Arguments {
		if !valid(name, 128) || len(value) > 32768 || !utf8.ValidString(value) {
			return errors.New("invalid MCP prompt arguments")
		}
	}
	if input.Completion != nil {
		if len(input.Completion.Meta) > 0 {
			return errors.New("MCP completion metadata is host-owned")
		}
		if context := input.Completion.Context; context != nil {
			if len(context.Arguments) > 64 {
				return errors.New("invalid MCP completion context")
			}
			for name, value := range context.Arguments {
				if !valid(name, 128) || len(value) > 32768 || !utf8.ValidString(value) {
					return errors.New("invalid MCP completion context")
				}
			}
		}
		ref := input.Completion.Ref
		if ref == nil || !valid(input.Completion.Argument.Name, 128) || !valid(input.Completion.Argument.Value, 8192) {
			return errors.New("invalid MCP completion")
		}
		if ref.Type == "ref/prompt" && (!selection.Prompts || ref.Name == "" || ref.URI != "" || !valid(ref.Name, 128)) || ref.Type == "ref/resource" && (!selection.Resources || ref.URI == "" || ref.Name != "" || !valid(ref.URI, 8192)) || ref.Type != "ref/prompt" && ref.Type != "ref/resource" {
			return errors.New("MCP completion is not authorized")
		}
	}
	switch input.Operation {
	case "catalog/read":
		if input.URI != "" || input.Name != "" || input.Cursor != "" || len(input.Arguments) > 0 || input.Completion != nil {
			return errors.New("invalid MCP catalog request")
		}
	case "tools/list":
		if !selection.Tools || input.URI != "" || input.Name != "" || input.Cursor != "" || len(input.Arguments) > 0 || input.Completion != nil {
			return errors.New("MCP tool catalog is not authorized")
		}
	case "resources/list", "resources/templates/list":
		if !selection.Resources || input.URI != "" || input.Name != "" || len(input.Arguments) > 0 || input.Completion != nil {
			return errors.New("MCP resource catalog is not authorized")
		}
	case "resources/read":
		if !selection.Resources || input.URI == "" || input.Cursor != "" || input.Name != "" || len(input.Arguments) > 0 || input.Completion != nil {
			return errors.New("MCP resource read is not authorized")
		}
	case "prompts/list":
		if !selection.Prompts || input.URI != "" || input.Name != "" || len(input.Arguments) > 0 || input.Completion != nil {
			return errors.New("MCP prompt catalog is not authorized")
		}
	case "prompts/get":
		if !selection.Prompts || input.Name == "" || input.Cursor != "" || input.URI != "" || input.Completion != nil {
			return errors.New("MCP prompt selection is not authorized")
		}
	case "completion/complete":
		if input.Completion == nil || input.Cursor != "" || input.URI != "" || input.Name != "" || len(input.Arguments) > 0 {
			return errors.New("invalid MCP completion")
		}
	default:
		return errors.New("unsupported MCP content operation")
	}
	if access := selection.Access; access != nil {
		switch input.Operation {
		case "resources/read":
			if !access.AllowsResource(input.URI) {
				return errors.New("MCP resource is outside the selected scope")
			}
		case "prompts/get":
			if !slices.Contains(access.PromptNames, input.Name) {
				return errors.New("MCP prompt is not selected")
			}
		case "completion/complete":
			ref := input.Completion.Ref
			if ref.Type == "ref/prompt" && !slices.Contains(access.PromptNames, ref.Name) || ref.Type == "ref/resource" && !slices.ContainsFunc(access.ResourceTemplates, func(t pluginflower.MCPResourceTemplate) bool { return t.URI == ref.URI }) {
				return errors.New("MCP completion is outside the selected scope")
			}
		}
	}
	return nil
}

// Content uses the same connection registry and credential owner as tools.
// Prompts remain explicit user selections; reading one never sends a model turn.
func (m *mcpManager) content(ctx context.Context, selection MCPConnectionSelection, input MCPContentRequest, hooks mcpSessionHooks) (json.RawMessage, error) {
	var err error
	input, err = expandMCPResourceTemplate(input, selection)
	if err != nil {
		return nil, err
	}
	if err := validateMCPContentRequest(input, selection); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	session, close, err := m.connectSelectedMCP(ctx, selection, hooks)
	if err != nil {
		return nil, err
	}
	defer close()
	initialized := session.InitializeResult()
	if initialized == nil {
		return nil, errors.New("MCP initialization is unavailable")
	}
	capabilities := initialized.Capabilities
	var result any
	switch input.Operation {
	case "catalog/read":
		server, e := m.selectedMCPServer(ctx, selection)
		if e != nil {
			return nil, e
		}
		result, err = discoverMCPContentCatalog(ctx, session, server, selection)
	case "tools/list":
		server, e := m.selectedMCPServer(ctx, selection)
		if e != nil {
			return nil, e
		}
		tools, e := discoverMCPToolViews(ctx, session, server, selection.Access)
		if e != nil {
			return nil, e
		}
		result = struct {
			Tools []PluginFlowerMCPTool `json:"tools"`
		}{tools}
	case "resources/list":
		if capabilities.Resources == nil {
			result = map[string]any{"resources": []any{}, "capability_available": false}
			break
		}
		result, err = session.ListResources(ctx, &mcp.ListResourcesParams{Cursor: input.Cursor})
	case "resources/templates/list":
		if capabilities.Resources == nil {
			result = map[string]any{"resourceTemplates": []any{}, "capability_available": false}
			break
		}
		result, err = session.ListResourceTemplates(ctx, &mcp.ListResourceTemplatesParams{Cursor: input.Cursor})
	case "resources/read":
		if capabilities.Resources == nil {
			return nil, errors.New("MCP server does not support resources")
		}
		result, err = session.ReadResource(ctx, &mcp.ReadResourceParams{URI: input.URI})
	case "prompts/list":
		if capabilities.Prompts == nil {
			result = map[string]any{"prompts": []any{}, "capability_available": false}
			break
		}
		result, err = session.ListPrompts(ctx, &mcp.ListPromptsParams{Cursor: input.Cursor})
	case "prompts/get":
		if capabilities.Prompts == nil {
			return nil, errors.New("MCP server does not support prompts")
		}
		result, err = session.GetPrompt(ctx, &mcp.GetPromptParams{Name: input.Name, Arguments: input.Arguments})
	case "completion/complete":
		if capabilities.Completions == nil {
			return nil, errors.New("MCP server does not support completion")
		}
		result, err = session.Complete(ctx, input.Completion)
	}
	if err != nil {
		return nil, errors.New("MCP content request failed")
	}
	if err := hooks.authorize(ctx); err != nil {
		return nil, err
	}
	if _, err := m.selectedMCPServer(ctx, selection); err != nil {
		return nil, err
	}
	if access := selection.Access; access != nil {
		switch value := result.(type) {
		case *mcp.ListResourcesResult:
			value.Resources = slices.DeleteFunc(value.Resources, func(r *mcp.Resource) bool { return r == nil || !access.AllowsResource(r.URI) })
		case *mcp.ListResourceTemplatesResult:
			value.ResourceTemplates = slices.DeleteFunc(value.ResourceTemplates, func(r *mcp.ResourceTemplate) bool {
				return r == nil || !slices.ContainsFunc(access.ResourceTemplates, func(t pluginflower.MCPResourceTemplate) bool { return t.URI == r.URITemplate })
			})
		case *mcp.ListPromptsResult:
			value.Prompts = slices.DeleteFunc(value.Prompts, func(p *mcp.Prompt) bool { return p == nil || !slices.Contains(access.PromptNames, p.Name) })
		case *mcp.ReadResourceResult:
			for _, content := range value.Contents {
				if content == nil || !access.AllowsResource(content.URI) {
					return nil, errors.New("MCP returned a resource outside the selected scope")
				}
			}
		case *mcp.GetPromptResult:
			for _, message := range value.Messages {
				if message == nil {
					return nil, errors.New("MCP returned an invalid prompt message")
				}
				switch content := message.Content.(type) {
				case *mcp.EmbeddedResource:
					if content.Resource == nil || !access.AllowsResource(content.Resource.URI) {
						return nil, errors.New("MCP prompt includes a resource outside the selected scope")
					}
				case *mcp.ResourceLink:
					if !access.AllowsResource(content.URI) {
						return nil, errors.New("MCP prompt links a resource outside the selected scope")
					}
				}
			}
		}
	}
	if templates, ok := result.(*mcp.ListResourceTemplatesResult); ok {
		type descriptor struct {
			*mcp.ResourceTemplate
			Parameters []string `json:"parameters"`
		}
		items := []descriptor{}
		for _, item := range templates.ResourceTemplates {
			if item == nil {
				return nil, errors.New("invalid MCP resource template")
			}
			template, err := uritemplate.New(item.URITemplate)
			if err != nil {
				return nil, err
			}
			items = append(items, descriptor{item, template.Varnames()})
		}
		result = struct {
			ResourceTemplates []descriptor `json:"resourceTemplates"`
			NextCursor        string       `json:"nextCursor,omitempty"`
		}{items, templates.NextCursor}
	}
	data, err := json.Marshal(result)
	if err != nil {
		return nil, errors.New("MCP content could not be encoded")
	}
	if len(data) > 1<<20 {
		return nil, errors.New("MCP content exceeds the read limit")
	}
	return data, nil
}
