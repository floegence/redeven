package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

// Configuration requests belong exclusively to the authenticated host settings
// surface. They are deliberately absent from the plugin client operation table.
// The installation is only a selector; the authenticated user/environment and
// durable binding jointly establish ownership.
type PluginFlowerConfigurationScope struct {
	Installation   string `json:"app_instance_id"`
	BindingID      string `json:"binding_id"`
	ConversationID string `json:"conversation_id,omitempty"`
}

type AppFlowerConfiguration struct {
	SharedThreads        []sharedThreadReview                 `json:"shared_threads,omitempty"`
	Preferences          pluginflower.ConversationPreferences `json:"conversation_preferences"`
	CanManageConnections bool                                 `json:"can_manage_connections"`
	Revision             int64                                `json:"revision"`
	Profile              pluginflower.Profile                 `json:"profile"`
	Grants               pluginflower.Grants                  `json:"grants"`
	Conversation         *ThreadView                          `json:"conversation,omitempty"`
	Models               *ModelsResponse                      `json:"models"`
	Skills               []SkillCatalogEntry                  `json:"skills"`
	MCP                  []MCPServerView                      `json:"mcp"`
	MCPTools             []PluginFlowerMCPTool                `json:"mcp_tools"`
}

type PluginFlowerMCPTool struct {
	Definition *mcpToolRecord `json:"definition,omitempty"`
	ToolDef
	SchemaDigest string `json:"schema_digest"`
}

type PluginFlowerConfigurationPatch struct {
	PreferenceRevision *int64 `json:"preference_revision,omitempty"`
	PluginFlowerConfigurationScope
	Revision             int64                        `json:"revision"`
	ConversationRevision *int64                       `json:"conversation_revision,omitempty"`
	Area                 string                       `json:"area"`
	ModelID              *string                      `json:"model_id,omitempty"`
	HostTools            *[]string                    `json:"host_tools,omitempty"`
	Skills               *[]string                    `json:"skills,omitempty"`
	MCP                  *[]pluginflower.MCPSelection `json:"mcp,omitempty"`
	PermissionType       *string                      `json:"permission_type,omitempty"`
}

type PluginFlowerMCPConfigurationRequest struct {
	PluginFlowerConfigurationScope
	ConnectionID string            `json:"connection_id"`
	Revision     int64             `json:"revision"`
	Input        MCPContentRequest `json:"input"`
}

func (s *Service) ReadPluginFlowerMCPConfiguration(ctx context.Context, meta *session.Meta, request PluginFlowerMCPConfigurationRequest) (json.RawMessage, error) {
	ctx, binding, err := s.pluginConfigurationContext(ctx, meta, request.PluginFlowerConfigurationScope)
	if err != nil {
		return nil, err
	}
	profile, err := pluginflower.DecodeProfile(binding.Profile)
	if err != nil {
		return nil, err
	}
	if len(profile.MCPSlots) == 0 {
		return nil, pluginflower.ErrUnavailable
	}
	if strings.HasPrefix(request.ConnectionID, "native_") {
		s.mu.Lock()
		host, ok := s.pluginFlowerHost.(PluginFlowerMCPHost)
		s.mu.Unlock()
		if !ok {
			return nil, pluginflower.ErrUnavailable
		}
		ctx = context.WithValue(ctx, pluginMCPInspectionKey{}, pluginMCPInspection{binding.Owner, binding.ID, binding.Revision})
		return host.InspectMCP(ctx, meta, request)
	}
	return s.mcpManager.content(ctx, MCPConnectionSelection{ID: request.ConnectionID, Revision: request.Revision, Tools: true, Resources: true, Prompts: true}, request.Input, mcpSessionHooks{authorize: func(ctx context.Context) error {
		_, current, err := s.pluginConfigurationContext(ctx, meta, request.PluginFlowerConfigurationScope)
		if err != nil {
			return err
		}
		if current.Revision != binding.Revision {
			return pluginflower.ErrConflict
		}
		return nil
	}})
}

func (s *Service) pluginConfigurationContext(ctx context.Context, meta *session.Meta, scope PluginFlowerConfigurationScope) (context.Context, pluginflower.Binding, error) {
	if err := requireRWX(meta); err != nil {
		return ctx, pluginflower.Binding{}, err
	}
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: scope.Installation}
	ctx, binding, err := s.pluginConversationContext(ctx, meta, owner, scope.BindingID)
	if err == nil && binding.Lifecycle != "active" {
		err = pluginflower.ErrUnavailable
	}
	return ctx, binding, err
}

func (s *Service) GetPluginFlowerConfiguration(ctx context.Context, meta *session.Meta, scope PluginFlowerConfigurationScope) (AppFlowerConfiguration, error) {
	if s.temporaryParent == nil && strings.HasPrefix(scope.ConversationID, "pft_") {
		child, release, err := s.temporaryDialog(ctx, meta, scope)
		if err != nil {
			return AppFlowerConfiguration{}, err
		}
		defer release()
		return child.GetPluginFlowerConfiguration(ctx, meta, scope)
	}
	var out AppFlowerConfiguration
	ctx, binding, err := s.pluginConfigurationContext(ctx, meta, scope)
	if err != nil {
		return out, err
	}
	out.CanManageConnections = meta.CanAdmin
	out.Revision = binding.Revision
	out.Profile, err = pluginflower.DecodeProfile(binding.Profile)
	if err != nil {
		return out, err
	}
	out.Preferences, err = s.pluginFlower.ConversationPreferences(ctx, binding.Owner, binding.ID)
	if err != nil {
		return out, err
	}
	out.Grants, err = pluginflower.DecodeGrants(binding.Grants, out.Profile)
	if err != nil {
		return out, err
	}
	for _, grant := range out.Grants.SelectedThreads {
		if grant.Namespace != meta.NamespacePublicID || grant.Fingerprint != binding.Fingerprint || s.temporaryParent != nil {
			continue
		}
		view, err := s.selectedThreadView(ctx, meta, binding, grant)
		if errors.Is(err, pluginflower.ErrUnavailable) {
			continue
		}
		if err != nil {
			return out, err
		}
		out.SharedThreads = append(out.SharedThreads, sharedThreadReview{grant.ID, view.Title, grant.Access})
	}
	out.Grants.SelectedThreads = nil
	if scope.ConversationID != "" {
		conversation, err := s.pluginFlower.Conversation(ctx, binding.Owner, binding.ID, scope.ConversationID)
		if err != nil {
			return out, err
		}
		out.Conversation, err = s.GetThreadSummary(ctx, meta, conversation.ThreadID)
		if err != nil {
			return out, err
		}
	}
	out.Models, err = s.ListModelsForSession(ctx, meta)
	if err != nil {
		return out, err
	}
	catalog, err := s.ListSkillsCatalog()
	if err != nil {
		return out, err
	}
	nativeRecords := nativeMCPRecords(binding, out.Profile, out.Grants)
	out.Skills = []SkillCatalogEntry{}
	for _, skill := range catalog.Skills {
		if skill.Enabled && skill.Effective {
			skill.DependencyState = "ok"
			if pluginSkillDependencies(ctx, s.mcpManager, nativeRecords, out.Grants.MCP, skill.Dependencies) != nil {
				skill.DependencyState = "degraded"
			}
			out.Skills = append(out.Skills, skill)
		}
	}
	mcp, err := s.ListMCPServers()
	if err != nil {
		return out, err
	}
	out.MCP = append(mcp.Servers, nativeMCPDescriptors(binding, out.Profile)...)
	out.MCPTools = []PluginFlowerMCPTool{}
	for _, tool := range s.mcpManager.Tools() {
		out.MCPTools = append(out.MCPTools, PluginFlowerMCPTool{ToolDef: tool, SchemaDigest: pluginflower.Digest(tool.InputSchema)})
	}
	return out, nil
}

// UpdatePluginFlowerConfiguration commits exactly one settings area. Updating a
// role's configuration never changes ordinary Flower defaults or MCP credentials.
func (s *Service) UpdatePluginFlowerConfiguration(ctx context.Context, meta *session.Meta, patch PluginFlowerConfigurationPatch) (PluginFlowerBinding, error) {
	if s.temporaryParent == nil && strings.HasPrefix(patch.ConversationID, "pft_") {
		child, release, err := s.temporaryDialog(ctx, meta, patch.PluginFlowerConfigurationScope)
		if err != nil {
			return PluginFlowerBinding{}, err
		}
		defer release()
		return child.UpdatePluginFlowerConfiguration(ctx, meta, patch)
	}
	ctx, binding, err := s.pluginConfigurationContext(ctx, meta, patch.PluginFlowerConfigurationScope)
	if err != nil {
		return PluginFlowerBinding{}, err
	}
	unlock, err := s.pluginFlower.Lock(ctx, binding.Owner, binding.ID)
	if err != nil {
		return PluginFlowerBinding{}, err
	}
	defer unlock()
	binding, err = s.pluginFlower.Get(ctx, binding.Owner, binding.ID)
	if err != nil {
		return PluginFlowerBinding{}, err
	}
	if binding.Lifecycle != "active" || binding.Revision != patch.Revision {
		return PluginFlowerBinding{}, pluginflower.ErrConflict
	}
	profile, err := pluginflower.DecodeProfile(binding.Profile)
	if err != nil {
		return PluginFlowerBinding{}, err
	}
	grants, err := pluginflower.DecodeGrants(binding.Grants, profile)
	if err != nil {
		return PluginFlowerBinding{}, err
	}
	fields := 0
	for _, present := range []bool{patch.ModelID != nil, patch.HostTools != nil, patch.Skills != nil, patch.MCP != nil, patch.PermissionType != nil} {
		if present {
			fields++
		}
	}
	if fields != 1 {
		return PluginFlowerBinding{}, pluginflower.ErrInvalid
	}
	var conversation pluginflower.Conversation
	if patch.ConversationID != "" {
		if patch.ConversationRevision == nil {
			return PluginFlowerBinding{}, pluginflower.ErrInvalid
		}
		conversation, err = s.pluginFlower.Conversation(ctx, binding.Owner, binding.ID, patch.ConversationID)
		if err != nil || conversation.Lifecycle != "active" {
			return PluginFlowerBinding{}, pluginflower.ErrUnavailable
		}
	}
	switch {
	case patch.Area == "models" && patch.ModelID != nil:
		if err := s.validateConversationPreferenceModel(ctx, meta, *patch.ModelID); err != nil {
			return PluginFlowerBinding{}, err
		}
		if conversation.ID != "" {
			if err := s.setThreadModel(ctx, meta, conversation.ThreadID, *patch.ModelID, patch.ConversationRevision); err != nil {
				return PluginFlowerBinding{}, err
			}
			return s.pluginFlowerBindingView(binding)
		}
		preferences, err := s.pluginFlower.ConversationPreferences(ctx, binding.Owner, binding.ID)
		if err != nil {
			return PluginFlowerBinding{}, err
		}
		if patch.PreferenceRevision == nil {
			return PluginFlowerBinding{}, pluginflower.ErrInvalid
		}
		preferences.ModelID = *patch.ModelID
		if _, err := s.pluginFlower.SaveConversationPreferences(ctx, binding.Owner, binding.ID, *patch.PreferenceRevision, preferences); err != nil {
			return PluginFlowerBinding{}, err
		}
		return s.pluginFlowerBindingView(binding)
	case (patch.Area == "tools" || patch.Area == "computer") && patch.HostTools != nil:
		grants.HostTools = slices.Clone(*patch.HostTools)
	case patch.Area == "skills" && patch.Skills != nil:
		catalog, err := s.ListSkillsCatalog()
		if err != nil {
			return PluginFlowerBinding{}, err
		}
		for _, name := range *patch.Skills {
			if !slices.ContainsFunc(catalog.Skills, func(skill SkillCatalogEntry) bool { return skill.Name == name && skill.Enabled && skill.Effective }) {
				return PluginFlowerBinding{}, pluginflower.ErrUnavailable
			}
		}
		grants.Skills = slices.Clone(*patch.Skills)
	case patch.Area == "mcp" && patch.MCP != nil:
		grants.MCP = slices.Clone(*patch.MCP)
		for index := range grants.MCP {
			selected := &grants.MCP[index]
			selected.NativeTools = nil
			if strings.HasPrefix(selected.ID, "native_") {
				if !slices.ContainsFunc(profile.MCPComponents, func(component pluginflower.MCPComponent) bool {
					return component.Slot == selected.Slot && nativeMCPID(binding, component) == selected.ID && selected.Revision == 1
				}) {
					return PluginFlowerBinding{}, pluginflower.ErrUnavailable
				}
				data, err := s.ReadPluginFlowerMCPConfiguration(ctx, meta, PluginFlowerMCPConfigurationRequest{PluginFlowerConfigurationScope: patch.PluginFlowerConfigurationScope, ConnectionID: selected.ID, Revision: selected.Revision, Input: MCPContentRequest{Operation: "tools/list"}})
				if err != nil {
					return PluginFlowerBinding{}, err
				}
				var catalog struct {
					Tools []PluginFlowerMCPTool `json:"tools"`
				}
				if json.Unmarshal(data, &catalog) != nil {
					return PluginFlowerBinding{}, pluginflower.ErrInvalid
				}
				for name, digest := range selected.Access.ToolDigests {
					found := false
					for _, tool := range catalog.Tools {
						if tool.Name == name && tool.SchemaDigest == digest && tool.Definition != nil {
							d := tool.Definition
							selected.NativeTools = append(selected.NativeTools, pluginflower.MCPSelectedTool{Name: d.Name, Description: d.Description, Schema: d.Schema, OutputSchema: d.OutputSchema})
							found = true
							break
						}
					}
					if !found {
						return PluginFlowerBinding{}, pluginflower.ErrConflict
					}
				}
				slices.SortFunc(selected.NativeTools, func(a, b pluginflower.MCPSelectedTool) int { return strings.Compare(a.Name, b.Name) })
				continue
			}
			if _, err := s.mcpManager.selectedMCPServer(ctx, MCPConnectionSelection{ID: selected.ID, Revision: selected.Revision}); err != nil {
				return PluginFlowerBinding{}, err
			}
			tools := s.mcpManager.Tools()
			for name, digest := range selected.Access.ToolDigests {
				if !slices.ContainsFunc(tools, func(tool ToolDef) bool {
					return tool.Namespace == selected.ID && tool.Name == name && pluginflower.Digest(tool.InputSchema) == digest
				}) {
					return PluginFlowerBinding{}, pluginflower.ErrConflict
				}
			}
		}
	case patch.Area == "permissions" && patch.PermissionType != nil:
		if mode, err := parsePermissionType(*patch.PermissionType); err != nil || mode == FlowerPermissionWorkspace {
			return PluginFlowerBinding{}, pluginflower.ErrInvalid
		}
		if conversation.ID != "" {
			if err := s.setThreadPermissionType(ctx, meta, conversation.ThreadID, *patch.PermissionType, patch.ConversationRevision); err != nil {
				return PluginFlowerBinding{}, err
			}
			return s.pluginFlowerBindingView(binding)
		}
		grants.PermissionType = *patch.PermissionType
	default:
		return PluginFlowerBinding{}, pluginflower.ErrInvalid
	}
	raw, err := json.Marshal(grants)
	if err != nil {
		return PluginFlowerBinding{}, err
	}
	if _, err := pluginflower.DecodeGrants(raw, profile); err != nil {
		return PluginFlowerBinding{}, err
	}
	binding, err = s.pluginFlower.SetGrants(ctx, binding.Owner, binding.ID, binding.Revision, raw)
	if err != nil {
		return PluginFlowerBinding{}, err
	}
	s.closePluginConversationObservers(binding.ID)
	if err := s.RevalidatePluginFlowerExecutions(ctx, binding.Owner.Installation); err != nil {
		return PluginFlowerBinding{}, err
	}
	return s.pluginFlowerBindingView(binding)
}
