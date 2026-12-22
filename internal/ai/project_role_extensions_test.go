package ai

import (
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/ai/agentplugins"
	"github.com/floegence/redeven/internal/flowerwork"
	"github.com/floegence/redeven/internal/projects"
)

func TestProjectRoleExtensionsUseExactEffectiveComponent(t *testing.T) {
	root := t.TempDir()
	plugins, err := agentplugins.Open(root)
	if err != nil {
		t.Fatal(err)
	}
	defer plugins.Close()
	first := pluginFixture(t, plugins, map[string]any{})
	second := pluginFixture(t, plugins, map[string]any{})
	mgr := newSkillManager(root, root)
	mgr.userHome = t.TempDir()
	mgr.plugins = plugins
	mgr.Reload()
	profile := flowerWorkProfile("project.role")
	profile.PluginRevisions = map[string]int64{first.ID: first.Revision}
	work := &flowerwork.Resolved{Profile: profile, Binding: flowerwork.Binding{Kind: "project.role"}}
	selected := func(meta SkillMeta) bool { return projectRoleAllowsSkill(profile, meta) }
	visible := scopedFlowerSkills(mgr.List("full_access"), work)
	if len(visible) != 1 || visible[0].PluginID != first.ID {
		t.Fatalf("visible skills: %+v", visible)
	}
	if activation, _, err := mgr.activateSelected(t.Context(), visible[0].Name, "full_access", false, selected); err != nil || !strings.Contains(activation.Content, "Review the current changes") {
		t.Fatal(activation, err)
	}
	if _, _, err := mgr.activateSelected(t.Context(), "review-tools@"+second.ID+"/review", "full_access", false, selected); err == nil {
		t.Fatal("foreign plugin skill activated")
	}
	profile.PluginRevisions[first.ID]++
	if _, _, err := mgr.activateSelected(t.Context(), visible[0].Name, "full_access", false, selected); err == nil {
		t.Fatal("stale plugin revision activated")
	}
	profile.SkillIDs = []string{"user:/repo/selected"}
	if !selected(SkillMeta{Scope: "user", Path: "/repo/selected", Name: "review"}) || selected(SkillMeta{Scope: "user", Path: "/repo/other", Name: "review"}) {
		t.Fatal("ordinary skill selection followed name instead of source")
	}
}

func TestProjectRoleMCPRejectsRevokedAndForeignTools(t *testing.T) {
	base, err := openMCPManager(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	tools := []mcpToolRecord{{Name: "review", Schema: []byte(`{"type":"object"}`)}}
	for _, id := range []string{"selected", "other"} {
		base.servers = append(base.servers, mcpServerRecord{MCPServerInput: MCPServerInput{ID: id, Revision: 2, Enabled: true}, Tools: tools, CheckedAt: 1})
	}
	scoped := base.forProjectRole(projects.ThreadBinding{RoleMCP: []projects.MCPConnectionRef{{ID: "selected", Revision: 2}}})
	names := scoped.Tools()
	if len(names) != 1 || names[0].Namespace != "selected" {
		t.Fatal(names)
	}
	if _, err := scoped.Call(t.Context(), mcpToolName(base.servers[1], tools[0]), nil); err == nil {
		t.Fatal("foreign MCP dispatched")
	}
	base.servers[0].Revision++
	if len(scoped.Tools()) != 0 || scoped.HasDependency(SkillMCPDependency{Name: "selected"}) {
		t.Fatal("stale server remained selectable")
	}
	if _, err := scoped.Call(t.Context(), names[0].Name, nil); err == nil {
		t.Fatal("revoked MCP dispatched")
	}
	server := base.servers[0]
	server.pluginID = "plugin"
	server.Revision = 2
	if scoped.projectRoleScope.allows(server) {
		t.Fatal("standalone connection selected plugin-owned MCP")
	}
	withPlugin := base.forProjectRole(projects.ThreadBinding{RolePlugins: []projects.AgentPluginRef{{ID: "plugin", Revision: 2}}})
	if !withPlugin.projectRoleScope.allows(server) {
		t.Fatal("pinned plugin MCP missing")
	}
	server.Enabled = false
	if withPlugin.projectRoleScope.allows(server) {
		t.Fatal("disabled MCP exposed")
	}
}
