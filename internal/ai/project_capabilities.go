package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/floegence/redeven/internal/flowerwork"
	"github.com/floegence/redeven/internal/projects"
)

type workerCapability struct {
	Key        string   `json:"key"`
	Kind       string   `json:"kind"`
	Name       string   `json:"name"`
	Plugin     string   `json:"plugin,omitempty"`
	Revision   int64    `json:"revision,omitempty"`
	Operations []string `json:"operations,omitempty"`
	skill      *SkillMeta
	server     *mcpServerRecord
}

func capabilityKey(kind string, values ...any) string {
	data, _ := json.Marshal(values)
	return fmt.Sprintf("%s:%x", kind, sha256.Sum256(data))
}

func skillCapabilityKey(meta SkillMeta, body string) string {
	return capabilityKey("skill", meta.Scope, meta.Path, meta.Name, meta.PluginID, meta.PluginRevision, body)
}

func (runner *run) workerCapabilities(ctx context.Context, binding projects.ThreadBinding) ([]workerCapability, error) {
	var manifest []workerCapability
	if binding.Archived || binding.Disabled || binding.Delivery || len(runner.toolAllowlist) > 0 {
		return nil, nil
	}
	if len(binding.RoleSkills)+len(binding.RolePlugins) > 0 {
		profile := flowerWorkProfile("project.role")
		profile.SkillIDs = binding.RoleSkills
		profile.PluginRevisions = map[string]int64{}
		for _, ref := range binding.RolePlugins {
			profile.PluginRevisions[ref.ID] = ref.Revision
		}
		manager := runner.ensureSkillManager()
		catalog, err := manager.modelContextCatalog(ctx, permissionTypeString(FlowerPermissionFullAccess))
		if err != nil {
			return nil, err
		}
		for _, meta := range scopedFlowerSkills(catalog, &flowerwork.Resolved{Binding: flowerwork.Binding{Kind: "project.role"}, Profile: profile}) {
			manager.mu.Lock()
			current, body, err := manager.skillContentLocked(meta)
			manager.mu.Unlock()
			if err != nil || current.Name != meta.Name {
				continue
			}
			manifest = append(manifest, workerCapability{Key: skillCapabilityKey(meta, body), Kind: "skill", Name: meta.Name, Plugin: meta.PluginName, Revision: meta.PluginRevision, skill: &meta})
		}
	}
	manager := runner.mcpManager
	if manager != nil && manager.projectRoleScope != nil && len(binding.RoleMCP)+len(binding.RolePlugins) > 0 {
		manager.mu.RLock()
		servers := manager.allServersLocked()
		manager.mu.RUnlock()
		scope := manager.forProjectRole(binding).projectRoleScope
		for _, server := range servers {
			if !scope.allows(server) || len(server.Tools) == 0 {
				continue
			}
			entry := workerCapability{Key: capabilityKey("mcp", server.ID, server.pluginID, server.Revision, server.Tools), Kind: "mcp", Name: server.Name, Revision: server.Revision, Plugin: server.pluginID, server: &server}
			for _, tool := range server.Tools {
				entry.Operations = append(entry.Operations, tool.Name)
			}
			manifest = append(manifest, entry)
		}
	}
	slices.SortFunc(manifest, func(left, right workerCapability) int { return strings.Compare(left.Key, right.Key) })
	return manifest, nil
}

func (runner *run) selectWorkerCapabilities(ctx context.Context, binding projects.ThreadBinding, keys []string) ([]workerCapability, error) {
	manifest, err := runner.workerCapabilities(ctx, binding)
	if err != nil {
		return nil, err
	}
	selected := slices.DeleteFunc(manifest, func(entry workerCapability) bool { return !slices.Contains(keys, entry.Key) })
	if len(selected) != len(keys) {
		return nil, ErrProjectThreadScope
	}
	return selected, nil
}
