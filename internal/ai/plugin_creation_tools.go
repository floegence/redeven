package ai

import (
	"context"
	"errors"

	"github.com/floegence/redeven/internal/session"
)

func builtInPluginAuthorToolDefinitions() []ToolDef {
	defs := []ToolDef{}
	add := func(name, description string, properties map[string]any, required []string, mutating bool) {
		visibility := ToolVisibilitySharedReadonly
		capabilities := []ToolCapabilityClass{ToolCapabilityReadonlyLocal}
		if mutating {
			visibility = ToolVisibilityStandard
			capabilities = []ToolCapabilityClass{ToolCapabilityMutation}
		}
		if name == "plugin_author_build" {
			capabilities = append(capabilities, ToolCapabilityShell, ToolCapabilityOpenWorld)
		}
		defs = append(defs, ToolDef{Name: name, Description: description, InputSchema: toolSchemaRaw(map[string]any{"type": "object", "properties": properties, "required": required, "additionalProperties": false}), Mutating: mutating, RequiresApproval: mutating, Visibility: visibility, Capabilities: capabilities, Source: "builtin", Namespace: "builtin.plugin_author", Priority: 100})
	}
	text := map[string]any{"type": "string", "minLength": 1, "maxLength": 120}
	identifier := map[string]any{"type": "string", "minLength": 1}
	add("plugin_author_get_status", "Read this draft's source, builds, version-bound documentation catalog and exact preview capability inspection. Distinguishes undeclared methods, missing grants and policy blockers. Unavailable inspection is unknown, not empty grants; no work is dispatched. Optional binding_id and method filter preview details only.", map[string]any{"binding_id": identifier, "method": identifier}, []string{}, false)
	add("plugin_author_read_guide", "Read a catalog guide. The agent-conversation overview covers Flower recipes; use its sdk section for the published SDK reference or pass a listed method for its exact declaration and permissions. Reading grants no authority.", map[string]any{"document_id": text, "method": text, "section": map[string]any{"type": "string", "enum": []string{"overview", "sdk", "methods"}}}, []string{"document_id"}, false)
	add("plugin_author_rename", "Set this creation project's title from the user's naming intent. Read plugin_author_get_status for project.revision first. Keep source plugin.display_name aligned through ordinary source edits and rebuild; this tool does not change installed package bytes or identity.", map[string]any{"title": map[string]any{"type": "string", "minLength": 1, "maxLength": 120}, "revision": map[string]any{"type": "integer", "minimum": 1}}, []string{"title", "revision"}, true)
	add("plugin_author_initialize", "Initialize this draft's empty managed source using a short lowercase slug and the released platform template. Publication identity is generated; inspect status first.", map[string]any{"slug": map[string]any{"type": "string", "minLength": 1, "maxLength": 80, "pattern": "^[a-z0-9]+(?:-[a-z0-9]+)*$"}, "display_name": text, "template": map[string]any{"type": "string", "enum": []string{"web", "data", "files", "monitor", "worker"}}}, []string{"slug", "display_name", "template"}, true)
	add("plugin_author_build", "Run this project's declared author pipeline under the current execution approval. Returns actual stages, an immutable artifact and ready_for_install from platform inspection. Resolve a failed installation_check before handoff; session_required means the artifact is retained and installation review awaits workspace reconnection, so do not rebuild for it. Never installs or grants permissions. Failed builds retain the last usable artifact.", map[string]any{}, []string{}, true)
	add("plugin_author_capture", "Capture and verify an already-built package from the declared project output without running commands. Returns an immutable artifact; does not claim business tests ran.", map[string]any{}, []string{}, true)
	return defs
}
func (r *run) execPluginAuthorTool(ctx context.Context, meta *session.Meta, name string, args map[string]any) (any, error) {
	if r.host.pluginCreation == nil {
		return nil, errors.New("plugin authoring is unavailable")
	}
	operation := ""
	switch name {
	case "plugin_author_get_status":
		operation = "status"
	case "plugin_author_read_guide":
		operation = "read_guide"
	case "plugin_author_initialize":
		operation = "initialize"
	case "plugin_author_rename":
		operation = "rename"
	case "plugin_author_build":
		operation = "build"
	case "plugin_author_capture":
		operation = "capture"
	default:
		return nil, errors.New("unknown plugin author operation")
	}
	if operation != "initialize" && operation != "rename" && operation != "status" && operation != "read_guide" && len(args) != 0 {
		return nil, errors.New("unexpected plugin author arguments")
	}
	return r.host.pluginCreation.AuthorOperation(ctx, meta, r.host.authorityThreadID, operation, args)
}

const pluginAuthoringSkillName = "redeven-plugin-authoring"
