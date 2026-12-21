package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/projects"
)

const projectRoute = "project_route"

var coordinationIntents = map[string]string{
	"worker_agent_delegate": "continue_work", "worker_agent_manage": "work", "worker_agent_report": "review_result",
	"project_assign": "assign_role", "project_inspect": "inspect", "project_resources": "sources", "project_manage": "update_project",
	"project_prepare_delivery": "propose_change", "project_automation_create": "draft_automation",
}

func coordinationGuidance(text string) string {
	for operation, intent := range coordinationIntents {
		text = strings.ReplaceAll(text, operation, intent)
	}
	return text
}

func coordinatorSurface(operations []ToolDef, canStart bool) ([]ToolDef, error) {
	fields := make(map[string]any)
	route := ToolDef{Name: projectRoute, Source: "builtin", Namespace: "builtin.project", Presentation: aitools.MustPresentationSpec(projectRoute), Visibility: ToolVisibilitySharedReadonly, Priority: 100, Capabilities: []ToolCapabilityClass{ToolCapabilityInteraction}, Description: "Send exactly one coordination intent per call. Reply or clarify in normal conversation without any call. Use only the intents listed here. After admissions wait for notices instead of polling."}
	for _, operation := range operations {
		intent, ok := coordinationIntents[operation.Name]
		if !ok {
			return nil, ErrProjectThreadScope
		}
		var schema map[string]any
		if err := json.Unmarshal(operation.InputSchema, &schema); err != nil {
			return nil, err
		}
		schema["description"] = coordinationGuidance(operation.Description)
		fields[intent] = schema
		if operation.Mutating {
			route.Mutating = true
			route.RequiresApproval = true
			route.Visibility = ToolVisibilityStandard
			route.Capabilities = []ToolCapabilityClass{ToolCapabilityDelegation, ToolCapabilityMutation, ToolCapabilityOpenWorld}
		}
	}
	if len(fields) == 0 {
		return nil, nil
	}
	if canStart && fields["continue_work"] != nil && fields["work"] != nil {
		props, ok := fields["continue_work"].(map[string]any)["properties"].(map[string]any)
		if !ok {
			return nil, ErrProjectThreadScope
		}
		start := make(map[string]any)
		for key, value := range props {
			if key != "previous_run_id" && key != "work_item_id" && key != "returned_sha256" && key != "verification_command" {
				start[key] = value
			}
		}
		for _, key := range []string{"goal", "acceptance_criteria"} {
			start[key] = map[string]any{"type": "string", "minLength": 1}
		}
		fields["start_work"] = map[string]any{"type": "object", "description": "One new independent goal and one bounded assignment. Never for an existing, assigned or reviewed item. Use propose_change for a code change needing approval.", "properties": start, "required": []string{"goal", "acceptance_criteria", "task"}, "additionalProperties": false}
	}
	route.InputSchema = toolSchemaRaw(map[string]any{"type": "object", "properties": fields, "minProperties": 1, "maxProperties": 1, "additionalProperties": false})
	return []ToolDef{route}, nil
}

func admitsProjectIntent(schema, args map[string]any) bool {
	fields, _ := schema["properties"].(map[string]any)
	for intent, input := range args {
		_, object := input.(map[string]any)
		return len(args) == 1 && fields[intent] != nil && object
	}
	return false
}

type coordinationCommandKey struct{}

func coordinationAuthorization(ctx context.Context, toolID, operation string) (floretToolExecutionAuthorization, bool) {
	if ctx.Value(coordinationCommandKey{}) == operation {
		return floretToolExecutionAuthorizationFromContext(ctx, toolID, projectRoute)
	}
	return floretToolExecutionAuthorizationFromContext(ctx, toolID, operation)
}

func (runner *run) routeProjectIntent(ctx context.Context, toolID string, args map[string]any) (any, error) {
	if len(args) != 1 {
		return nil, errors.New("specify exactly one coordination intent")
	}
	snapshot, ok := toolAuthorizationSnapshotFromContext(ctx)
	if !ok || !slices.Contains(snapshot.FloretToolNames, projectRoute) {
		return nil, ErrProjectThreadScope
	}
	work, err := runner.resolveFlowerWork(ctx)
	if err != nil || work == nil || work.Binding.Kind != "project.role" || work.Binding.ThreadID != runner.threadID {
		return nil, ErrProjectThreadScope
	}
	allows := func(operation string) bool {
		if !flowerWorkToolAllowed(work, operation) || !runner.allowsBuiltinCapability(operation) {
			return false
		}
		switch operation {
		case "project_inspect", "project_resources", "worker_agent_report", "project_prepare_delivery":
			return true
		default:
			return snapshot.PermissionType == FlowerPermissionFullAccess
		}
	}
	for intent, input := range args {
		payload, ok := input.(map[string]any)
		if !ok {
			return nil, projects.ErrInvalid
		}
		if intent == "start_work" {
			if !allows("worker_agent_manage") || !allows("worker_agent_delegate") || runner.toolTargetPolicy.requiresExplicitTarget() || developmentRequest(runner.sessionMeta) != "" {
				return nil, ErrProjectThreadScope
			}
			binding, found, err := runner.host.projectThreads.Thread(ctx, runner.sessionMeta.PersonalOwner(), runner.threadID)
			if err != nil || !found || binding.WorkItemID != "" || binding.Delivery || binding.Disabled || binding.Archived {
				return nil, ErrProjectThreadScope
			}
			if _, err := workerInputs(payload); err != nil {
				return nil, err
			}
			task := strings.TrimSpace(anyToString(payload["task"]))
			if task == "" || len(task) > workerAgentMaxTaskBytes || payload["work_item_id"] != nil || payload["previous_run_id"] != nil || payload["returned_sha256"] != nil || payload["verification_command"] != nil {
				return nil, projects.ErrInvalid
			}
			create := map[string]any{"action": "open", "goal": payload["goal"], "acceptance_criteria": payload["acceptance_criteria"], "repository_id": payload["repository_id"]}
			opened, err := runner.manageProjectWorker(context.WithValue(ctx, coordinationCommandKey{}, "worker_agent_manage"), runner.sessionMeta, toolID, "worker_agent_manage", create)
			if err != nil {
				return nil, err
			}
			assignment := cloneAnyMap(payload)
			assignment["work_item_id"] = opened["work_item_id"]
			receipt, err := runner.delegateProjectWorker(context.WithValue(ctx, coordinationCommandKey{}, "worker_agent_delegate"), toolID, assignment)
			if err != nil {
				return nil, fmt.Errorf("work_item_id=%s recorded; check its state before any further action, do not recreate or replay: %w", opened["work_item_id"], err)
			}
			return receipt, nil
		}
		for operation, key := range coordinationIntents {
			if key != intent || !allows(operation) {
				continue
			}
			command := context.WithValue(ctx, coordinationCommandKey{}, operation)
			switch operation {
			case "worker_agent_delegate":
				return runner.delegateProjectWorker(command, toolID, payload)
			case "worker_agent_manage", "worker_agent_report":
				return runner.manageProjectWorker(command, runner.sessionMeta, toolID, operation, payload)
			case "project_automation_create":
				return runner.createRoleAutomation(command, toolID, payload)
			default:
				return runner.executeProjectTool(command, toolID, operation, payload)
			}
		}
	}
	return nil, ErrProjectThreadScope
}
