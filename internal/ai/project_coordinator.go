package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"

	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/projects"
)

var coordinatorOperations = map[string]string{
	"worker_start": "worker_agent_delegate", "worker_continue": "worker_agent_delegate",
	"work_lookup": "worker_agent_manage", "worker_control": "worker_agent_manage", "worker_result": "worker_agent_report",
	"capability_lookup": "project_resources", "role_delegate": "project_assign",
	"project_inspect": "project_inspect", "project_manage": "project_manage",
	"project_prepare_delivery": "project_prepare_delivery", "project_automation_create": "project_automation_create",
}

func coordinatorSurface(operations []ToolDef, binding ProjectThreadBinding) ([]ToolDef, error) {
	general := binding.WorkItemID == "" && !binding.Delivery && !binding.Archived
	native := slices.Contains(binding.RoleWorkers, projects.NativeWorker) && !binding.Delivery
	canDelegate := slices.ContainsFunc(operations, func(def ToolDef) bool { return def.Name == "worker_agent_delegate" })
	var surface []ToolDef
	canManage := slices.ContainsFunc(operations, func(def ToolDef) bool { return def.Name == "worker_agent_manage" })
	for _, operation := range operations {
		var schema map[string]any
		if err := json.Unmarshal(operation.InputSchema, &schema); err != nil {
			return nil, ErrProjectThreadScope
		}
		fields, ok := schema["properties"].(map[string]any)
		if !ok {
			return nil, ErrProjectThreadScope
		}
		add := func(name, description string, props map[string]any, required ...string) {
			def := operation
			def.Name = name
			def.Presentation = aitools.MustPresentationSpec(name)
			def.Description = description
			if props != nil {
				input := map[string]any{"type": "object", "properties": props, "additionalProperties": false}
				if len(required) > 0 {
					input["required"] = required
				}
				def.InputSchema = toolSchemaRaw(input)
			}
			if name == "work_lookup" {
				def.Mutating, def.RequiresApproval = false, false
				def.Capabilities = []ToolCapabilityClass{ToolCapabilityReadonlyLocal}
				def.Visibility = ToolVisibilitySharedReadonly
			}
			surface = append(surface, def)
		}
		switch operation.Name {
		case "worker_agent_delegate":
			fields["repository_id"] = map[string]any{"type": "string", "description": "Exact linked checkout ID. Omit for independent, repository-free work."}
			if !native {
				for _, field := range []string{"materials", "resource_ids", "extensions", "use_web"} {
					delete(fields, field)
				}
			}
			if len(binding.RoleSkills)+len(binding.RolePlugins)+len(binding.RoleMCP) == 0 {
				delete(fields, "extensions")
			}
			if !binding.Delivery {
				delete(fields, "verification_command")
				delete(fields, "returned_sha256")
			}
			add("worker_continue", "Dispatch only an existing linked item. Keep its exact scope and Worker. For a deliberate follow-up, review the terminal result and pass its previous_run_id. Never replay a running or uncertain attempt.", fields, "work_item_id", "task")
			if general && canManage {
				start := maps.Clone(fields)
				for _, key := range []string{"work_item_id", "previous_run_id", "returned_sha256", "verification_command"} {
					delete(start, key)
				}
				start["goal"] = map[string]any{"type": "string", "minLength": 1, "maxLength": 512}
				start["acceptance_criteria"] = map[string]any{"type": "string", "minLength": 1, "maxLength": 2048}
				add("worker_start", "Record and dispatch one new independent outcome. Provide the bounded assignment and observable success criteria. Never use for assigned work, a follow-up or a change needing approval.", start, "goal", "acceptance_criteria", "task")
			}
		case "worker_agent_manage":
			actions := []string{"cancel", "accept"}
			description := "Cancel by work_id or accept the latest completed, reviewed run with concrete evidence. A verified group parent needs work_item_id instead."
			if general {
				add("work_lookup", "Find work belonging to this role across conversations. Page by offset or request criteria and state for an already linked work_item_id. No chat history or new grants. Do not poll.", map[string]any{"offset": fields["offset"], "work_item_id": fields["work_item_id"]})
				actions = append(actions, "open", "follow", "note")
				description += " Open a coordination parent with goal and acceptance_criteria. Follow an existing item by work_item_id before continuing it here. A note on a running work_id is saved for review, not live steering."
			} else {
				for _, key := range []string{"note", "goal", "acceptance_criteria", "repository_id"} {
					delete(fields, key)
				}
			}
			delete(fields, "offset")
			fields["action"] = map[string]any{"type": "string", "enum": actions}
			add("worker_control", description, fields, "action")
		case "worker_agent_report":
			delete(fields, "action")
			add("worker_result", "Read retained output only for a terminal work_id. For more pages use next_after_seq as after_seq. The runtime records receipt on the final page. Receipt is not acceptance. Never poll.", fields, "work_id")
		case "project_resources":
			views := []string{"materials", "infrastructure"}
			if general {
				views = append(views, "repositories")
			}
			if native && canDelegate && len(binding.RoleSkills)+len(binding.RolePlugins)+len(binding.RoleMCP) > 0 {
				views = append(views, "extensions")
			}
			fields["view"] = map[string]any{"type": "string", "enum": views}
			add("capability_lookup", "Look up authorized routing metadata, never contents. Use exact IDs and digests for materials, resource IDs for infrastructure and only needed extension keys for a Redi Worker. Page by offset.", fields, "view")
		case "project_assign":
			if !general || !binding.Manager {
				return nil, ErrProjectThreadScope
			}
			add("role_delegate", operation.Description, nil)
		case "project_inspect", "project_manage", "project_automation_create", "project_prepare_delivery":
			surface = append(surface, operation)
		default:
			return nil, ErrProjectThreadScope
		}
	}
	return surface, nil
}

type coordinationCommandKey struct{}

func coordinationAuthorization(ctx context.Context, toolID, operation string) (floretToolExecutionAuthorization, bool) {
	if name, ok := ctx.Value(coordinationCommandKey{}).(string); ok {
		if coordinatorOperations[name] != operation && !(name == "worker_start" && operation == "worker_agent_manage") {
			return floretToolExecutionAuthorization{}, false
		}
		return floretToolExecutionAuthorizationFromContext(ctx, toolID, name)
	}
	return floretToolExecutionAuthorizationFromContext(ctx, toolID, operation)
}

func (runner *run) coordinate(ctx context.Context, toolID, name string, payload map[string]any) (any, error) {
	operation := coordinatorOperations[name]
	snapshot, ok := toolAuthorizationSnapshotFromContext(ctx)
	if !ok || operation == "" || !slices.Contains(snapshot.FloretToolNames, name) {
		return nil, ErrProjectThreadScope
	}
	work, err := runner.resolveFlowerWork(ctx)
	if err != nil || work == nil || work.Binding.Kind != "project.role" || work.Binding.ThreadID != runner.threadID || !flowerWorkToolAllowed(work, operation) || !runner.allowsBuiltinCapability(operation) {
		return nil, ErrProjectThreadScope
	}
	ctx = context.WithValue(ctx, coordinationCommandKey{}, name)
	switch name {
	case "worker_start":
		if !flowerWorkToolAllowed(work, "worker_agent_manage") || !runner.allowsBuiltinCapability("worker_agent_manage") || snapshot.PermissionType != FlowerPermissionFullAccess || runner.toolTargetPolicy.requiresExplicitTarget() || developmentRequest(runner.sessionMeta) != "" {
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
		opened, err := runner.manageProjectWorker(ctx, runner.sessionMeta, toolID, "worker_agent_manage", create)
		if err != nil {
			return nil, err
		}
		assignment := cloneAnyMap(payload)
		assignment["work_item_id"] = opened["work_item_id"]
		receipt, err := runner.delegateProjectWorker(ctx, toolID, assignment)
		if err != nil {
			return nil, fmt.Errorf("work_item_id=%s recorded; check its state before any further action, do not recreate or replay: %w", opened["work_item_id"], err)
		}
		return receipt, nil
	case "worker_continue":
		if snapshot.PermissionType != FlowerPermissionFullAccess {
			return nil, ErrProjectThreadScope
		}
		return runner.delegateProjectWorker(ctx, toolID, payload)
	case "worker_result", "work_lookup":
		if _, specified := payload["action"]; specified {
			return nil, projects.ErrInvalid
		}
		payload = cloneAnyMap(payload)
		if name == "worker_result" {
			payload["action"] = "read_output"
		} else {
			payload["action"] = "list"
		}
		return runner.manageProjectWorker(ctx, runner.sessionMeta, toolID, operation, payload)
	case "worker_control":
		if strings.TrimSpace(anyToString(payload["action"])) == "list" {
			return nil, projects.ErrInvalid
		}
		return runner.manageProjectWorker(ctx, runner.sessionMeta, toolID, operation, payload)
	case "role_delegate", "capability_lookup":
		return runner.executeProjectTool(ctx, toolID, operation, payload)
	}
	return nil, ErrProjectThreadScope
}
