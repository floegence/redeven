package ai

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"strings"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/filesystemscope"
)

const automationAttemptRoot = "attempt"

// Resolve placement from durable ownership, never from a workflow or chat preference.
type automationWorkspace struct {
	run     *automation.Run
	attempt string
}

func workspaceForAutomationThread(ctx context.Context, store *automation.Store, thread string) (*automationWorkspace, automation.Owner, error) {
	if store == nil || thread == "" {
		return nil, automation.Owner{}, nil
	}
	owner, binding, err := store.AnyThread(ctx, thread)
	if errors.Is(err, automation.ErrNotFound) {
		return nil, owner, nil
	}
	if err != nil {
		return nil, owner, err
	}
	if binding.RunID == "" {
		return &automationWorkspace{}, owner, nil
	}
	r, err := store.Run(ctx, owner, binding.RunID)
	if err != nil {
		return nil, owner, err
	}
	if r.Directory == "" && r.Definition.Format != automation.FlowFormat {
		return &automationWorkspace{}, owner, nil
	} // already-admitted legacy work
	for _, a := range r.Attempts {
		if a.ID == binding.AttemptID {
			rel := filepath.Join("steps", a.NodeID, fmt.Sprintf("attempt-%d", a.Number))
			if !filepath.IsLocal(rel) || filepath.Join(r.Directory, rel) != a.Directory {
				break
			}
			return &automationWorkspace{&r, a.Directory}, owner, nil
		}
	}
	return nil, owner, ErrThreadWorkspaceUnavailable
}

func (r *run) bindAutomationWorkspace(ctx context.Context) error {
	w, owner, err := workspaceForAutomationThread(ctx, r.host.automation, r.threadID)
	if err != nil || w == nil {
		return err
	}
	principal, err := automation.OwnerFromSession(r.sessionMeta)
	if err != nil || owner != principal {
		return automation.ErrUnauthorized
	}
	cwd := r.workingDir
	var roots []filesystemscope.Root
	add := func(id, path string, write bool) {
		roots = append(roots, filesystemscope.Root{ID: id, Label: id, PathAbs: path, Permissions: filesystemscope.PermissionSet{Read: true, Write: write}})
	}
	if w.run == nil {
		add("scratch", cwd, true)
	} else {
		if _, _, err = r.host.automation.WorkspaceScope(*w.run); err != nil {
			return err
		}
		root, err := filepath.EvalSymlinks(w.run.Directory)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(w.run.Directory, w.attempt)
		if err != nil {
			return err
		}
		cwd = filepath.Join(root, rel)
		add(automationAttemptRoot, cwd, true)
		for _, name := range []string{"inputs", "shared", "outputs"} {
			add(name, filepath.Join(root, name), name != "inputs")
		}
		// Recovery can inspect retained attempts without granting them as write targets.
		add("steps", filepath.Join(root, "steps"), false)
	}
	scope, err := filesystemscope.NewIsolatedRegistry(cwd, roots)
	if err != nil {
		return err
	}
	r.isolatedAutomation, r.workingDir, r.projectDir, r.scope = true, cwd, "", scope
	r.allowSubagentDelegate = false
	r.toolTargetPolicy = normalizeToolTargetPolicy(ToolTargetPolicy{Mode: ToolTargetModeLocalRuntime})
	return nil
}

// Only host tools that respect the scoped filesystem or have no ambient local
// effects belong here. Workflow MCP capabilities still require their own grant.
func isolatedAutomationTool(name string) bool {
	switch name {
	case "file_read", "file_read_many", "path_find", "file_search", "file_write", "file_apply_patch", "image_read", "file_present", "attachment_materialize", "web_search", "web_search_pages", "web_fetch", "skill_use", "tool_output_read", "tool_output_search", "user_ask", "goal_manage":
		return true
	}
	return strings.HasPrefix(name, "automation_") || strings.HasPrefix(name, "mcp_")
}
