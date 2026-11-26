package ai

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/url"
	"slices"
	"sort"
	"strings"

	"github.com/floegence/redeven/internal/ai/agentplugins"
	"github.com/floegence/redeven/internal/session"
)

const ExtensionProtocol = "flower.extensions.v1"

var errExtensionUnconfirmed = errors.New("extension_operation_failed_check_state")

// The same allowlist drives the model schema and request admission. No secret or
// host authority fields belong to this protocol.
type extensionAction struct {
	read               bool
	required, optional string
}

var extensionActions = map[string]extensionAction{
	"list":               {true, "kind", ""},
	"status":             {true, "operation_id", ""},
	"skill_read":         {true, "name", ""},
	"prepare":            {false, "request_id", "directory repository ref path id revision"},
	"catalog_fetch":      {false, "source_id", ""},
	"plugin_set_enabled": {false, "id revision enabled", "component"},
	"commit":             {false, "operation_id digest enabled components", ""},
	"skill_create":       {false, "name description body", ""},
	"skill_edit":         {false, "name digest body", ""},
	"skill_import":       {false, "repository ref path", ""},
	"mcp_save":           {false, "transport enabled", "id revision name url command args"},
	"mcp_check":          {false, "id revision", ""},
}

type extensionInput struct {
	Action      string   `json:"action"`
	Kind        string   `json:"kind"`
	Name        string   `json:"name"`
	ID          string   `json:"id"`
	Revision    int64    `json:"revision"`
	OperationID string   `json:"operation_id"`
	RequestID   string   `json:"request_id"`
	Digest      string   `json:"digest"`
	Enabled     bool     `json:"enabled"`
	Components  []string `json:"components"`
	Component   string   `json:"component"`
	SourceID    string   `json:"source_id"`
	Directory   string   `json:"directory"`
	Repository  string   `json:"repository"`
	Ref         string   `json:"ref"`
	Path        string   `json:"path"`
	Description string   `json:"description"`
	Body        string   `json:"body"`
	Transport   string   `json:"transport"`
	URL         string   `json:"url"`
	Command     string   `json:"command"`
	Args        []string `json:"args"`
}

func decodeExtensionInput(tool string, args map[string]any) (in extensionInput, err error) {
	raw, err := json.Marshal(args)
	if err != nil || len(raw) > 96<<10 || json.Unmarshal(raw, &in) != nil {
		return in, errors.New("invalid_extension_input")
	}
	rule, ok := extensionActions[in.Action]
	if !ok || (tool != "extension_query" && tool != "extension_change") || rule.read != (tool == "extension_query") {
		return in, errors.New("invalid_extension_action")
	}
	allowed := strings.Fields("action " + rule.required + " " + rule.optional)
	for k, v := range args {
		if !slices.Contains(allowed, k) || v == nil {
			return in, errors.New("invalid_extension_field")
		}
	}
	for _, k := range strings.Fields(rule.required) {
		if _, ok := args[k]; !ok {
			return in, errors.New("missing_extension_field: " + k)
		}
	}
	_, hasID := args["id"]
	_, hasRevision := args["revision"]
	if hasID != hasRevision || hasID && (strings.TrimSpace(in.ID) == "" || in.Revision <= 0) {
		return in, errors.New("id_and_revision_required_together")
	}
	if _, ok := args["component"]; ok && strings.TrimSpace(in.Component) == "" {
		return in, errors.New("empty_component_selector")
	}
	if in.Action == "prepare" && ((in.Directory == "") == (in.Repository == "") || in.Directory != "" && (in.Path != "" || in.Ref != "")) {
		return in, errors.New("exactly_one_plugin_source_required")
	}
	return in, nil
}

// ExtensionOperation is an authenticated projection over existing environment managers.
func (s *Service) ExtensionOperation(ctx context.Context, meta *session.Meta, tool string, args map[string]any) (result map[string]any, err error) {
	if meta == nil || !meta.CanRead || meta.EndpointID == "" || meta.UserPublicID == "" || meta.NamespacePublicID == "" {
		return nil, errors.New("read_permission_required")
	}
	in, e := decodeExtensionInput(tool, args)
	if e != nil {
		return nil, e
	}
	if !extensionActions[in.Action].read || in.Action == "status" || in.Action == "skill_read" {
		if e := pluginAdmin(meta); e != nil {
			return nil, e
		}
	}
	if e := ctx.Err(); e != nil {
		return nil, e
	}
	// Manager errors may include subprocess output, private paths, endpoint
	// values or other diagnostics intended only for trusted settings surfaces.
	defer func() {
		if err == nil {
			return
		}
		if se, ok := AsSkillError(err); ok && se.Code() != ErrCodeAISkillsInternal {
			err = errors.New(se.Code())
			return
		}
		if errors.Is(err, errMCPConflict) {
			err = agentplugins.ErrConflict
			return
		}
		switch err.Error() {
		case "configuration_changed", "plugin_in_use", "source_path_denied", "skill_content_changed", "not_a_managed_manual_skill", "invalid_skill_identity", "process_permission_required", "credential_reconfiguration_requires_settings", "component_managed_by_owner", "kind_must_be_plugin_skill_or_mcp", "exact_github_commit_and_path_required", "invalid_mcp_connection", "source_commit_mismatch":
			return
		}
		err = errExtensionUnconfirmed
	}()
	out := map[string]any{"schema": ExtensionProtocol, "target": meta.EndpointID, "action": in.Action}
	switch in.Action {
	case "list":
		rows := []map[string]any{}
		switch in.Kind {
		case "plugin":
			v, e := s.ListAgentPlugins(meta)
			if e != nil {
				return nil, e
			}
			for _, i := range v.Items {
				rows = append(rows, extensionInstall(i.Install))
			}
			sources := []map[string]any{}
			for _, src := range v.Sources {
				sources = append(sources, map[string]any{"id": src.ID, "name": src.Name})
			}
			out["sources"] = sources
		case "skill":
			v, e := s.ListSkillsCatalog()
			if e != nil {
				return nil, e
			}
			for _, i := range v.Skills {
				rows = append(rows, map[string]any{"id": i.ID, "name": i.Name, "enabled": i.Enabled, "effective": i.Effective, "scope": i.Scope, "plugin_id": i.PluginID})
			}
		case "mcp":
			v, e := s.ListMCPServers()
			if e != nil {
				return nil, e
			}
			for _, i := range v.Servers {
				rows = append(rows, extensionServer(i))
			}
		default:
			return nil, errors.New("kind_must_be_plugin_skill_or_mcp")
		}
		out["items"] = rows
	case "catalog_fetch":
		v, e := s.AgentPluginCatalog(ctx, meta, in.SourceID)
		if e != nil {
			return nil, e
		}
		out["entries"] = v.Plugins
	case "plugin_set_enabled":
		i, e := s.ChangeAgentPlugin(meta, agentplugins.Change{ID: in.ID, Revision: in.Revision, Enabled: &in.Enabled, Component: in.Component})
		if e != nil {
			return nil, e
		}
		out["installation"] = extensionInstall(i)
	case "prepare", "status":
		var op agentplugins.Operation
		var err error
		if in.Action == "status" {
			op, err = s.AgentPluginOperation(meta, in.OperationID)
		} else {
			src := agentplugins.Source{Type: "github", Directory: in.Directory, Repository: in.Repository, Ref: in.Ref, Path: in.Path}
			if src.Directory != "" {
				src.Type = "local"
			}
			op, err = s.PrepareAgentPlugin(ctx, meta, agentplugins.PrepareRequest{RequestID: in.RequestID, Source: src, InstallID: in.ID, Revision: in.Revision})
		}
		if err != nil {
			return nil, err
		}
		out["operation_id"] = op.ID
		out["status"] = op.Status
		out["digest"] = op.Digest
		out["source"] = op.Source
		out["install_id"] = op.InstallID
		out["expected_revision"] = op.ExpectedRevision
		out["expires_at"] = op.ExpiresAt
		if op.Error != "" {
			out["error"] = "preparation_failed"
		}
		if p := op.Package; p != nil {
			keys := []string{}
			review := map[string]any{}
			for _, sk := range p.Skills {
				keys = append(keys, sk.Key)
				review[sk.Key] = map[string]any{"kind": "skill", "path": sk.Path}
			}
			for k, server := range p.MCP {
				keys = append(keys, "mcp:"+k)
				detail := map[string]any{"kind": "mcp", "transport": server.Type}
				if server.Type == "stdio" {
					detail["executable"] = server.Command
					detail["argument_count"] = len(server.Args)
					detail["on_check"] = "launch_process"
				} else if u, e := url.Parse(server.URL); e == nil {
					detail["host"] = u.Host
					detail["on_check"] = "network_connection"
				}
				review["mcp:"+k] = detail
			}
			out["review"] = review
			sort.Strings(keys)
			out["components"] = keys
			out["name"] = p.Manifest.Name
		}
	case "commit":
		i, e := s.CommitAgentPlugin(meta, agentplugins.CommitRequest{OperationID: in.OperationID, Digest: in.Digest, Enabled: in.Enabled, Components: in.Components})
		if e != nil {
			return nil, e
		}
		out["installation"] = extensionInstall(i)
		out["operation_id"] = in.OperationID
	case "skill_create":
		_, e := s.CreateSkill("user", in.Name, in.Description, in.Body)
		if e != nil {
			return nil, e
		}
		out["name"] = in.Name
	case "skill_edit", "skill_read":
		v, e := s.skillManager.manualBody(in.Name, in.Digest, in.Body, in.Action == "skill_edit")
		if e != nil {
			return nil, e
		}
		out["skill"] = v
	case "skill_import":
		b, e := hex.DecodeString(in.Ref)
		if e != nil || len(b) != 20 || in.Path == "" {
			return nil, errors.New("exact_github_commit_and_path_required")
		}
		client := agentplugins.DistributionHTTP()
		defer client.CloseIdleConnections()
		v, e := s.skillManager.importPinned(ctx, client, agentplugins.Source{Type: "github", Repository: in.Repository, Ref: in.Ref, Commit: in.Ref, Path: in.Path})
		if e != nil {
			return nil, e
		}
		if len(v.Imports) != 1 {
			return nil, errors.New("missing_import_receipt")
		}
		out["name"] = v.Imports[0].Name
		out["commit"] = v.Imports[0].InstalledCommit
	case "mcp_save", "mcp_check":
		id := in.ID
		var old *MCPServerView
		if id != "" {
			for _, v := range s.mcpManager.List().Servers {
				if v.ID == id {
					old = &v
					break
				}
			}
			if old == nil || old.Revision != in.Revision {
				return nil, errMCPConflict
			}
			if old.PluginID != "" || old.NativeSlot != "" {
				return nil, errors.New("component_managed_by_owner")
			}
		}
		var cat MCPCatalog
		var err error
		if in.Action == "mcp_check" {
			if old == nil {
				return nil, errMCPConflict
			}
			if old.Transport == "stdio" && !session.AllowsProcessLaunch(meta) {
				return nil, errors.New("process_permission_required")
			}
			cat, err = s.CheckMCPServer(ctx, id, in.Revision)
		} else {
			if in.Transport == "http" {
				u, e := url.Parse(in.URL)
				if e != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || in.Command != "" || len(in.Args) > 0 {
					return nil, errors.New("invalid_mcp_connection")
				}
			} else if in.Transport != "stdio" || in.URL != "" || in.Command == "" {
				return nil, errors.New("invalid_mcp_connection")
			}
			if in.Transport == "stdio" && in.Enabled && !session.AllowsProcessLaunch(meta) {
				return nil, errors.New("process_permission_required")
			}
			if old != nil && (len(old.HeaderKeys) > 0 || len(old.EnvKeys) > 0 || old.AuthMethod == "oauth") && (old.URL != in.URL || old.Command != in.Command || old.Transport != in.Transport || !slices.Equal(old.Args, in.Args)) {
				return nil, errors.New("credential_reconfiguration_requires_settings")
			}
			if id == "" {
				id = "mcp_" + strings.ToLower(rand.Text())
			}
			cat, err = s.SaveMCPServer(ctx, MCPServerInput{ID: id, Revision: in.Revision, Name: in.Name, Transport: in.Transport, URL: in.URL, Command: in.Command, Args: in.Args, Enabled: in.Enabled})
		}
		if err != nil {
			return nil, err
		}
		for _, v := range cat.Servers {
			if v.ID == id {
				out["server"] = extensionServer(v)
				return out, nil
			}
		}
		return nil, errors.New("mcp_result_unavailable")
	}
	return out, nil
}

func extensionServer(i MCPServerView) map[string]any {
	return map[string]any{"id": i.ID, "revision": i.Revision, "name": i.Name, "transport": i.Transport, "enabled": i.Enabled, "checked_at": i.CheckedAt, "tools": len(i.Tools), "plugin_id": i.PluginID}
}
func extensionInstall(i agentplugins.Install) map[string]any {
	components := map[string]bool{}
	for k, v := range i.Components {
		components[k] = v.Enabled
	}
	return map[string]any{"id": i.ID, "name": i.Package.Manifest.Name, "revision": i.Revision, "digest": i.Digest, "enabled": i.Enabled, "components": components}
}
