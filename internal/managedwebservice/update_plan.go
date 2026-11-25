package managedwebservice

import (
	"context"
	"slices"
	"strings"
	"time"

	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
)

const (
	updatePlanSchemaVersion = 4
	updatePlanTTL           = 15 * time.Minute

	releaseRiskNonRecommended = "non_recommended_release"
	releaseRiskDeprecated     = "deprecated_release"
	releaseRiskUnknownOrder   = "version_order_unknown"
	releaseRiskTagMoved       = "tag_digest_moved"
)

type cachedUpdatePlan struct {
	Plan                  UpdatePlan
	ServiceID             string
	TemplateID            string
	TemplateSpecSHA256    string
	ConfigurationRevision int64
	RuntimeSpecSHA256     string
	SelectedCandidateID   string
	Release               cachedReleaseCandidate
	ExpiresAt             time.Time
}

func (m *Manager) CreateUpdatePlan(ctx context.Context, serviceID string, request UpdatePlanRequest) (*UpdatePlan, error) {
	service, err := m.registry.GetManagedService(ctx, strings.TrimSpace(serviceID))
	if err != nil {
		return nil, err
	}
	if service == nil {
		return nil, serviceError("SERVICE_NOT_FOUND", "The managed Web Service was not found.", 404, false, nil)
	}
	current, err := decodeReleaseIdentity(service.ReleaseIdentityJSON, service.ReleaseIdentitySHA256)
	if err != nil {
		return nil, serviceError("RELEASE_IDENTITY_INVALID", "The managed Web Service release identity is invalid.", 409, false, err)
	}
	resolved, err := m.resolveCurrentRuntime(ctx, service)
	if err != nil {
		return nil, err
	}
	targetTemplate := resolved.Template
	if !targetTemplate.Available {
		return nil, serviceError(targetTemplate.ReasonCode, targetTemplate.Reason, 409, true, nil)
	}

	selectedCandidateID := strings.TrimSpace(request.TargetCandidateID)
	if selectedCandidateID == "" {
		return nil, serviceError("UPDATE_NOT_REQUIRED", "Choose a different application release before creating an update plan.", 409, false, nil)
	}
	selected, err := m.resolveReleaseCandidate(ctx, "service:"+service.ServiceID, selectedCandidateID, resolved.Parameters, current, targetTemplate.Source)
	if err != nil {
		return nil, err
	}
	targetIdentity := selected.Identity
	if sameReleaseIdentity(*current, targetIdentity) {
		return nil, serviceError("UPDATE_NOT_REQUIRED", "The selected application release is already installed.", 409, false, nil)
	}
	view, _ := m.releaseView("service:" + service.ServiceID)
	if view.CheckStatus == "stale" && view.sourceSnapshot == nil && targetTemplate.GitSource != nil && targetIdentity.Kind == "oci" {
		fresh := m.withSourceRecommendation(ctx, releaseBrowseContext{Spec: *targetTemplate.Spec, GitSource: targetTemplate.GitSource, Recommended: view.RecommendedRelease})
		view.sourceSnapshot, view.RecommendedRelease = fresh.sourceSnapshot, fresh.Recommended
	}
	source, err := m.matchingUpdateSource(ctx, targetTemplate, view, targetIdentity)
	if err != nil {
		return nil, err
	}
	if source != nil {
		targetTemplate = source.Template
	}
	targetSpec, err := materializeReleaseSpec(*targetTemplate.Spec, targetIdentity)
	if err != nil {
		return nil, err
	}
	_, templateSpecSHA256, err := canonicalTemplateSpec(*resolved.Template.Spec)
	if err != nil {
		return nil, err
	}

	relation := releaseRelation(current, targetIdentity)
	if view.RecommendedRelease != nil {
		targetTemplate.RecommendedRelease = view.RecommendedRelease
	}
	riskHints := updatePlanRiskHints(targetTemplate, selected, current, targetIdentity, true, relation)
	requiresStopped := relation == "older" || relation == "unknown"
	id, err := randomID("upl")
	if err != nil {
		return nil, err
	}
	expiresAt := time.Now().Add(updatePlanTTL)
	plan := UpdatePlan{
		SchemaVersion: updatePlanSchemaVersion, UpdatePlanID: id, CurrentRelease: *current, TargetRelease: targetIdentity,
		Notices: append([]TemplateNotice(nil), targetTemplate.Notices...), RiskIDs: riskHints,
		AcceptedNoticeRevisions: matchingNoticeRevisions(targetTemplate.Notices, resolved.Configuration.AcceptedNoticeRevisions),
		RequiresStopped:         requiresStopped, ExpiresAtUnixMs: expiresAt.UnixMilli(),
	}
	release := cachedReleaseCandidate{
		UpdateSource: source,
		Scope:        "service:" + service.ServiceID, TemplateID: service.TemplateID,
		Notices: append([]TemplateNotice(nil), targetTemplate.Notices...), Identity: targetIdentity, Spec: targetSpec, ExpiresAt: expiresAt,
	}
	release.Candidate = selected.Candidate
	if source != nil {
		effective, err := applyServiceConfiguration(targetSpec, resolved.Configuration, targetTemplate.Source)
		if err != nil {
			return nil, err
		}
		plan.RuntimeChanges = releaseSourceChanges(resolved.Spec, effective)
		if err := validateManagedAnchors(*resolved.Spec.Container, containerRuntimeSettingsFromSpec(*effective.Container, nil)); err != nil {
			return nil, err
		}
		if len(source.ChangedFiles) > 0 {
			plan.RuntimeChanges = append(plan.RuntimeChanges, ReleaseRuntimeChange{Field: "files", Details: source.ChangedFiles})
		}
		risks := reconfigureRisks(resolved.Spec, effective, targetTemplate.Source)
		for _, risk := range risks {
			if risk.RequiresAdmin {
				plan.RequiresAdmin = true
			}
		}
		plan.RequiresRuntimeConsent = plan.RequiresAdmin || slices.ContainsFunc(plan.RuntimeChanges, updateChangeNeedsConsent)
		for id := range plan.AcceptedNoticeRevisions {
			if !sameUpdateNotice(resolved.Template, targetTemplate, id) {
				delete(plan.AcceptedNoticeRevisions, id)
			}
		}
		plan.MissingParameters, err = missingUpdateParameters(resolved.Spec.Parameters, effective.Parameters, resolved.Parameters)
		if err != nil {
			return nil, err
		}
		plan.Localizations, plan.DefaultLocale = targetTemplate.Localizations, targetTemplate.DefaultLocale
	}
	templateSpecSHA256 = templateSourceRuntimeDigest(templateSpecSHA256, resolved.Template.SourceSHA256)
	cached := cachedUpdatePlan{Plan: plan, ServiceID: service.ServiceID, TemplateID: service.TemplateID, TemplateSpecSHA256: templateSpecSHA256, ConfigurationRevision: service.ConfigurationRevision, RuntimeSpecSHA256: resolved.RuntimeSpecSHA256, SelectedCandidateID: selectedCandidateID, Release: release, ExpiresAt: expiresAt}
	m.releaseMu.Lock()
	if err := ctx.Err(); err != nil {
		m.releaseMu.Unlock()
		return nil, err
	}
	for key, existing := range m.updatePlans {
		if existing.ServiceID == service.ServiceID || time.Now().After(existing.ExpiresAt) {
			delete(m.updatePlans, key)
		}
	}
	m.updatePlans[id] = cached
	m.releaseMu.Unlock()
	return &plan, nil
}

// Only the service's saved confirmation of this exact notice revision can be reused.
func matchingNoticeRevisions(notices []TemplateNotice, saved map[string]int64) map[string]int64 {
	accepted := make(map[string]int64)
	for _, notice := range notices {
		if revision, ok := saved[notice.ID]; ok && revision == notice.Revision {
			accepted[notice.ID] = revision
		}
	}
	return accepted
}

func resolveUpdateNoticeRevisions(notices []TemplateNotice, saved, submitted map[string]int64) (map[string]int64, error) {
	accepted := matchingNoticeRevisions(notices, saved)
	for id, revision := range submitted {
		accepted[id] = revision
	}
	if err := validateAcceptedNotices(Template{Notices: notices}, accepted); err != nil {
		return nil, err
	}
	return accepted, nil
}

func materializeReleaseSpec(base TemplateSpec, identity ReleaseIdentity) (TemplateSpec, error) {
	target := cloneTemplateSpec(base)
	switch target.Kind {
	case DeploymentHost:
		if target.Host == nil || target.Host.NPM == nil || identity.Kind != "npm" || identity.Source != target.Host.NPM.PackageName || identity.Registry != normalizedRegistryURL(target.Host.NPM.RegistryURL) || strings.TrimSpace(identity.Version) == "" {
			return TemplateSpec{}, serviceError("RELEASE_TEMPLATE_INCOMPATIBLE", "The selected npm release does not belong to this template source.", 409, false, nil)
		}
		target.Host.NPM.Version = identity.Version
	case DeploymentContainer:
		if target.Container == nil || identity.Kind != "oci" || identity.Source != releaseImageRepository(target.Container.Image) || strings.TrimSpace(identity.Tag) == "" || !strings.HasPrefix(identity.Digest, "sha256:") {
			return TemplateSpec{}, serviceError("RELEASE_TEMPLATE_INCOMPATIBLE", "The selected container release does not belong to this template source.", 409, false, nil)
		}
		target.Container.Image = identity.Source + ":" + identity.Tag + "@" + identity.Digest
	case DeploymentCompose:
		if identity.Kind != "none" {
			return TemplateSpec{}, serviceError("RELEASE_DISCOVERY_UNSUPPORTED", "Compose templates do not support single-release selection.", 409, false, nil)
		}
	default:
		return TemplateSpec{}, serviceError("DEPLOYMENT_INVALID", "The managed Web Service deployment is invalid.", 409, false, nil)
	}
	if err := validateTemplateSpec(target); err != nil {
		return TemplateSpec{}, err
	}
	return target, nil
}

func updatePlanRiskHints(template Template, selected *cachedReleaseCandidate, current *ReleaseIdentity, target ReleaseIdentity, releaseChanged bool, relation string) []string {
	required := []string{}
	if releaseChanged {
		if template.Source == "builtin" && template.RecommendedRelease != nil && !sameReleaseSelection(*template.RecommendedRelease, target) {
			required = append(required, releaseRiskNonRecommended)
		}
		if selected != nil {
			if selected.Candidate.Channel == "preview" {
				required = append(required, releaseRiskPreview)
			}
			if selected.Candidate.Channel == "special" {
				required = append(required, releaseRiskUnknownOrder)
			}
			if selected.Candidate.Deprecated {
				required = append(required, releaseRiskDeprecated)
			}
			if selected.Candidate.TagMoved {
				required = append(required, releaseRiskTagMoved)
			}
		}
		if relation == "older" {
			required = append(required, releaseRiskDowngrade)
		} else if relation == "unknown" && current != nil {
			required = append(required, releaseRiskUnknownOrder)
		}
	}
	if target.Kind == "npm" {
		required = append(required, releaseRiskNPMScripts)
	}
	return uniqueStrings(required)
}

func uniqueStrings(values []string) []string {
	seen := map[string]struct{}{}
	result := make([]string, 0, len(values))
	for _, value := range values {
		if _, ok := seen[value]; ok {
			continue
		}
		seen[value] = struct{}{}
		result = append(result, value)
	}
	return result
}

func (m *Manager) resolveUpdatePlan(ctx context.Context, service *pfregistry.ManagedService, planID string, stopForUpdate bool) (*cachedUpdatePlan, error) {
	planID = strings.TrimSpace(planID)
	if planID == "" {
		return nil, serviceError("UPDATE_PLAN_REQUIRED", "Create and review an update plan before updating this managed Web Service.", 409, false, nil)
	}
	m.releaseMu.Lock()
	cached, ok := m.updatePlans[planID]
	m.releaseMu.Unlock()
	if !ok || cached.ServiceID != service.ServiceID || time.Now().After(cached.ExpiresAt) {
		return nil, serviceError("UPDATE_PLAN_EXPIRED", "The update plan expired. Review the current versions again.", 409, true, nil)
	}
	current, err := decodeReleaseIdentity(service.ReleaseIdentityJSON, service.ReleaseIdentitySHA256)
	if err != nil || !sameReleaseIdentity(*current, cached.Plan.CurrentRelease) {
		return nil, serviceError("UPDATE_PLAN_STALE", "The managed Web Service changed after this update plan was created.", 409, true, err)
	}
	resolved, err := m.resolveCurrentRuntime(ctx, service)
	if err != nil {
		return nil, err
	}
	template := resolved.Template
	_, templateSpecSHA256, err := canonicalTemplateSpec(*template.Spec)
	if err != nil {
		return nil, err
	}
	if templateSourceRuntimeDigest(templateSpecSHA256, template.SourceSHA256) != cached.TemplateSpecSHA256 || cached.ConfigurationRevision != service.ConfigurationRevision || cached.RuntimeSpecSHA256 != resolved.RuntimeSpecSHA256 {
		return nil, serviceError("UPDATE_PLAN_STALE", "The service template changed after this update plan was created.", 409, true, nil)
	}
	targetIdentity := cached.Plan.TargetRelease
	if cached.SelectedCandidateID != "" {
		fresh, freshErr := m.resolveReleaseCandidate(ctx, "service:"+service.ServiceID, cached.SelectedCandidateID, resolved.Parameters, current, template.Source)
		if freshErr != nil {
			return nil, freshErr
		}
		if !sameReleaseIdentity(fresh.Identity, targetIdentity) {
			return nil, serviceError("UPDATE_PLAN_STALE", "The selected release changed after this update plan was created.", 409, true, nil)
		}
	}
	cached.Release.KeepStopped = cached.Plan.RequiresStopped && stopForUpdate
	if cached.Plan.RequiresStopped && !cached.Release.KeepStopped && (service.DesiredState != "stopped" || service.ObservedState != "stopped") {
		return nil, serviceError("UPDATE_REQUIRES_STOPPED", "Stop the service before applying a downgrade or a release with unknown version order.", 409, false, nil)
	}
	return &cached, nil
}

func (m *Manager) consumeUpdatePlan(planID string) {
	m.releaseMu.Lock()
	delete(m.updatePlans, strings.TrimSpace(planID))
	m.releaseMu.Unlock()
}
