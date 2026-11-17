package ai

import (
	"context"
	"fmt"

	"github.com/floegence/redeven/internal/pluginflower"
)

// Skill dependency names resolve by exact server identity or an explicitly
// reviewed role slot. Display names and globally configured connections do not
// confer access. This is a metadata check; it never opens a protocol session.
func pluginSkillDependencies(ctx context.Context, manager *mcpManager, native []mcpServerRecord, selections []pluginflower.MCPSelection, dependencies []SkillMCPDependency) error {
	ctx = context.WithValue(ctx, pluginNativeMCPKey{}, native)
	for _, dependency := range dependencies {
		matched := ""
		for _, selection := range selections {
			if dependency.Name == "" || dependency.Name != selection.ID && dependency.Name != selection.Slot {
				continue
			}
			if matched != "" && matched != selection.ID {
				return fmt.Errorf("ambiguous MCP skill dependency: %s", dependency.Name)
			}
			record, err := manager.selectedMCPServer(ctx, MCPConnectionSelection{ID: selection.ID, Revision: selection.Revision})
			if err != nil || dependency.Transport != "" && dependency.Transport != record.Transport || dependency.Command != "" && dependency.Command != record.Command || dependency.URL != "" && dependency.URL != record.URL {
				continue
			}
			available := selection.Resources && (len(selection.Access.ResourceURIs) > 0 || len(selection.Access.ResourceTemplates) > 0) || selection.Prompts && len(selection.Access.PromptNames) > 0
			if selection.Tools {
				for _, tool := range mcpToolsForServers([]mcpServerRecord{record}) {
					if selection.Access.ToolDigests[tool.Name] == pluginflower.Digest(tool.InputSchema) {
						available = true
					}
				}
			}
			if available {
				matched = record.ID
			}
		}
		if matched == "" {
			return fmt.Errorf("MCP skill dependency is not available in this role: %s", dependency.Name)
		}
	}
	return nil
}

type skillDependencyCheckKey struct{}
type skillDependencyCheck func(context.Context, []SkillMCPDependency) error

func (p *pluginFlowerRun) skillDependencies(ctx context.Context, manager *mcpManager, dependencies []SkillMCPDependency) error {
	return pluginSkillDependencies(ctx, manager, p.nativeMCP, p.grants.MCP, dependencies)
}
