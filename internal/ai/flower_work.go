package ai

import (
	"context"
	"errors"
	"fmt"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/flowerwork"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/session"
)

// These declarations are the single catalog of work-scoped tools, skills and
// handoffs. Domain adapters below resolve only live ownership and context.
var flowerWorkProfiles = []flowerwork.Profile{
	{ID: "plugin.author", ToolPrefixes: []string{"plugin_author_"}, Skills: []string{pluginAuthoringSkillName}, ResultContract: flowerwork.ResultContract{Kind: "author-artifact", SubmissionTool: "plugin_author_build", Description: "ReDevPlugin validates and retains immutable packages. Preview, installation review and grants are separate."}, Guidance: "This is a dedicated plugin creation conversation. Read the redeven-plugin-authoring skill and plugin_author_get_status before editing. Discuss requirements or implement as requested. Use the managed source directory and plugin_author_build; the workspace shows retained artifacts and handles preview and installation review."},
	{ID: "tessiven.design", ToolPrefixes: []string{"tessiven_"}, Skills: []string{tessivenSkillName}, ResultContract: flowerwork.ResultContract{Kind: "canvas-version", Description: "Tessiven validates immutable canvas versions. Read the current version before saving or applying exact edits."}},
	{ID: "automation.design", ToolNames: []string{"automation_read_schema", "automation_read_definition", "automation_edit_definition"}, ResultContract: flowerwork.ResultContract{Kind: "workflow-definition", SubmissionTool: "automation_edit_definition", Description: "Automation validates revision-bound drafts. Saving never enables scheduling or grants execution."}, Guidance: "Design this workflow using automation_read_schema, automation_read_definition and automation_edit_definition. Read the outline for context, then exact scoped fields. Edit the smallest necessary fields/text fragments; node paths contain each ancestor block ID and the local node ID. Batch related graph changes atomically. Preserve unrelated values, references and stable IDs. Use the exact revision read and a stable request_id; retry an uncertain response only with identical arguments. Conflicts require rereading. Creating a draft never enables a schedule or grants permission. Use format 2: trigger, task, parallel, condition, loop and wait. Business work is always a task, never a report/delivery/summary node. Parallel and loop blocks contain recursive steps. Conditions need true and false dependency branches. Runs have independent workspaces and versioned shared context; add references instead of embedding file contents in instructions. Keep an empty canvas empty until the user supplies a goal. Read the complete schema before editing. Read and resolve publication validation issues returned by the tools before reporting a ready design; incomplete drafts are saved without granting execution."},
	{ID: "automation.execute", ToolNames: []string{"automation_read_context", "automation_contribute", "automation_submit_result"}, ResultContract: automation.NodeResultContract, Guidance: "Execute only the assigned node. Read shared context as needed, contribute supported findings and submit the structured result with automation_submit_result. Do not modify the workflow or start other runs."},
	{ID: "plugin.analyze", ToolNames: []string{"automation_read_context", "automation_contribute", "automation_submit_result"}, ResultContract: automation.NodeResultContract, Guidance: "Analyze only the assigned plugin work using its provided materials. Read shared context as needed, contribute supported findings and submit the structured result with automation_submit_result. Do not modify the workflow or start other runs."},
}

func flowerWorkProfile(id string) flowerwork.Profile {
	for _, profile := range flowerWorkProfiles {
		if profile.ID == id {
			return profile
		}
	}
	panic("unregistered Flower work profile: " + id)
}

func flowerWorkToolAllowed(work *flowerwork.Resolved, name string) bool {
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
	_ = registry.Register("plugin", flowerwork.AdapterFunc(func(ctx context.Context, meta *session.Meta, thread string) (*flowerwork.Resolved, error) {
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
		return &flowerwork.Resolved{Binding: flowerwork.Binding{Kind: "plugin", ID: d.ID, ThreadID: thread, Revision: fmt.Sprint(d.Revision), Title: d.Title, Scope: d.WorkspaceID}, Profile: flowerWorkProfile("plugin.author")}, nil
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
		owner, err := automation.OwnerFromSession(meta)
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
			brief, err := r.host.automation.Brief(ctx, owner, b.RunID)
			if err != nil {
				return nil, err
			}
			if w.Plugin != nil {
				result.Binding.Kind = "automation"
				result.Binding.Title = w.Definition.Title
				result.Profile = flowerWorkProfile("plugin.analyze")
			} else {
				result.Profile = flowerWorkProfile("automation.execute")
			}
			result.Context = []flowerwork.Context{{Key: "workflow_context", Title: "Shared workflow context", Text: brief}}
		} else {
			result.Profile.Guidance += " Design in thread scratch only. There is no project directory. Use only explicitly bound local inputs; if one is required, ask the user to select it in workflow settings. Public research needs no local input. Export is selected separately by the user at publication."
		}
		return result, nil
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
