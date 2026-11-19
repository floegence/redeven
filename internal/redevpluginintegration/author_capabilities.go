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

const authorFlowerGuide = `Import createFlowerClient from @floegence/redevplugin-ui/agent-conversation. Open your packaged role with createFlowerClient(bridge, { capabilityBinding, role }). Use flower.threads.create() for your Agent or flower.threads.list()/open(id) for authorized history. flower.threads.pick() asks the user for one conversation and returns null on dismissal. Use thread.history() for pages, thread.watch({signal}) for a live UI, and (await thread.send(text, {requestId})).result() for that input's final reply. After an uncertain send use thread.findSend(requestId).result(); never resubmit to read. A temporary thread lasts until close or surface exit. temporary.reply is one-shot without tools. Check the released capability reference and preview.latest_rejection for exact declarations and grants.`

// Product notes complement the released reference, not its SDK/permission rules.
const pluginAuthorHostGuide = `Redeven supports scoped Flower conversations and its official embedded view in installed plugins and author previews when the capability adapter is configured. Inspect the current preview to confirm its actual registration and method declarations. The author's chat model and full-access mode do not grant plugin authority.
The creation preview presents canonical surface startup blockers before opening. Its View permissions action opens exact-instance settings and continues after review and a fresh authoritative read. More > Capabilities remains available for detailed inspection; its View permissions action and More > Permissions use the same preview target. Policy restrictions are not consent requests. Installed plugin settings apply only to that installed instance. Do not instruct preview users to install or switch instances to repair their current preview.
Offer one model picker. A custom picker uses binding.describe and preferences.patch; an empty model_id follows the default. Binding defaults apply to newly opened conversations. Do not add a second model review or ask users to configure a provider again. For trusted resource review, agent.reviewConfiguration uses agent.conversation.configure and distinguishes a saved change from dismissal. The official view uses the declared client.read/write/execute/delete/observe routes plus configure and approve for its enabled controls.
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
