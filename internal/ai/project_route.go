package ai

import (
	"context"
	"errors"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var errWorkerChoiceRequired = errors.New("no work started or proposed: select worker_agent_id from the recipient role's authorized development candidates using its current routing instruction")

type ProjectDeliveryPreview struct {
	ProjectDeliveryRequest
	Reason  string `json:"reason"`
	owner   session.PersonalDataOwner
	project string
	until   time.Time
	pin     string
}

// A reviewed scope or a continuation already has a target. For other direct
// delegations, only an omitted automatic, preferred or fixed route needs a
// candidate search. Start probes the chosen CLI after waiting for admission.
func (manager *workerAgentManager) delegationWorker(ctx context.Context, route projects.WorkerRoute, repo, stateDir, pin, previous string) (string, string, error) {
	if previous != "" {
		if pin != "" && pin != previous {
			return "", "", projects.ErrConflict
		}
		pin = previous
	}
	if pin == "" {
		if route.Preference.Mode == "instruction" {
			return "", "", errWorkerChoiceRequired
		}
		selected, reason, err := manager.routeDevelopment(ctx, route.Workers, repo, stateDir, "", route.Preference)
		return selected.ID, reason, err
	}
	if !slices.Contains(route.Workers, pin) || route.Preference.Mode == "fixed" && pin != route.Preference.Worker {
		return "", "", ErrDeliveryWorker
	}
	if previous != "" {
		return pin, "continuation", nil
	}
	if route.Preference.Mode == "instruction" && (workerAgentCLI{id: pin}).supportsDevelopment() {
		return pin, "instruction", nil
	}
	return pin, "specified", nil
}

func chooseDevelopmentWorker(candidates []WorkerAgentCatalogItem, load map[string]int, pin string) (WorkerAgentCatalogItem, string, error) {
	var selected WorkerAgentCatalogItem
	reason := "available"
	if pin != "" {
		reason = "specified"
	}
	var busy, sandboxBlocked bool
	for _, candidate := range candidates {
		if candidate.TaskMode != "development" || candidate.ID == "" || pin != "" && candidate.ID != pin {
			continue
		}
		if !candidate.Available {
			sandboxBlocked = sandboxBlocked || candidate.Reason == ErrWorkerSandbox.Error()
			continue
		}
		if load[candidate.ID] > 0 {
			busy = true
		}
		if selected.ID == "" || load[candidate.ID] < load[selected.ID] || load[candidate.ID] == load[selected.ID] && candidate.ID < selected.ID {
			selected = candidate
		}
	}
	if selected.ID == "" {
		if sandboxBlocked {
			return selected, "", errors.Join(ErrDeliveryWorker, ErrWorkerSandbox)
		}
		return selected, "", ErrDeliveryWorker
	}
	if pin == "" && busy && load[selected.ID] == 0 {
		reason = "capacity"
	}
	return selected, reason, nil
}

func choosePolicyWorker(candidates []WorkerAgentCatalogItem, load map[string]int, pin string, preference projects.WorkerPreference) (WorkerAgentCatalogItem, string, error) {
	if preference.Mode == "fixed" {
		if pin != "" && pin != preference.Worker {
			return WorkerAgentCatalogItem{}, "", ErrDeliveryWorker
		}
		selected, _, err := chooseDevelopmentWorker(candidates, load, preference.Worker)
		return selected, "fixed", err
	}
	selected, reason, err := chooseDevelopmentWorker(candidates, load, pin)
	if err == nil && preference.Mode == "instruction" {
		if pin != "" {
			return selected, "instruction", nil
		}
		var choices []string
		for _, item := range candidates {
			if item.Available && item.TaskMode == "development" && item.ID != "" {
				choices = append(choices, item.ID)
			}
		}
		return WorkerAgentCatalogItem{}, "", &WorkerPinRequired{Workers: choices}
	}
	if err != nil || pin != "" || preference.Mode != "prefer" {
		return selected, reason, err
	}
	preferred, _, err := chooseDevelopmentWorker(candidates, load, preference.Worker)
	if err == nil && load[preferred.ID] <= load[selected.ID] {
		return preferred, "prefer", nil
	}
	if err != nil {
		reason = "alternative"
	}
	return selected, reason, nil
}

func (manager *workerAgentManager) routeDevelopment(ctx context.Context, allowed []string, repo, stateDir, pin string, preference projects.WorkerPreference) (WorkerAgentCatalogItem, string, error) {
	var candidates []WorkerAgentCatalogItem
	for _, id := range allowed {
		if ctx.Err() != nil {
			return WorkerAgentCatalogItem{}, "", ctx.Err()
		}
		if pin != "" && id != pin || preference.Mode == "fixed" && id != preference.Worker || !(workerAgentCLI{id: id}).supportsDevelopment() {
			continue
		}
		cli, _, err := resolveWorkerAgent(id, repo, stateDir)
		if err == nil {
			candidates = append(candidates, WorkerAgentCatalogItem{ID: id, Available: true, Version: cli.version, TaskMode: cli.taskMode()})
		} else if errors.Is(err, ErrWorkerSandbox) {
			candidates = append(candidates, WorkerAgentCatalogItem{ID: id, TaskMode: "development", Reason: ErrWorkerSandbox.Error()})
		}
	}
	return choosePolicyWorker(candidates, manager.workerLoad(""), pin, preference)
}

func (manager *workerAgentManager) workerLoad(project string) map[string]int {
	manager.mu.Lock()
	defer manager.mu.Unlock()
	load := map[string]int{}
	for _, process := range manager.processes {
		if project == "" || process.projectID == project {
			load[process.workerID]++
		}
	}
	return load
}

// Runtime facts are refreshed with the role context. Never start a CLI just to
// compose a prompt. Version, working tree and sandbox checks belong to dispatch.
func routingFacts(role string, preference projects.WorkerPreference, workers []string, models map[string]string, load map[string]int, inspect bool) map[string]any {
	candidates := make([]map[string]any, 0, len(workers))
	for _, id := range workers {
		if preference.Mode == "fixed" && id != preference.Worker {
			continue
		}
		cli := workerAgentCLI{id: id}
		candidate := map[string]any{"id": id, "task_mode": cli.taskMode(), "active_runs": load[id]}
		if model := models[id]; model != "" {
			candidate["worker_model"] = model
		}
		if inspect && cli.supportsDevelopment() {
			path, err := exec.LookPath(id)
			candidate["on_path"] = err == nil && filepath.IsAbs(path)
		}
		candidates = append(candidates, candidate)
	}
	return map[string]any{"role_id": role, "policy": preference, "candidates": candidates}
}

func (r *run) canProposeDelivery() bool {
	return r.projectToolRoot() && r.currentPermissionType() != FlowerPermissionReadonly && r.projectMutationAllowed()
}

func (r *run) prepareProjectDelivery(ctx context.Context, binding projects.ThreadBinding, args map[string]any) (any, error) {
	var input struct {
		Role       string `json:"role_id"`
		Repository string `json:"repository_id"`
		Goal       string `json:"goal"`
		Criteria   string `json:"acceptance_criteria"`
		Worker     string `json:"worker_agent_id"`
	}
	if decodeAutomationArgs(args, &input) != nil || binding.WorkItemID != "" || !r.canProposeDelivery() || r.currentModelID == "" {
		return nil, ErrProjectThreadScope
	}
	input.Goal, input.Criteria = strings.TrimSpace(input.Goal), strings.TrimSpace(input.Criteria)
	if input.Goal == "" || input.Criteria == "" || len(input.Goal) > 2048 || len(input.Criteria) > 2048 {
		return nil, projects.ErrInvalid
	}
	if input.Role == "" {
		input.Role = binding.RoleID
	}
	if !binding.Manager && input.Role != binding.RoleID {
		return nil, ErrProjectThreadScope
	}
	owner := r.sessionMeta.PersonalOwner()
	manager := r.host.workerAgents
	workspace, err := manager.store.Workspace(ctx, owner, binding.ProjectID)
	if err != nil || workspace.Project.Archived {
		return nil, ErrProjectThreadScope
	}
	index := slices.IndexFunc(workspace.Roles, func(role projects.Role) bool { return role.ID == input.Role && !role.Disabled })
	if index < 0 || !slices.ContainsFunc(workspace.Repositories, func(repo projects.Repository) bool { return repo.ID == input.Repository }) {
		return nil, projects.ErrInvalid
	}
	role := workspace.Roles[index]
	if role.ID == binding.RoleID && role.Version != binding.RoleVersion {
		return nil, projects.ErrConflict
	}
	if len(role.WorkerAgents) == 0 || input.Worker != "" && !slices.Contains(role.WorkerAgents, input.Worker) {
		return nil, ErrDeliveryWorker
	}
	preview := ProjectDeliveryPreview{ProjectDeliveryRequest: ProjectDeliveryRequest{PolicyRevision: workspace.Execution.Revision, RequestID: uuid.NewString(), ModelID: r.currentModelID, SourceThread: binding.ThreadID, RoleID: role.ID, Version: role.Version, Delivery: projects.Delivery{Goal: input.Goal, Criteria: input.Criteria, Repository: input.Repository}}, project: binding.ProjectID, owner: owner, until: time.Now().Add(15 * time.Minute), pin: input.Worker}
	preference := workspace.Execution.ForRole(role.ID)
	if preference.Mode == "instruction" {
		if input.Worker == "" {
			return nil, errWorkerChoiceRequired
		}
		repos, err := r.workerRepositories(ctx, owner, binding.ProjectID)
		idx := slices.IndexFunc(repos, func(repo projects.Repository) bool { return repo.ID == input.Repository })
		if err != nil || idx < 0 {
			return nil, ErrDeliveryRepository
		}
		selected, _, err := manager.routeDevelopment(ctx, role.WorkerAgents, repos[idx].Path, r.stateDir, input.Worker, preference)
		if err != nil {
			return nil, err
		}
		preview.WorkerVersion = selected.Version
	}
	manager.mu.Lock()
	defer manager.mu.Unlock()
	if manager.previews == nil {
		manager.previews = make(map[string]ProjectDeliveryPreview)
	}
	for key, entry := range manager.previews {
		if time.Now().After(entry.until) {
			delete(manager.previews, key)
		}
	}
	if _, exists := manager.previews[binding.ThreadID]; exists {
		return nil, errors.New("review already pending; ask the user to decline it before changing the scope")
	}
	if len(manager.previews) >= 128 {
		return nil, errors.New("too many pending reviews")
	}
	manager.previews[binding.ThreadID] = preview
	receipt := map[string]any{"status": "awaiting_user_review", "repository_id": input.Repository, "role_id": role.ID, "started": false}
	if input.Worker != "" {
		receipt["worker_agent_id"] = input.Worker
	}
	return receipt, nil
}

func (s *Service) ConsumeDeliveryPreview(meta *session.Meta, project, thread, request string) error {
	if s == nil || meta == nil || !meta.CanRead || !session.AllowsProcessLaunch(meta) || meta.RestoredPersonalOwner != nil || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
		return ErrProjectThreadScope
	}
	s.mu.Lock()
	manager := s.workerAgents
	s.mu.Unlock()
	if manager == nil {
		return ErrDeliveryWorker
	}
	manager.mu.Lock()
	defer manager.mu.Unlock()
	entry, exists := manager.previews[thread]
	if !exists || entry.RequestID != request || entry.owner != meta.PersonalOwner() || entry.project != project || time.Now().After(entry.until) {
		return projects.ErrConflict
	}
	delete(manager.previews, thread)
	return nil
}

func (s *Service) ProjectDeliveryPreview(ctx context.Context, meta *session.Meta, project, thread string) (*ProjectDeliveryPreview, error) {
	if s == nil || meta == nil || !meta.CanRead || !session.AllowsProcessLaunch(meta) || meta.RestoredPersonalOwner != nil || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
		return nil, ErrProjectThreadScope
	}
	s.mu.Lock()
	manager, scope := s.workerAgents, s.scope
	s.mu.Unlock()
	if manager == nil || manager.store == nil {
		return nil, ErrDeliveryWorker
	}
	manager.mu.Lock()
	preview, ok := manager.previews[thread]
	manager.mu.Unlock()
	owner := meta.PersonalOwner()
	if !ok || preview.project != project || preview.owner != owner || time.Now().After(preview.until) {
		return nil, nil
	}
	binding, found, err := manager.store.Thread(ctx, owner, thread)
	if err != nil || !found || binding.ProjectID != project || binding.Disabled || binding.Archived || binding.WorkItemID != "" || !binding.Manager && binding.RoleID != preview.RoleID {
		return nil, ErrProjectThreadScope
	}
	workspace, err := manager.store.Workspace(ctx, owner, project)
	if err != nil {
		return nil, err
	}
	index := slices.IndexFunc(workspace.Roles, func(role projects.Role) bool {
		return role.ID == preview.RoleID && role.Version == preview.Version && !role.Disabled
	})
	if index < 0 {
		return &preview, projects.ErrConflict
	}
	if workspace.Execution.Revision != preview.PolicyRevision {
		return &preview, projects.ErrConflict
	}
	if preview.Baseline != "" {
		return &preview, manager.store.CheckExecution(ctx, owner, project, preview.RoleID, preview.Workers[0])
	}
	repos, err := eligibleWorkerRepositories(ctx, manager.store, scope, s.stateDir, owner, project)
	position := slices.IndexFunc(repos, func(repo projects.Repository) bool { return repo.ID == preview.Repository })
	if err != nil || position < 0 {
		return &preview, ErrDeliveryRepository
	}
	path := repos[position].Path
	baseline, err := gitruntime.New().ProjectBaseline(ctx, path)
	if err != nil {
		return &preview, ErrDeliveryRepository
	}
	selected, reason, err := manager.routeDevelopment(ctx, workspace.Roles[index].WorkerAgents, path, s.stateDir, preview.pin, workspace.Execution.ForRole(preview.RoleID))
	if err != nil {
		return &preview, err
	}
	if preview.WorkerVersion != "" && selected.Version != preview.WorkerVersion {
		return &preview, projects.ErrConflict
	}
	preview.WorkerModel = workspace.Execution.WorkerModels[selected.ID]
	preview.Baseline, preview.WorkerVersion, preview.Reason, preview.Workers = baseline, selected.Version, reason, []string{selected.ID}
	if err := manager.store.CheckExecution(ctx, owner, project, preview.RoleID, selected.ID); err != nil {
		return &preview, err
	}
	manager.mu.Lock()
	defer manager.mu.Unlock()
	current := manager.previews[thread]
	if current.RequestID != preview.RequestID || time.Now().After(current.until) {
		return nil, projects.ErrConflict
	}
	if current.Baseline != "" {
		return &current, nil
	}
	manager.previews[thread] = preview
	return &preview, nil
}
