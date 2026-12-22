package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type ProjectResource struct {
	Owner  string `json:"resource_owner"`
	ID     string `json:"resource_id"`
	Kind   string `json:"kind"`
	Name   string `json:"name"`
	Status string `json:"status,omitempty"`
}

type projectCapability struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Revision int64  `json:"revision,omitempty"`
	TaskMode string `json:"task_mode,omitempty"`
}

func (s *Service) projectCapabilityCatalog(meta *session.Meta, group string) ([]projectCapability, error) {
	result := []projectCapability{}
	switch group {
	case "skills":
		catalog, err := s.ListSkillsCatalog()
		if err != nil {
			return nil, err
		}
		if catalog == nil {
			return nil, projects.ErrMissing
		}
		for _, skill := range catalog.Skills {
			if skill.PluginID == "" && skill.Enabled && skill.Effective {
				result = append(result, projectCapability{ID: skill.ID, Name: skill.Name})
			}
		}
	case "mcp_connections":
		catalog, err := s.ListMCPServers()
		if err != nil {
			return nil, err
		}
		for _, server := range catalog.Servers {
			if server.PluginID == "" && server.Enabled {
				result = append(result, projectCapability{ID: server.ID, Name: server.Name, Revision: server.Revision})
			}
		}
	case "agent_plugins":
		catalog, err := s.ListAgentPlugins(meta)
		if err != nil {
			return nil, err
		}
		for _, plugin := range catalog.Items {
			if plugin.Enabled {
				result = append(result, projectCapability{ID: plugin.ID, Name: plugin.Package.Manifest.Name, Revision: plugin.Revision})
			}
		}
	case "worker_agents":
		for _, worker := range s.WorkerAgentCatalog(context.Background()).Items {
			if worker.Available {
				result = append(result, projectCapability{ID: worker.ID, Name: worker.Name, TaskMode: worker.TaskMode})
			}
		}
	default:
		return nil, projects.ErrInvalid
	}
	return result, nil
}

func (s *Service) ValidProjectExtensions(meta *session.Meta, change projects.Change) bool {
	return validProjectExtensions(meta, change, s.projectCapabilityCatalog)
}

func validProjectExtensions(meta *session.Meta, change projects.Change, load func(*session.Meta, string) ([]projectCapability, error)) bool {
	groups := map[string][]projectCapability{}
	for _, id := range change.Skills {
		groups["skills"] = append(groups["skills"], projectCapability{ID: id})
	}
	for _, id := range change.WorkerAgents {
		groups["worker_agents"] = append(groups["worker_agents"], projectCapability{ID: id})
	}
	for _, ref := range change.MCPConnections {
		groups["mcp_connections"] = append(groups["mcp_connections"], projectCapability{ID: ref.ID, Revision: ref.Revision})
	}
	for _, ref := range change.AgentPlugins {
		groups["agent_plugins"] = append(groups["agent_plugins"], projectCapability{ID: ref.ID, Revision: ref.Revision})
	}
	for group, selected := range groups {
		catalog, err := load(meta, group)
		if err != nil {
			return false
		}
		for _, ref := range selected {
			if !slices.ContainsFunc(catalog, func(entry projectCapability) bool { return entry.ID == ref.ID && entry.Revision == ref.Revision }) {
				return false
			}
		}
	}
	return true
}

func (r *run) projectToolRoot() bool {
	return r != nil && r.host.projectThreads != nil && r.host.workerAgents != nil && r.host.workerAgents.store != nil &&
		r.host.projectCatalog != nil && r.host.projectAssignment != nil && r.threadID != "" && r.threadID == r.host.authorityThreadID &&
		r.subagentDepth == 0 && !r.noUserInteraction && !r.isolatedAutomation && r.pluginFlower == nil && !r.toolTargetPolicy.requiresExplicitTarget() &&
		r.sessionMeta != nil && r.sessionMeta.CanRead && r.sessionMeta.EndpointID == r.endpointID
}

func (r *run) projectMutationAllowed() bool {
	meta := r.sessionMeta
	return session.AllowsProcessLaunch(meta) && (meta.ChannelID != "local-ui" || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current())
}

func (r *run) environmentProjectRoot(ctx context.Context) bool {
	return r.projectToolRoot() && r.unassignedEnvironmentThread(ctx)
}

func (r *run) unassignedEnvironmentThread(ctx context.Context) bool {
	if r.host.projectThreads == nil {
		return false
	}
	if _, scoped := ProjectScope(ctx); scoped {
		return false
	}
	assigned, err := r.host.projectThreads.ThreadAssignments(ctx, []string{r.threadID})
	if err != nil || len(assigned) > 0 {
		return false
	}
	if r.host.automation != nil {
		if _, _, err := r.host.automation.AnyThread(ctx, r.threadID); !errors.Is(err, automation.ErrNotFound) {
			return false
		}
	}
	return true
}

func (r *run) executeProjectTool(ctx context.Context, toolID, name string, args map[string]any) (any, error) {
	if !r.projectToolRoot() {
		return nil, ErrProjectThreadScope
	}
	meta := r.sessionMeta
	auth, authorized := floretToolExecutionAuthorizationFromContext(ctx, toolID, name)
	if !authorized || auth.effectAttemptID == "" {
		return nil, automation.ErrUnauthorized
	}
	if name != "project_inspect" && name != "capability_lookup" && name != "project_prepare_delivery" && name != "project_ask" {
		snapshot, ok := toolAuthorizationSnapshotFromContext(ctx)
		if !r.projectMutationAllowed() || !ok || snapshot.PermissionType != FlowerPermissionFullAccess || !auth.approvalSatisfied || auth.decision != ApprovalDecisionAllow {
			return nil, automation.ErrUnauthorized
		}
	}
	resolved, err := r.resolveWorkSnapshot(ctx)
	work := resolved.work
	if err != nil {
		return nil, err
	}
	owner := meta.PersonalOwner()
	store := r.host.workerAgents.store
	if name == "environment_projects" {
		if work != nil || !r.environmentProjectRoot(ctx) {
			return nil, ErrProjectThreadScope
		}
		return environmentProjects(ctx, store, owner, args)
	}
	if resolved.role == nil || work.Binding.ThreadID != r.threadID || !work.Profile.AllowsTool(name) || !r.allowsBuiltinCapability(name) {
		return nil, ErrProjectThreadScope
	}
	binding := *resolved.role
	if scope, ok := projectThreadScope(ctx); ok && (scope.ProjectID != binding.ProjectID || scope.Owner != owner) {
		return nil, ErrProjectThreadScope
	}
	switch name {
	case "project_ask":
		runID, threadID, turnID := r.floretCanonicalIdentity()
		snapshot, ok := toolAuthorizationSnapshotFromContext(ctx)
		if !ok || snapshot.PermissionType == FlowerPermissionReadonly || !r.canProposeDelivery() || !liveInteractivePrincipal(meta) || threadID != binding.ThreadID {
			return nil, ErrProjectThreadScope
		}
		var ask projects.Ask
		if decodeAutomationArgs(args, &ask) != nil {
			return nil, projects.ErrInvalid
		}
		if binding.WorkItemID != "" && ask.Item == "" {
			ask.Item = binding.WorkItemID
		}
		q, err := store.PublishQuestion(ctx, owner, binding, turnID, runID, toolID, auth.effectAttemptID, ask)
		if err != nil {
			return nil, err
		}
		return map[string]any{"question_id": q.ID, "state": q.State, "work_item_id": q.Item}, nil
	case "project_prepare_delivery":
		return r.prepareProjectDelivery(ctx, binding, args)
	case "capability_lookup":
		var req struct {
			Offset int    `json:"offset"`
			View   string `json:"view"`
		}
		if decodeAutomationArgs(args, &req) != nil || req.Offset < 0 {
			return nil, projects.ErrInvalid
		}
		switch req.View {
		case "repositories":
			if binding.WorkItemID != "" || !session.AllowsProcessLaunch(meta) {
				return nil, ErrProjectThreadScope
			}
			repos, err := r.workerRepositories(ctx, owner, binding.ProjectID)
			if err != nil {
				return nil, err
			}
			entries := make([]map[string]string, 0, len(repos))
			for _, repo := range repos {
				entries = append(entries, map[string]string{"repository_id": repo.ID, "name": repo.Name, "path": repo.Path})
			}
			return projectPage(entries, req.Offset), nil
		case "extensions":
			snapshot, ok := toolAuthorizationSnapshotFromContext(ctx)
			if !ok || snapshot.PermissionType != FlowerPermissionFullAccess || !slices.Contains(binding.RoleWorkers, projects.NativeWorker) || (!slices.Contains(snapshot.FloretToolNames, "worker_continue") && !slices.Contains(snapshot.FloretToolNames, "worker_start")) || !r.projectMutationAllowed() {
				return nil, ErrProjectThreadScope
			}
			route, err := store.WorkerRoute(ctx, owner, binding.ProjectID, binding.RoleID, binding.RoleWorkers)
			if err != nil || route.Agent != projects.NativeWorker {
				return nil, ErrProjectThreadScope
			}
			current, found, err := r.projectRoleBinding(ctx)
			if err != nil || !found || current.ProjectID != binding.ProjectID || current.RoleID != binding.RoleID || current.RoleVersion != binding.RoleVersion || current.ThreadID != r.threadID {
				return nil, ErrProjectThreadScope
			}
			capabilities, err := r.workerCapabilities(ctx, current)
			if err != nil {
				return nil, err
			}
			return projectPage(capabilities, req.Offset), nil
		case "materials":
			return store.MaterialPage(ctx, owner, binding.ProjectID, "", "", req.Offset)
		}
		if req.View != "" && req.View != "infrastructure" {
			return nil, projects.ErrInvalid
		}
		guides, err := store.ResourceGuides(ctx, owner, binding.ProjectID, req.Offset)
		if err != nil {
			return nil, err
		}
		for index := range guides {
			guides[index].Guide = ""
			guides[index].Console = ""
			guides[index].Target = ""
		}
		count := min(4, len(guides))
		return map[string]any{"items": guides[:count], "next_offset": req.Offset + count, "has_more": len(guides) > count}, nil
	case "project_inspect":
		return r.inspectProject(ctx, owner, binding.ProjectID, args)
	case "role_delegate":
		return r.assignProject(ctx, binding, toolID, auth.effectAttemptID, args)
	case "project_manage":
		return r.manageProject(ctx, owner, binding.ProjectID, args)
	}
	return nil, projects.ErrInvalid
}

func projectRequest(project, key string) string {
	return uuid.NewSHA1(uuid.NameSpaceOID, []byte("project-management\x00"+project+"\x00"+key)).String()
}

func environmentProjects(ctx context.Context, store *projects.Store, owner session.PersonalDataOwner, args map[string]any) (any, error) {
	var req struct {
		Action      string `json:"action"`
		Project     string `json:"project_id"`
		Request     string `json:"request_id"`
		Revision    int64  `json:"revision"`
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if decodeAutomationArgs(args, &req) != nil {
		return nil, projects.ErrInvalid
	}
	if req.Action == "list" && len(args) == 1 {
		return store.List(ctx, owner)
	}
	if !slices.Contains([]string{"create", "edit", "archive", "restore"}, req.Action) || strings.TrimSpace(req.Request) == "" || len(req.Request) > 128 || (req.Action == "create") != (req.Project == "") {
		return nil, projects.ErrInvalid
	}
	id, err := store.Apply(ctx, owner, req.Project, req.Action, "", projects.Change{RequestID: projectRequest("environment", req.Request), Revision: req.Revision, Name: req.Name, Description: req.Description})
	if err != nil {
		return nil, err
	}
	return map[string]any{"project_id": id, "action": req.Action}, nil
}

func projectPage[Item any](items []Item, offset int) map[string]any {
	start := min(len(items), offset)
	end := min(len(items), start+20)
	return map[string]any{"items": items[start:end], "next_offset": end, "has_more": end < len(items)}
}

func (r *run) managerBrief(ctx context.Context, owner session.PersonalDataOwner, project, currentID string) (string, error) {
	store := r.host.workerAgents.store
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		return "", err
	}
	items, err := store.WorkItems(ctx, owner, project)
	if err != nil {
		return "", err
	}
	decisions, err := store.Decisions(ctx, owner, project, 4, 0)
	if err != nil {
		return "", err
	}
	for index := range decisions {
		decisions[index].Note = workerBoundedText(decisions[index].Note, 400)
	}
	roles := []map[string]any{}
	for _, role := range workspace.Roles[:min(12, len(workspace.Roles))] {
		roles = append(roles, map[string]any{"id": role.ID, "name": workerBoundedText(role.Name, 100), "version": role.Version, "manager": role.Manager, "disabled": role.Disabled})
	}
	priority := func(item projects.WorkItem) int {
		switch {
		case item.ID == currentID:
			return 0
		case currentID != "" && item.Parent == currentID && item.Status != "verified":
			return 1
		case item.Children > 0 && item.Status == "open":
			return 2
		case item.Update != "" && item.Status != "verified":
			return 3
		default:
			return 4
		}
	}
	slices.SortStableFunc(items, func(left, right projects.WorkItem) int { return priority(left) - priority(right) })
	recent := []map[string]any{}
	for _, item := range items[:min(4, len(items))] {
		if item.AssignmentStatus != "" || item.Children > 0 || item.Update != "" {
			recent = append(recent, coordinatorWorkIndex(item))
		}
	}
	body, err := json.Marshal(map[string]any{"project": workspace.Project.Name, "description": workerBoundedText(workspace.Project.Description, 600), "revision": workspace.Project.Revision, "team": roles, "work": recent, "decisions": decisions, "role_count": len(workspace.Roles), "work_count": len(items)})
	return string(body), err
}

func projectFlowOwner(owner session.PersonalDataOwner, project string) automation.Owner {
	return automation.Owner{User: owner.User, Environment: owner.Environment, Namespace: owner.Namespace, ProjectID: project}
}

func (r *run) inspectProject(ctx context.Context, owner session.PersonalDataOwner, project string, args map[string]any) (any, error) {
	var req struct {
		View   string `json:"view"`
		Offset int    `json:"offset"`
		WorkID string `json:"work_id"`
		Parent string `json:"parent_work_item_id"`
	}
	if decodeAutomationArgs(args, &req) != nil || req.Offset < 0 || (req.View == "worker") != (req.WorkID != "") || (req.Parent != "" && req.View != "work") {
		return nil, projects.ErrInvalid
	}
	store := r.host.workerAgents.store
	switch req.View {
	case "channels":
		links, err := store.ChannelLinks(ctx, owner, project)
		if err != nil {
			return nil, err
		}
		return projectPage(links, req.Offset), nil
	case "skills", "mcp_connections", "agent_plugins", "worker_agents":
		if req.View == "worker_agents" {
			snapshot, ok := toolAuthorizationSnapshotFromContext(ctx)
			if !ok || snapshot.PermissionType != FlowerPermissionFullAccess || !r.projectMutationAllowed() {
				return nil, automation.ErrUnauthorized
			}
		}
		rows, err := r.host.projectCatalog(r.sessionMeta, req.View)
		return projectPage(rows, req.Offset), err
	case "decisions":
		return store.Decisions(ctx, owner, project, 20, req.Offset)
	case "worker":
		return store.ProjectWorker(ctx, owner, project, req.WorkID)
	case "workers":
		return store.ActiveWorkers(ctx, owner, project)
	case "work":
		items, err := store.WorkItems(ctx, owner, project)
		if req.Parent != "" {
			items = slices.DeleteFunc(items, func(item projects.WorkItem) bool { return item.Parent != req.Parent })
		}
		return projectPage(items, req.Offset), err
	case "resource_catalog":
		if r.host.projectResources == nil {
			return nil, projects.ErrMissing
		}
		resources, err := r.host.projectResources(ctx)
		return projectPage(resources, req.Offset), err
	case "automations":
		if r.host.automation == nil {
			return nil, projects.ErrMissing
		}
		workflows, err := r.host.automation.ListOverview(ctx, projectFlowOwner(owner, project))
		if err != nil {
			return nil, err
		}
		summaries := []map[string]any{}
		for _, flow := range workflows {
			summaries = append(summaries, map[string]any{"id": flow.ID, "title": flow.Definition.Title, "revision": flow.Revision, "published_revision": flow.PublishedRevision, "role_origin": flow.RoleOrigin, "activity": flow.Activity, "active_runs": flow.ActiveRuns, "archived": flow.Archived})
		}
		return projectPage(summaries, req.Offset), nil
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		return nil, err
	}
	var page map[string]any
	switch req.View {
	case "team":
		for index := range workspace.Roles {
			workspace.Roles[index].Soul = ""
		}
		page = projectPage(workspace.Roles, req.Offset)
		page["project_extensions"] = workspace.Extensions
		if auth, ok := toolAuthorizationSnapshotFromContext(ctx); ok && auth.PermissionType != FlowerPermissionReadonly && r.canProposeDelivery() && r.allowsBuiltinCapability("project_prepare_delivery") {
			load := r.host.workerAgents.workerLoad(project)
			routes := map[string]any{}
			for _, role := range page["items"].([]projects.Role) {
				if role.Manager || role.Disabled {
					continue
				}
				routes[role.ID] = routingFacts(role.ID, workspace.Execution.Route(role.ID, role.WorkerAgents), load)
			}
			page["worker_routing"] = routes
		}
	case "repositories":
		page = projectPage(workspace.Repositories, req.Offset)
	case "remotes":
		page = projectPage(workspace.Remotes, req.Offset)
	case "materials":
		page = projectPage(workspace.Materials, req.Offset)
	case "apps":
		page = projectPage(workspace.Apps, req.Offset)
	case "resources":
		page = projectPage(workspace.Resources, req.Offset)
	default:
		return nil, projects.ErrInvalid
	}
	page["project"] = workspace.Project
	return page, nil
}

func (r *run) manageProject(ctx context.Context, owner session.PersonalDataOwner, project string, args map[string]any) (any, error) {
	var req struct {
		Action   string   `json:"action"`
		Role     string   `json:"role_id"`
		Item     string   `json:"work_item_id"`
		Run      string   `json:"work_id"`
		Evidence string   `json:"evidence"`
		Goal     string   `json:"goal"`
		Criteria string   `json:"acceptance_criteria"`
		Note     string   `json:"note"`
		Workflow string   `json:"workflow_id"`
		URL      string   `json:"url"`
		Channel  string   `json:"channel_id"`
		Platform string   `json:"platform"`
		Target   string   `json:"target"`
		Senders  []string `json:"senders"`
		Mention  string   `json:"mention"`
		projects.Change
	}
	if decodeAutomationArgs(args, &req) != nil || strings.TrimSpace(req.RequestID) == "" || len(req.RequestID) > 128 || req.Material != nil {
		return nil, projects.ErrInvalid
	}
	store := r.host.workerAgents.store
	change := req.Change
	change.RequestID = projectRequest(project, req.RequestID)
	receipt := map[string]any{"action": req.Action, "request_id": req.RequestID}
	action, object := "", ""
	switch req.Action {
	case "prepare_channel":
		if r.sessionMeta.RestoredPersonalOwner != nil || !r.projectMutationAllowed() {
			return nil, automation.ErrUnauthorized
		}
		if req.Role == "" {
			workspace, err := store.Workspace(ctx, owner, project)
			if err != nil {
				return nil, err
			}
			for _, member := range workspace.Roles {
				if member.Manager && !member.Disabled {
					req.Role = member.ID
					break
				}
			}
		}
		plan := projects.ChannelPlan{Platform: req.Platform, Target: req.Target, Role: req.Role, Senders: req.Senders, Mention: req.Mention}
		if err := store.PrepareChannel(ctx, owner, project, change.RequestID, plan); err != nil {
			return nil, err
		}
		receipt["channel_id"], receipt["state"], receipt["role_id"] = change.RequestID, "awaiting_user_connection", req.Role
		return receipt, nil
	case "route_channel":
		if r.sessionMeta.RestoredPersonalOwner != nil || !r.projectMutationAllowed() || req.Role == "" {
			return nil, automation.ErrUnauthorized
		}
		links, err := store.ChannelLinks(ctx, owner, project)
		if err != nil {
			return nil, err
		}
		for _, link := range links {
			if link.ID == req.Channel && link.Account != "" && link.Role != "" && link.Revision == req.Revision {
				if link.Role != req.Role {
					if err := store.SetChannel(ctx, owner, project, link.ID, req.Role, link.Revision); err != nil {
						return nil, err
					}
				}
				receipt["channel_id"], receipt["role_id"] = link.ID, req.Role
				return receipt, nil
			}
		}
		return nil, projects.ErrConflict
	case "record_decision":
		return receipt, store.RecordDecision(ctx, owner, project, r.threadID, change.RequestID, req.Note)
	case "update_work":
		return receipt, store.UpdateWork(ctx, owner, project, r.threadID, req.Item, req.Goal, req.Criteria, req.Revision)
	case "accept_work":
		item, err := store.ProjectWorkItem(ctx, owner, project, req.Item)
		if err != nil {
			return nil, err
		}
		if err := r.checkDeliveryAcceptance(ctx, owner, project, item, req.Run); err != nil {
			return nil, err
		}
		return receipt, store.ManagerAccept(ctx, owner, project, r.threadID, req.Item, req.Run, req.Evidence)
	case "cancel_worker":
		worker, err := store.ProjectWorker(ctx, owner, project, req.Run)
		if err != nil {
			return nil, err
		}
		cancelled, err := r.host.workerAgents.Cancel(worker.ID, worker.ThreadID, project)
		receipt["cancellation_requested"] = cancelled
		return receipt, err
	case "archive_automation":
		if r.host.automation == nil {
			return nil, projects.ErrMissing
		}
		_, err := r.host.automation.Archive(ctx, projectFlowOwner(owner, project), req.Workflow, req.Revision)
		return receipt, err
	case "create_role", "update_role":
		if (req.Action == "update_role") != (req.Role != "") {
			return nil, projects.ErrInvalid
		}
		if req.Role != "" {
			workspace, err := store.Workspace(ctx, owner, project)
			if err != nil {
				return nil, err
			}
			index := slices.IndexFunc(workspace.Roles, func(role projects.Role) bool { return role.ID == req.Role && !role.Manager })
			if index < 0 {
				return nil, ErrProjectThreadScope
			}
			role := workspace.Roles[index]
			if slices.Contains(change.WorkerAgents, projects.NativeWorker) && !slices.Contains(role.WorkerAgents, projects.NativeWorker) {
				return nil, ErrProjectThreadScope
			}
			if change.Name == "" {
				change.Name = role.Name
			}
			if change.Soul == "" {
				change.Soul = role.Soul
			}
		}
		if !validProjectExtensions(r.sessionMeta, change, r.host.projectCatalog) {
			return nil, projects.ErrInvalid
		}
		action, object = "roles", req.Role
		receipt["role_id"] = object
		if object == "" {
			receipt["role_id"] = projects.CreatedRoleID(project, change.RequestID)
		}
	case "edit_project":
		action = "edit"
	case "add_repository":
		if r.scope == nil {
			return nil, ErrProjectThreadScope
		}
		resolved, err := r.scope.Resolve(change.Path, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true})
		if err != nil || !resolved.Permissions.Read {
			return nil, ErrProjectThreadScope
		}
		change.Path = resolved.RealAbs
		action = "repositories"
	case "add_link":
		action = "materials"
		change.Material = &projects.MaterialInput{Kind: "link", URL: req.URL}
	case "link_app":
		action = "apps"
	case "unlink_app":
		action, object = "app-remove", change.PluginInstanceID
		change.PluginInstanceID = ""
	case "link_resource":
		if r.host.projectResources == nil {
			return nil, projects.ErrMissing
		}
		resources, err := r.host.projectResources(ctx)
		if err != nil {
			return nil, err
		}
		if !slices.ContainsFunc(resources, func(item ProjectResource) bool {
			return item.Owner == change.ResourceOwner && item.ID == change.ResourceID
		}) {
			return nil, projects.ErrMissing
		}
		action = "resources"
	case "unlink_resource":
		action = "resource-remove"
	default:
		return nil, projects.ErrInvalid
	}
	if _, err := store.Apply(ctx, owner, project, action, object, change); err != nil {
		return nil, err
	}
	receipt["revision"] = change.Revision + 1
	return receipt, nil
}
