package ai

import (
	"context"
	"fmt"
	"strconv"
	"strings"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/automation/schedule"
	"github.com/floegence/redeven/internal/session"
)

func (r *run) canCreateRoleAutomation() bool {
	return r.host.automation != nil && r.host.automationModelValidator != nil && r.host.projectThreads != nil &&
		r.threadID != "" && r.threadID == r.host.authorityThreadID && r.subagentDepth == 0 && !r.noUserInteraction && !r.toolTargetPolicy.requiresExplicitTarget() &&
		r.sessionMeta != nil && r.sessionMeta.CanRead && session.AllowsProcessLaunch(r.sessionMeta) && r.sessionMeta.EndpointID == r.endpointID
}

func (r *run) createRoleAutomation(ctx context.Context, toolID string, args map[string]any) (map[string]any, error) {
	snapshot, approved := toolAuthorizationSnapshotFromContext(ctx)
	auth, authorized := floretToolExecutionAuthorizationFromContext(ctx, toolID, "project_automation_create")
	if !r.canCreateRoleAutomation() || !approved || snapshot.PermissionType != FlowerPermissionFullAccess || !authorized || auth.effectAttemptID == "" || !auth.approvalSatisfied || auth.decision != ApprovalDecisionAllow {
		return nil, automation.ErrUnauthorized
	}
	work, err := r.resolveFlowerWork(ctx)
	if err != nil || work == nil || work.Binding.Kind != "project.role" || work.Binding.ThreadID != r.threadID || !work.Profile.AllowsTool("project_automation_create") || !r.allowsBuiltinCapability("project_automation_create") {
		return nil, ErrProjectThreadScope
	}
	personal := r.sessionMeta.PersonalOwner()
	if scope, present := projectThreadScope(ctx); present && (scope.ProjectID != work.Binding.Scope || scope.Owner != personal) {
		return nil, ErrProjectThreadScope
	}
	request, definition, err := roleAutomationDefinition(args, r.currentModelID)
	if err != nil {
		return nil, err
	}
	validate, err := r.host.automationModelValidator(ctx, r.sessionMeta)
	if err != nil {
		return nil, err
	}
	if issues := validate(definition); len(issues) != 0 {
		return nil, fmt.Errorf("automation requires a background model: %s", issues[0].Code)
	}
	binding, found, err := r.host.projectThreads.Thread(ctx, personal, r.threadID)
	if err != nil || !found || binding.Archived || binding.Disabled || binding.ThreadID != r.threadID || binding.ProjectID != work.Binding.Scope || binding.RoleID != work.Binding.ID || strconv.FormatInt(binding.RoleVersion, 10) != work.Binding.Revision {
		return nil, ErrProjectThreadScope
	}
	owner := automation.Owner{User: personal.User, Environment: personal.Environment, Namespace: personal.Namespace, ProjectID: binding.ProjectID}
	origin := automation.RoleOrigin{RoleID: binding.RoleID, RoleVersion: binding.RoleVersion, ThreadID: binding.ThreadID, WorkItemID: binding.WorkItemID}
	workflow, err := r.host.automation.CreateRoleWorkflow(ctx, owner, request, definition, origin)
	if err != nil {
		return nil, err
	}
	return map[string]any{"workflow_id": workflow.ID, "title": workflow.Definition.Title, "project_id": workflow.ProjectID, "role_origin": workflow.RoleOrigin, "revision": workflow.Revision, "published_revision": workflow.PublishedRevision, "draft": workflow.Revision != workflow.PublishedRevision, "trigger_states": workflow.TriggerStates}, nil
}

func roleAutomationDefinition(args map[string]any, model string) (string, automation.Definition, error) {
	var input struct {
		RequestID string                                `json:"request_id"`
		Title     string                                `json:"title"`
		Goal      string                                `json:"goal"`
		Steps     []struct{ Title, Instruction string } `json:"steps"`
		Daily     *struct {
			Hour, Minute *int
			Timezone     string
		} `json:"daily"`
		Weekly *struct {
			Hour, Minute, Weekday *int
			Timezone              string
		} `json:"weekly"`
	}
	if err := decodeAutomationArgs(args, &input); err != nil || len(input.Steps) < 1 || len(input.Steps) > 16 || strings.TrimSpace(input.Goal) == "" || model == "" {
		return "", automation.Definition{}, automation.ErrInvalid
	}
	trigger := &automation.Trigger{Mode: "manual", Overlap: "skip", Capacity: 1, QueueLimit: 1}
	if weekly := input.Weekly; weekly != nil {
		if input.Daily != nil || weekly.Hour == nil || weekly.Minute == nil || weekly.Weekday == nil {
			return "", automation.Definition{}, automation.ErrInvalid
		}
		trigger.Mode = "schedule"
		trigger.Cadence = &schedule.Cadence{Kind: "weekly", Weekday: *weekly.Weekday, Hour: *weekly.Hour, Minute: *weekly.Minute, Timezone: weekly.Timezone}
	}
	if daily := input.Daily; daily != nil {
		if daily.Hour == nil || daily.Minute == nil {
			return "", automation.Definition{}, automation.ErrInvalid
		}
		trigger.Mode = "schedule"
		trigger.Cadence = &schedule.Cadence{Kind: "daily", Hour: *daily.Hour, Minute: *daily.Minute, Timezone: daily.Timezone}
	}
	definition := automation.Definition{Format: automation.FlowFormat, Title: strings.TrimSpace(input.Title), Goal: strings.TrimSpace(input.Goal), Model: model, MaxConcurrent: 1, TimeoutSeconds: 600,
		Nodes: []automation.Node{{ID: "start", Kind: "trigger", Title: strings.TrimSpace(input.Title), DependsOn: []string{}, Trigger: trigger}}}
	for index, step := range input.Steps {
		definition.Nodes = append(definition.Nodes, automation.Node{ID: fmt.Sprintf("step_%d", index+1), Title: strings.TrimSpace(step.Title), Kind: "task", Instruction: strings.TrimSpace(step.Instruction), DependsOn: []string{definition.Nodes[index].ID}})
	}
	if issues := definition.Validate(); len(issues) != 0 {
		return "", automation.Definition{}, fmt.Errorf("%w: %s %s %s", automation.ErrInvalid, issues[0].NodeID, issues[0].Field, issues[0].Code)
	}
	return input.RequestID, definition, nil
}
