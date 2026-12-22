package ai

import (
	"errors"
	"slices"

	"github.com/floegence/redeven/internal/flowerwork"
	"github.com/floegence/redeven/internal/projects"
)

type projectRoleMCPScope struct {
	connections map[string]int64
	plugins     map[string]int64
}

func (scope *projectRoleMCPScope) allows(server mcpServerRecord) bool {
	if scope == nil || !server.Enabled {
		return false
	}
	if server.pluginID != "" {
		revision, ok := scope.plugins[server.pluginID]
		return ok && revision == server.Revision
	}
	revision, ok := scope.connections[server.ID]
	return ok && revision == server.Revision
}

func projectRoleAllowsSkill(profile flowerwork.Profile, meta SkillMeta) bool {
	if meta.PluginID != "" {
		revision, found := profile.PluginRevisions[meta.PluginID]
		return found && meta.PluginEnabled && revision == meta.PluginRevision
	}
	return profile.AllowsSkill(meta.Name, flowerWorkProfiles) && slices.Contains(profile.SkillIDs, skillID(meta.Scope, meta.Path))
}

func (m *mcpManager) forProjectRole(binding projects.ThreadBinding) *mcpManager {
	if m == nil {
		return nil
	}
	scope := &projectRoleMCPScope{connections: make(map[string]int64, len(binding.RoleMCP)), plugins: make(map[string]int64, len(binding.RolePlugins))}
	for _, connection := range binding.RoleMCP {
		scope.connections[connection.ID] = connection.Revision
	}
	for _, plugin := range binding.RolePlugins {
		scope.plugins[plugin.ID] = plugin.Revision
	}
	return &mcpManager{
		path:             m.path,
		resolveWorkspace: m.resolveWorkspace,
		oauth:            m.oauth,
		plugins:          m.plugins,
		pluginSecrets:    m.pluginSecrets,
		projectBase:      m,
		projectRoleScope: scope,
	}
}

func (s *Service) projectRoleExtensionManagers(binding projects.ThreadBinding) (*skillManager, *mcpManager, error) {
	skills, err := s.skills()
	if err != nil {
		return nil, nil, err
	}
	if s.mcpManager == nil {
		return nil, nil, errors.New("project role MCP authority is unavailable")
	}
	return skills, s.mcpManager.forProjectRole(binding), nil
}
