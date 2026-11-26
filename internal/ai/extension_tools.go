package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"

	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/session"
)

func (r *run) extensionResources(ctx context.Context, tool string, args map[string]any) ([]fltools.ResourceRef, error) {
	in, e := decodeExtensionInput(tool, args)
	if e != nil {
		return nil, e
	}
	review := cloneAnyMap(args)
	if in.Action == "commit" {
		principal, ok := r.extensionPrincipal()
		if !ok || !principal.CanAdmin {
			return nil, errors.New("extension_management_unavailable")
		}
		status, e := r.host.extensionCall(ctx, principal, "extension_query", map[string]any{"action": "status", "operation_id": in.OperationID})
		if e != nil {
			return nil, e
		}
		if status["digest"] != in.Digest {
			return nil, errors.New("prepared_digest_changed")
		}
		review["source"] = status["source"]
		review["name"] = status["name"]
		available, _ := status["review"].(map[string]any)
		selected := map[string]any{}
		for _, k := range in.Components {
			item, ok := available[k]
			if !ok {
				return nil, errors.New("unknown_component")
			}
			selected[k] = item
		}
		review["selection"] = selected
	}
	if body, ok := review["body"].(string); ok {
		review["body_sha256"] = fmt.Sprintf("%x", sha256.Sum256([]byte(body)))
		runes := []rune(body)
		if len(runes) > 512 {
			review["body"] = string(runes[:512]) + "…"
		}
	}
	b, e := json.Marshal(review)
	if e != nil {
		return nil, e
	}
	return []fltools.ResourceRef{{Kind: "environment", Value: r.endpointID}, {Kind: "extension_request", Value: string(b)}}, nil
}

func isExtensionTool(n string) bool { return n == "extension_query" || n == "extension_change" }

func extensionToolDefinitions() []ToolDef {
	var defs []ToolDef
	for _, read := range []bool{true, false} {
		props := map[string]any{}
		actions := []string{}
		forms := []string{}
		for action, r := range extensionActions {
			if r.read != read {
				continue
			}
			actions = append(actions, action)
			form := action + "(" + strings.ReplaceAll(r.required, " ", ",")
			if r.optional != "" {
				form += "; optional: " + r.optional
			}
			forms = append(forms, form+")")
			for _, key := range strings.Fields(r.required + " " + r.optional) {
				var p any = map[string]any{"type": "string"}
				switch key {
				case "enabled":
					p = map[string]any{"type": "boolean"}
				case "revision":
					p = map[string]any{"type": "integer", "minimum": 1}
				case "components", "args":
					p = map[string]any{"type": "array", "items": map[string]any{"type": "string"}}
				}
				props[key] = p
			}
		}
		sort.Strings(actions)
		sort.Strings(forms)
		props["action"] = map[string]any{"type": "string", "enum": actions}
		d := ToolDef{Name: "extension_query", Source: "builtin", Namespace: "builtin.extensions", Priority: 100, Visibility: ToolVisibilitySharedReadonly, Capabilities: []ToolCapabilityClass{ToolCapabilityReadonlyLocal}, InputSchema: toolSchemaRaw(map[string]any{"type": "object", "properties": props, "required": []string{"action"}, "additionalProperties": false}), Description: "Inspect the current environment's Flower extensions without connecting. Kinds: plugin, skill, mcp. "}
		if !read {
			d.Name = "extension_change"
			d.Visibility = ToolVisibilityStandard
			d.Mutating = true
			d.RequiresApproval = true
			d.Capabilities = []ToolCapabilityClass{ToolCapabilityMutation, ToolCapabilityOpenWorld}
			d.Description = "Manage the current environment's Flower extensions for an explicit user request. Never pass secrets. Prepare from an absolute directory or GitHub repository; poll status, then commit only reviewed components. Skill import needs a full Git commit. Enabled MCP saves and checks connect and may launch a process. After uncertain effects query before retry. "
		}
		d.Description += strings.Join(forms, "; ")
		defs = append(defs, d)
	}
	return defs
}

func (r *run) extensionPrincipal() (*session.Meta, bool) {
	if r == nil || r.host.extensionCall == nil || r.host.resolveExtensionSession == nil || r.sessionMeta == nil || r.subagentDepth != 0 || r.noUserInteraction || r.isolatedAutomation || r.pluginFlower != nil || r.threadID == "" || r.threadID != r.host.authorityThreadID || r.toolTargetPolicy.requiresExplicitTarget() {
		return nil, false
	}
	bound := r.sessionMeta
	if bound.ChannelID == "local-ui" && (bound.LocalEntry == nil || bound.LocalEntry.Current == nil || !bound.LocalEntry.Current()) {
		return nil, false
	}
	live, ok := r.host.resolveExtensionSession(bound.ChannelID)
	if !ok || live == nil || live.ChannelID == "" || live.ChannelID != bound.ChannelID || live.EndpointID != r.endpointID || live.NamespacePublicID != bound.NamespacePublicID || live.UserPublicID != bound.UserPublicID || live.UserPublicID == "" || !live.CanRead {
		return nil, false
	}
	// Durable execution identity deliberately has no app or admin grant. Only
	// the originally admitted interactive Env App may use these capabilities.
	if !bound.CanRead || bound.EndpointID != r.endpointID || bound.FloeApp != "com.floegence.redeven.agent" || live.FloeApp != bound.FloeApp || bound.NamespacePublicID == "" || bound.SessionKind != live.SessionKind || bound.CodeSpaceID != live.CodeSpaceID {
		return nil, false
	}
	principal := *live
	principal.CanAdmin = live.CanAdmin && bound.CanAdmin
	principal.CanWrite = live.CanWrite && bound.CanWrite
	principal.CanExecute = live.CanExecute && bound.CanExecute
	return &principal, true
}

func (r *run) execExtension(ctx context.Context, tool string, args map[string]any) (any, error) {
	work, e := r.resolveFlowerWork(ctx)
	if e != nil {
		return nil, e
	}
	live, ok := r.extensionPrincipal()
	if work != nil || !ok {
		return nil, errors.New("extension_management_unavailable")
	}
	return r.host.extensionCall(ctx, live, tool, args)
}
