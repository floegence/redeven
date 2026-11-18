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

const authorFlowerGuide = `For short text exchanges such as game moves, prefer temporary.reply. Bind a stable object/profile once. Flower does not save a thread, transcript or task directory. Keep only the exchanges the view needs in memory; discard them on a new game or disposal. When the current board contains all relevant facts, omit history.

For model and reasoning selection inside your own UI, declare agent.conversation.client.read and .client.write. Read binding.describe with clientRead: models.directory.models lists readiness and reasoning_capability for each model, models.current_model is the binding's current model, and conversation_preferences contains revision and reasoning_by_model. Offer ready models and only their supported levels (including off when disable_supported). On explicit selection use clientWrite with operation preferences.patch and input_json encoding {expected_revision: prefs.revision, model_id: id, reasoning: {model_id: id, selection: {level}}}; omit reasoning for a model without controls. On revision conflict, reread and let the user review. No thread is required: the next temporary reply and newly created conversations use these binding defaults.

For a trusted host settings panel instead, await agent.reviewConfiguration({area: "models"}); include conversation only for settings on that saved conversation. On "cancelled", simply return to the plugin with no error or success notice. On "saved", refresh the observed settings. A timeout, expired review, or lost save response is not a dismissal: preserve the current view, read back settings as needed, and never automatically repeat a write. Do not branch on English error messages or show bridge request IDs to users.

For temporary replies, declare agent.conversation.bind and agent.conversation.client.execute using the released declarations. Add agent.conversation.configure only if opening a trusted settings panel. Use the generated client from the same SDK as createAgentClient:

import { AgentConversationClient } from "@floegence/redevplugin-ui/agent-conversation";
const rpc = new AgentConversationClient(bridge);
const {output_json} = await rpc.clientExecute({
  binding_id: agent.binding.binding_id, protocol: agent.binding.client_protocol,
  operation: "temporary.reply", input_json: JSON.stringify({text, history}),
}, {signal});
const reply = JSON.parse(output_json).text;

history is optional: up to 32 previous {user, assistant} text pairs, up to 128 KiB of UTF-8 text including the new message. This mode returns final text only. Use conversations.open for tools, files, MCP, replay receipts, saved history or the official view. Never silently substitute a persistent chat. Set a suitable bounded timeoutMs on PluginBridgeClient for interactive model requests (default 30 seconds), and pass a view-owned abort signal on disposal. A timeout does not prove that no work occurred.

Preserve the SDK error until classified. Use isAgentConversationBusinessError(error) from the same module and error.details.business_error_code, not error.message matching. A conflict indicates changed state, not disabled Flower. An unchanged profile reopens after a package update; changing profile content requires its known current revision. Never guess a revision or choose a new object key to bypass a conflict. Offer permission review only for an observed authorization blocker on this instance. When the cause is unknown, say Flower could not finish this action and keep the board and settings available. Do not suggest installing a preview or enabling Flower as a generic remedy. Never replay an unknown send automatically.`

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
