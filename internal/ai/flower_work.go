package ai

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/flowerwork"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/session"
)

// These declarations are the single catalog of work-scoped tools, skills and
// handoffs. Domain adapters below resolve only live ownership and context.
var flowerWorkProfiles = []flowerwork.Profile{
	{ID: "app.author", ToolPrefixes: []string{"app_author_"}, Skills: []string{pluginAuthoringSkillName}, ResultContract: flowerwork.ResultContract{Kind: "author-artifact", SubmissionTool: "app_author_build", Description: "ReDevPlugin validates and retains immutable packages. Preview, installation review and grants are separate."}, Guidance: "This is a dedicated app creation conversation. Read the redeven-app-authoring skill and app_author_get_status before editing. Discuss requirements or implement as requested. Use the managed source directory and app_author_build; the workspace shows retained artifacts and handles preview and installation review."},
	{ID: "tessiven.design", ToolPrefixes: []string{"tessiven_"}, Skills: []string{tessivenSkillName}, ResultContract: flowerwork.ResultContract{Kind: "canvas-version", Description: "Tessiven validates immutable canvas versions. Read the current version before saving or applying exact edits."}},
	{ID: "automation.design", ToolNames: []string{"automation_read_schema", "automation_read_definition", "automation_edit_definition"}, Skills: []string{"redeven-automation-authoring"}, ResultContract: flowerwork.ResultContract{Kind: "workflow-definition", SubmissionTool: "automation_edit_definition", Description: "Automation validates revision-bound drafts. Saving never enables scheduling or grants execution."}, Guidance: "Use skill_use to read the redeven-automation-authoring skill before designing or editing this workflow."},
	{ID: "automation.execute", ToolNames: []string{"automation_read_context", "automation_contribute", "automation_submit_result"}, ResultContract: automation.NodeResultContract, Guidance: "Execute only the assigned node. For predecessor results, index with dependencies=true and kind=result, then read the matching body by ID. Confirmed results are shared automatically. Reserve automation_contribute for distinct findings or decisions. Do not modify the workflow or start other runs."},
	{ID: "app.analyze", ToolNames: []string{"automation_read_context", "automation_contribute", "automation_submit_result"}, ResultContract: automation.NodeResultContract, Guidance: "Analyze only the assigned app work using its provided materials. Read shared context as needed, contribute supported findings and submit the structured result with automation_submit_result. Do not modify the workflow or start other runs."},
	{ID: "project.role", ToolNames: []string{"worker_agent_delegate", "worker_agent_manage", "worker_agent_report", "project_automation_create", "project_inspect", "project_resources", "project_manage", "project_assign", "project_prepare_delivery"}, ResultContract: flowerwork.ResultContract{Kind: "project-work", Description: "The role owns the response. Relay outcomes by work ID. Receipt alone is not verification."}},
}

func (r *run) projectCoordinator(ctx context.Context) (bool, error) {
	_, found, err := r.projectRoleBinding(ctx)
	return found, err
}

func (r *run) projectRoleBinding(ctx context.Context) (ProjectThreadBinding, bool, error) {
	if r == nil || r.host.projectThreads == nil {
		return ProjectThreadBinding{}, false, nil
	}
	thread := r.host.authorityThreadID
	if thread == "" {
		thread = r.threadID
	}
	if thread == "" {
		return ProjectThreadBinding{}, false, nil
	}
	return r.host.projectThreads.Thread(ctx, r.sessionMeta.PersonalOwner(), thread)
}

func flowerWorkProfile(id string) flowerwork.Profile {
	for _, profile := range flowerWorkProfiles {
		if profile.ID == id {
			return profile
		}
	}
	panic("unregistered Redi work profile: " + id)
}

func flowerWorkToolAllowed(work *flowerwork.Resolved, name string) bool {
	if work != nil && work.Binding.Kind == "project.role" {
		return name == "user_ask" || work.Profile.AllowsTool(name) && flowerWorkProfile("project.role").AllowsTool(name)
	}
	scoped := false
	for _, profile := range flowerWorkProfiles {
		scoped = scoped || profile.AllowsTool(name)
	}
	return !scoped || work != nil && work.Profile.AllowsTool(name)
}

func scopedFlowerSkills(catalog []SkillMeta, work *flowerwork.Resolved) []SkillMeta {
	var profile flowerwork.Profile
	if work != nil {
		profile = work.Profile
	}
	out := make([]SkillMeta, 0, len(catalog))
	for _, skill := range catalog {
		if work != nil && work.Binding.Kind == "project.role" {
			if !projectRoleAllowsSkill(profile, skill) {
				continue
			}
			out = append(out, skill)
			continue
		}
		if profile.AllowsSkill(skill.Name, flowerWorkProfiles) {
			out = append(out, skill)
		}
	}
	return out
}

func (r *run) resolveFlowerWork(ctx context.Context) (*flowerwork.Resolved, error) {
	if r == nil {
		return nil, nil
	}
	registry := flowerwork.New()
	_ = registry.Register("app", flowerwork.AdapterFunc(func(ctx context.Context, meta *session.Meta, thread string) (*flowerwork.Resolved, error) {
		if r.host.pluginCreation == nil {
			return nil, nil
		}
		owner, err := plugincreation.OwnerFromSession(meta)
		if err != nil {
			return nil, nil
		}
		d, err := r.host.pluginCreation.Store.ForThread(ctx, owner, thread)
		if errors.Is(err, plugincreation.ErrNotFound) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		if d.Lifecycle != "active" {
			return nil, nil
		}
		return &flowerwork.Resolved{Binding: flowerwork.Binding{Kind: "app", ID: d.ID, ThreadID: thread, Revision: fmt.Sprint(d.Revision), Title: d.Title, Scope: d.WorkspaceID}, Profile: flowerWorkProfile("app.author")}, nil
	}))
	_ = registry.Register("tessiven", flowerwork.AdapterFunc(func(ctx context.Context, meta *session.Meta, thread string) (*flowerwork.Resolved, error) {
		if r.host.tessivenCanvasID == "" {
			return nil, nil
		}
		body, err := systemSkillFS.ReadFile("system_skills/redeven-tessiven/SKILL.md")
		if err != nil {
			return nil, err
		}
		profile := flowerWorkProfile("tessiven.design")
		profile.Guidance = string(body)
		return &flowerwork.Resolved{Binding: flowerwork.Binding{Kind: "tessiven", ID: r.host.tessivenCanvasID, ThreadID: thread, Scope: r.host.tessivenCanvasID}, Profile: profile}, nil
	}))
	_ = registry.Register("automation", flowerwork.AdapterFunc(func(ctx context.Context, meta *session.Meta, thread string) (*flowerwork.Resolved, error) {
		if r.host.automation == nil {
			return nil, nil
		}
		owner, err := automationOwnerForContext(ctx, meta)
		if err != nil {
			return nil, nil
		}
		w, b, err := r.host.automation.WorkflowForThread(ctx, owner, thread)
		if errors.Is(err, automation.ErrNotFound) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		result := &flowerwork.Resolved{Binding: flowerwork.Binding{Kind: "automation", ID: w.ID, ThreadID: thread, Revision: fmt.Sprint(w.Revision), Title: w.Definition.Title, Scope: b.RunID}, Profile: flowerWorkProfile("automation.design")}
		if b.RunID != "" {
			run, err := r.host.automation.Run(ctx, owner, b.RunID)
			if err != nil {
				return nil, err
			}
			if r.host.automationAuthorize == nil {
				return nil, automation.ErrUnauthorized
			}
			if _, err = r.host.automationAuthorize(ctx, owner, run); err != nil {
				return nil, err
			}
			brief := run.Changes(b.AttemptID)
			if w.Plugin != nil {
				result.Binding.Kind = "automation"
				result.Binding.Title = w.Definition.Title
				result.Profile = flowerWorkProfile("app.analyze")
			} else {
				result.Profile = flowerWorkProfile("automation.execute")
			}
			result.Context = []flowerwork.Context{{Key: "workflow_context", Title: "Shared workflow context", Text: brief}}
		}
		return result, nil
	}))
	_ = registry.Register("project.role", flowerwork.AdapterFunc(func(ctx context.Context, meta *session.Meta, thread string) (*flowerwork.Resolved, error) {
		if r.host.projectThreads == nil {
			return nil, nil
		}
		binding, found, err := r.host.projectThreads.Thread(ctx, meta.PersonalOwner(), thread)
		if err != nil || !found {
			return nil, err
		}
		if binding.Disabled {
			return nil, ErrProjectThreadScope
		}
		profile := flowerWorkProfile("project.role")
		profile.SkillIDs = slices.Clone(binding.RoleSkills)
		profile.PluginRevisions = make(map[string]int64, len(binding.RolePlugins))
		for _, plugin := range binding.RolePlugins {
			profile.PluginRevisions[plugin.ID] = plugin.Revision
		}
		profile.WorkerAgents = slices.Clone(binding.RoleWorkers)
		profile.ToolNames = nil
		if !binding.Archived {
			profile.ToolNames = []string{"worker_agent_manage"}
		}
		if manager := r.host.workerAgents; manager != nil && manager.store != nil {
			available, err := manager.store.HasWorkerReport(ctx, meta.PersonalOwner(), binding.ProjectID, binding.RoleID, thread)
			if err != nil {
				return nil, err
			}
			if !available && binding.WorkItemID == "" && session.AllowsProcessLaunch(meta) {
				available, err = manager.store.HasFollowableReport(ctx, meta.PersonalOwner(), binding.ProjectID, binding.RoleID)
				if err != nil {
					return nil, err
				}
			}
			if available {
				profile.ToolNames = append(profile.ToolNames, "worker_agent_report")
			}
		}
		if binding.WorkItemID == "" && !binding.Delivery && !binding.Archived && r.host.automation != nil {
			profile.ToolNames = append(profile.ToolNames, "project_automation_create")
		}
		if !binding.Archived && (!binding.Delivery || len(binding.RoleWorkers) > 0) {
			profile.ToolNames = append(profile.ToolNames, "worker_agent_delegate")
		}
		if !binding.Delivery && !binding.Archived && r.projectToolRoot() {
			if binding.WorkItemID == "" && r.canProposeDelivery() {
				profile.ToolNames = append(profile.ToolNames, "project_prepare_delivery")
			}
			profile.ToolNames = append(profile.ToolNames, "project_resources")
		}
		if binding.Manager && binding.WorkItemID == "" && !binding.Delivery && !binding.Archived && r.projectToolRoot() {
			profile.ToolNames = append(profile.ToolNames, "project_inspect")
			if r.projectMutationAllowed() {
				profile.ToolNames = append(profile.ToolNames, "project_manage", "project_assign")
			}
		}
		if _, reports := r.toolAllowlist["worker_agent_report"]; reports && len(r.toolAllowlist) == 1 {
			profile.ToolNames = slices.DeleteFunc(profile.ToolNames, func(name string) bool { return name != "worker_agent_report" })
		}
		profile.Guidance = "Role: " + binding.RoleName + "\nRole preferences (not authority):\n" + binding.RoleSoul
		return &flowerwork.Resolved{
			Binding: flowerwork.Binding{Kind: "project.role", ID: binding.RoleID, ThreadID: thread, Revision: strconv.FormatInt(binding.RoleVersion, 10), Title: binding.RoleName, Scope: binding.ProjectID},
			Profile: profile,
		}, nil
	}))
	meta := r.sessionMeta
	if meta == nil {
		meta = &session.Meta{}
	}
	thread := r.host.authorityThreadID
	if thread == "" {
		thread = r.threadID
	}
	if thread == "" {
		return nil, nil
	}
	return registry.Resolve(ctx, meta, thread)
}
