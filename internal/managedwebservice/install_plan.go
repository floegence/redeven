package managedwebservice

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"path/filepath"
	"strings"
	"time"
)

type InstallPlan struct {
	PlanDigest         string `json:"plan_digest"`
	ServiceID          string `json:"service_id"`
	WorkspacePath      string `json:"workspace_path"`
	WorkspaceOwnership string `json:"workspace_ownership"`
	ExpiresAtUnixMs    int64  `json:"expires_at_unix_ms"`
}
type cachedInstallPlan struct {
	Plan                        InstallPlan
	Fingerprint, TemplateDigest string
	TemplateID, Owner           string
	Workspace                   ServiceResourceFact
}
type InstallPlanningBackend interface {
	PreflightInstall(context.Context, CreateRequest) (*InstallPlan, error)
}

func installRequestFingerprint(req CreateRequest) string {
	req.RequestID = ""
	req.PlanDigest = ""
	raw, _ := json.Marshal(req)
	if req.Source != nil {
		return requestFingerprint(string(raw), req.SourceOwner)
	}
	return requestFingerprint(string(raw))
}

func (m *Manager) PreflightInstall(ctx context.Context, req CreateRequest) (*InstallPlan, error) {
	template, err := m.installTemplate(ctx, req.TemplateID, req.Source, req.SourceOwner)
	if err != nil {
		return nil, err
	}
	if !template.Available || template.Spec == nil {
		return nil, serviceError("TEMPLATE_UNAVAILABLE", "The template needs to be corrected before installation.", 409, true, nil)
	}
	if !req.WorkspaceOnly {
		if err := validateAcceptedNotices(*template, req.AcceptedNoticeRevisions); err != nil {
			return nil, err
		}
		if _, _, err := resolveTemplateInputs(*template.Spec, req.Parameters, req.AcceptedNoticeRevisions); err != nil {
			return nil, err
		}
	}
	services, err := m.registry.ListManagedServices(ctx)
	if err != nil {
		return nil, err
	}
	if err := validateServiceFamilyAvailability(services, *template); err != nil {
		return nil, err
	}
	_, digest, err := canonicalTemplateSpec(*template.Spec)
	if err != nil {
		return nil, err
	}
	digest = templateSourceRuntimeDigest(digest, template.SourceSHA256)
	id, err := m.installReviewServiceID(req, template.TemplateID, digest)
	if err != nil {
		return nil, err
	}
	base, err := m.defaultWorkspacePath(template.TemplateID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.WorkspacePath) == "" || filepath.Clean(req.WorkspacePath) == filepath.Clean(base) {
		req.WorkspacePath = m.managedWorkspacePath(id)
	}
	path, ownership, err := m.resolveServiceInstallWorkspace(req.WorkspacePath, id)
	if err != nil {
		return nil, err
	}
	req.WorkspacePath = path.RealAbs
	workspace := ServiceResourceFact{ResourceID: "workspace", Kind: "directory", Identity: req.WorkspacePath, Ownership: ownership}
	inspectDirectory(&workspace)
	for _, other := range services {
		if pathsOverlap(other.WorkspacePath, req.WorkspacePath) {
			return nil, serviceError("RESOURCE_IN_USE", "The workspace is already associated with another service. Choose an independent directory.", 409, true, nil)
		}
	}
	fingerprint := ""
	if !req.WorkspaceOnly {
		fingerprint = installRequestFingerprint(req)
	}
	plan := InstallPlan{ServiceID: id, WorkspacePath: req.WorkspacePath, WorkspaceOwnership: ownership, ExpiresAtUnixMs: time.Now().Add(updatePlanTTL).UnixMilli()}
	plan.PlanDigest = requestFingerprint(id, fingerprint, digest, rand.Text())
	m.mu.Lock()
	defer m.mu.Unlock()
	if req.PlanDigest != "" {
		if _, ok := m.installPlans[req.PlanDigest]; !ok {
			return nil, staleInstallReview()
		}
	}
	if m.installPlans == nil {
		m.installPlans = map[string]cachedInstallPlan{}
	}
	for key, value := range m.installPlans {
		if !value.renewable() {
			delete(m.installPlans, key)
		}
	}
	if len(m.installPlans) >= 64 {
		oldest := ""
		for key, value := range m.installPlans {
			if oldest == "" || value.Plan.ExpiresAtUnixMs < m.installPlans[oldest].Plan.ExpiresAtUnixMs {
				oldest = key
			}
		}
		delete(m.installPlans, oldest)
	}
	m.installPlans[plan.PlanDigest] = cachedInstallPlan{Plan: plan, Fingerprint: fingerprint, TemplateDigest: digest, TemplateID: template.TemplateID, Owner: req.SourceOwner, Workspace: workspace}
	return &plan, nil
}

func (cached cachedInstallPlan) renewable() bool {
	return time.Now().Before(time.UnixMilli(cached.Plan.ExpiresAtUnixMs).Add(updatePlanTTL))
}

func staleInstallReview() error {
	return serviceError("RESOURCE_PLAN_STALE", "The installation review is no longer available. Prepare the installation again.", 409, true, nil)
}

func (m *Manager) installReviewServiceID(req CreateRequest, templateID, digest string) (string, error) {
	if req.PlanDigest == "" {
		return randomID("mws")
	}
	m.mu.Lock()
	cached, ok := m.installPlans[req.PlanDigest]
	m.mu.Unlock()
	if !ok || !cached.renewable() || cached.Owner != req.SourceOwner || cached.TemplateID != templateID || cached.TemplateDigest != digest || req.WorkspacePath != "" || cached.Plan.WorkspacePath != m.managedWorkspacePath(cached.Plan.ServiceID) {
		return "", staleInstallReview()
	}
	return cached.Plan.ServiceID, nil
}

func (m *Manager) reviewedInstall(req CreateRequest, template Template) (*InstallPlan, error) {
	m.mu.Lock()
	cached, ok := m.installPlans[req.PlanDigest]
	m.mu.Unlock()
	_, digest, err := canonicalTemplateSpec(*template.Spec)
	digest = templateSourceRuntimeDigest(digest, template.SourceSHA256)
	workspace := cached.Workspace
	inspectDirectory(&workspace)
	if err != nil || !ok || cached.Owner != req.SourceOwner || cached.Plan.ExpiresAtUnixMs <= time.Now().UnixMilli() || cached.Fingerprint != installRequestFingerprint(req) || cached.TemplateDigest != digest || workspace.Presence != cached.Workspace.Presence || workspace.Generation != cached.Workspace.Generation || workspace.StableIdentity != cached.Workspace.StableIdentity {
		return nil, serviceError("RESOURCE_PLAN_STALE", "The installation review expired or its template or directory changed. Review the installation again.", 409, true, err)
	}
	return &cached.Plan, nil
}
