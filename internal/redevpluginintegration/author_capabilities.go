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

// Product notes complement the released reference, not its SDK/permission rules.
const pluginAuthorHostGuide = `Redeven supports scoped Flower conversations and its official embedded view in installed plugins and author previews when the capability adapter is configured. Inspect the current preview to confirm its actual registration and method declarations. The author's chat model and full-access mode do not grant plugin authority.
Declared methods can use development resources directly. The preview does not use installation grants. More > Capabilities shows declarations, unavailable adapters and policy restrictions for this build. Select real resources or confirm specific operations only when requested by the host. An installed plugin uses its own explicitly reviewed permissions. Do not instruct preview users to grant permissions, install or switch instances to repair a preview.
Read the agent-conversation overview for Flower integration, including model selection, lifetime, host review and the official view.
Inspecting capabilities never selects a model or runs a provider. Successful build stages and ready_for_install are packaging/install facts only. Read the source and exercise the requested user flow before asserting business completion. If user authorization blocks acceptance, report the exact instance, method and observed blocker without inventing grants, querying private platform databases, removing requested features or treating all permission failures as consent requests.`

type authorCapabilityInspection struct {
	Scope           string                       `json:"scope"`
	State           string                       `json:"state"`
	PlatformVersion string                       `json:"platform_version"`
	Code            string                       `json:"code,omitempty"`
	Preview         *authoring.PreviewInspection `json:"preview,omitempty"`
	Filter          map[string]any               `json:"filter,omitempty"`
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
