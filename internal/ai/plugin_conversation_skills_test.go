package ai

import (
	"os"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
)

func TestPluginSkillDependenciesRequireTheCurrentRoleBinding(t *testing.T) {
	root := t.TempDir()
	path := writeSkillReadFixture(t, root, "Board work", "Use the board connection.")
	if err := os.WriteFile(path, []byte("---\nname: complete-context\ndescription: Board work\ndependencies:\n  mcp_servers:\n    - name: board\n      transport: http\n      url: https://board.example.com/mcp\n---\nUse the board connection."), 0600); err != nil {
		t.Fatal(err)
	}
	manager, err := openMCPManager(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	manager.servers = []mcpServerRecord{{MCPServerInput: MCPServerInput{ID: "board", Revision: 1, Name: "Board", Transport: "http", URL: "https://board.example.com/mcp", Enabled: true}, CheckedAt: 1}}
	skills := newSkillManager(root, root)
	skills.userHome = root
	skills.mcpManager = manager
	role := &pluginFlowerRun{grants: pluginflower.Grants{Skills: []string{"complete-context"}}}
	r := newRun(runOptions{AgentHomeDir: root, WorkingDir: root, SkillManager: skills, MCPManager: manager})
	r.pluginFlower = role
	ctx := contextWithToolAuthorizationSnapshot(t.Context(), PermissionSnapshot{SnapshotID: "skill-test", PermissionType: FlowerPermissionApprovalRequired})
	if _, _, err := r.activateSkill(ctx, "complete-context"); err == nil {
		t.Fatal("global connection was mistaken for a role grant")
	}
	role.grants.MCP = []pluginflower.MCPSelection{{Slot: "device", ID: "board", Revision: 1, Resources: true, Access: pluginflower.MCPAccess{ResourceURIs: []string{"board://status"}}}}
	if _, _, err := r.activateSkill(ctx, "complete-context"); err != nil {
		t.Fatal(err)
	}
	manager.servers[0].Revision++
	if _, _, err := r.activateSkill(ctx, "complete-context"); err == nil {
		t.Fatal("stale connection granted skill dependency")
	}
}
