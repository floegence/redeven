package redevpluginintegration

import (
	"context"
	"errors"

	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/authoring"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/version"
)

const authorFlowerGuide = `Use agent.temporary.reply({text, history}, {signal}) for game moves: final text only, no stored thread or task directory. Omit history if the board is complete; limit 32 pairs/128 KiB. Set a bounded model timeout. Use conversations.open for tools, files or saved history, never as an automatic fallback.
Custom model picker: clientRead binding.describe; use ready models.directory.models and each reasoning_capability. Read conversation_preferences; clientWrite preferences.patch with {expected_revision: prefs.revision, model_id: id, reasoning: {model_id: id, selection: {level}}} in input_json. Omit unsupported controls. Reread on conflict. These defaults apply to temporary replies and new conversations. Trusted agent.reviewConfiguration returns saved or cancelled.
Use isAgentConversationBusinessError(error) and details.business_error_code. Inspect preview.latest_rejection for the failed method. Fix undeclared roles or binding conflicts in source. Review only confirmed missing permissions for this instance. Never replay unknown outcomes.`

// Product notes complement the released reference, not its SDK/permission rules.
const pluginAuthorHostGuide = `Redeven supports scoped Flower conversations and its official embedded view in installed plugins and author previews when the capability adapter is configured. Inspect the current preview to confirm its actual registration and method declarations. The author's chat model and full-access mode do not grant plugin authority.
The creation preview presents canonical surface startup blockers before opening. Its View permissions action opens exact-instance settings and continues after review and a fresh authoritative read. More > Capabilities remains available for detailed inspection; its View permissions action and More > Permissions use the same preview target. Policy restrictions are not consent requests. Installed plugin settings apply only to that installed instance. Do not instruct preview users to install or switch instances to repair their current preview.
The published agent.reviewConfiguration helper uses agent.conversation.configure to open a trusted Redeven panel for models, tools, Skills, MCP, permissions or computer access after platform admission. It distinguishes a completed save from a user dismissal. Returning availability is not evidence that configuration is unsupported. The official view uses the declared client.read/write/execute/delete/observe routes plus configure and approve for its enabled controls.
Inspecting capabilities never selects a model or runs a provider. Successful build stages and ready_for_install are packaging/install facts only. Read the source and exercise the requested user flow before asserting business completion. If user authorization blocks acceptance, report the exact instance, method and observed blocker without inventing grants, querying private platform databases, removing requested features or treating all permission failures as consent requests.`

type authorCapabilityInspection struct {
	Scope           string                       `json:"scope"`
	State           string                       `json:"state"`
	PlatformVersion string                       `json:"platform_version"`
	Code            string                       `json:"code,omitempty"`
	Preview         *authoring.PreviewInspection `json:"preview,omitempty"`
	SettingsTarget  *authorSettingsTarget        `json:"settings_target,omitempty"`
	Filter          map[string]any               `json:"filter,omitempty"`
}

type authorSettingsTarget struct {
	Kind             string `json:"kind"`
	DraftID          string `json:"draftID"`
	WorkspaceID      string `json:"workspaceID"`
	PluginInstanceID string `json:"pluginInstanceID"`
}

func (a *authorBackend) inspectAuthorPreview(ctx context.Context, meta *session.Meta, id string) authorCapabilityInspection {
	result := authorCapabilityInspection{Scope: "author_preview", State: "unavailable", PlatformVersion: version.CurrentPlatformVersion()}
	ctx, owner, err := a.context(ctx, meta)
	if err != nil {
		result.Code = "session_required"
		return result
	}
	productOwner, err := plugincreation.OwnerFromSession(meta)
	if err != nil {
		result.Code = "session_required"
		return result
	}
	draft, err := a.drafts.Store.ForWorkspace(ctx, productOwner, id)
	if err != nil || draft.Lifecycle != "active" {
		result.Code = "workspace_unavailable"
		return result
	}
	artifacts, err := a.store.ListArtifacts(ctx, owner, id)
	if err != nil {
		result.Code = "inspection_failed"
		return result
	}
	if len(artifacts) == 0 {
		result.State = "not_applied"
		return result
	}
	env, err := a.environment(ctx, owner, id, meta)
	if err != nil {
		result.Code = "inspection_failed"
		return result
	}
	inspection, err := env.Inspect(ctx)
	if err != nil {
		result.Code = "inspection_failed"
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			result.Code = "inspection_cancelled"
		}
		return result
	}
	result.State = "observed"
	result.Preview = &inspection
	if inspection.Capabilities == nil {
		result.State = "not_applied"
		return result
	}
	result.SettingsTarget = &authorSettingsTarget{Kind: "author_preview", DraftID: draft.ID, WorkspaceID: id, PluginInstanceID: inspection.Capabilities.PluginInstanceID}
	return result
}

func filterAuthorInspection(result *authorCapabilityInspection, binding, method string) {
	if binding == "" && method == "" {
		return
	}
	result.Filter = map[string]any{"binding_id": binding, "method": method}
	if result.Preview == nil || result.Preview.Capabilities == nil {
		return
	}
	capabilities := result.Preview.Capabilities
	matched := []host.CapabilityBindingInspection{}
	methodCount := 0
	for _, item := range capabilities.Bindings {
		if binding != "" && item.BindingID != binding {
			continue
		}
		if method != "" {
			methods := []host.CapabilityMethodInspection{}
			for _, candidate := range item.Methods {
				if candidate.Method == method {
					methods = append(methods, candidate)
				}
			}
			item.Methods = methods
		}
		methodCount += len(item.Methods)
		matched = append(matched, item)
	}
	capabilities.Bindings = matched
	result.Filter["matching_bindings"] = len(matched)
	result.Filter["matching_methods"] = methodCount
}
