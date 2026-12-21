package ai

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/projects"
)

func TestRoleRouterOnlyOffersAdmittedFunctions(t *testing.T) {
	for _, scenario := range []struct {
		ops, expected []string
		general       bool
	}{
		{[]string{"worker_agent_report"}, []string{"worker_result"}, false},
		{[]string{"worker_agent_delegate", "worker_agent_manage"}, []string{"worker_continue", "worker_control"}, false},
		{[]string{"worker_agent_delegate", "worker_agent_manage"}, []string{"worker_continue", "worker_control", "worker_start", "work_lookup"}, true},
		{[]string{"project_assign", "project_resources"}, []string{"role_delegate", "capability_lookup"}, true},
	} {
		binding := ProjectThreadBinding{Manager: true}
		if !scenario.general {
			binding.WorkItemID = "bound"
		}
		surface, err := coordinatorSurface(filterToolsByNames(builtInToolDefinitions(), scenario.ops), binding)
		if err != nil || len(surface) != len(scenario.expected) {
			t.Fatalf("got %d tools for %v, error %v", len(surface), scenario, err)
		}
		seen := map[string]bool{}
		for _, def := range surface {
			var schema struct {
				Properties           map[string]any
				Required             []string
				AdditionalProperties *bool
			}
			if !slices.Contains(scenario.expected, def.Name) || seen[def.Name] || json.Unmarshal(def.InputSchema, &schema) != nil || schema.AdditionalProperties == nil || *schema.AdditionalProperties || len(schema.Properties) == 0 {
				t.Fatalf("unexpected function %s: %s", def.Name, def.InputSchema)
			}
			seen[def.Name] = true
			switch def.Name {
			case "worker_result":
				if schema.Properties["action"] != nil || !slices.Contains(schema.Required, "work_id") || strings.Contains(string(def.InputSchema), "acknowledge") {
					t.Fatal("receipt is not a model action")
				}
			case "worker_start":
				if schema.Properties["work_item_id"] != nil || schema.Properties["previous_run_id"] != nil || !slices.Contains(schema.Required, "goal") || !slices.Contains(schema.Required, "task") {
					t.Fatal("new assignment inherited an old target")
				}
			case "worker_continue":
				if !slices.Contains(schema.Required, "work_item_id") {
					t.Fatal("missing exact work target")
				}
			case "worker_control":
				if !scenario.general && strings.Contains(string(def.InputSchema), "follow") {
					t.Fatal("internal assignment advertised cross-conversation controls")
				}
			}
		}
	}
	if _, err := coordinatorSurface([]ToolDef{{Name: "file_read"}}, ProjectThreadBinding{}); err == nil {
		t.Fatal("execution capability admitted")
	}
}

func TestRoleRouterIndexExcludesBodies(t *testing.T) {
	item := projects.WorkItem{ID: "linked", Goal: "check", Criteria: "PRIVATE_CRITERIA", Report: "PRIVATE_REPORT", Conversations: []string{"PRIVATE_CONVERSATION"}, LastRun: "attempt"}
	report := projects.WorkerRun{ID: item.LastRun, WorkItemID: item.ID, Notice: "PRIVATE_OUTPUT", Task: "PRIVATE_TASK", Status: "completed"}
	body, err := json.Marshal([]any{coordinatorWorkIndex(item), coordinatorReportIndex(report)})
	if err != nil || strings.Contains(string(body), "PRIVATE_") || strings.Count(string(body), "attempt") != 2 || strings.Count(string(body), "linked") != 2 {
		t.Fatalf("index: %s %v", body, err)
	}
}

func TestRoleRouterScopesPromptsAndWorkerInputs(t *testing.T) {
	for _, scenario := range []struct {
		binding  ProjectThreadBinding
		recovery bool
		phrase   string
		excluded []string
	}{
		{ProjectThreadBinding{Manager: true, RoleWorkers: []string{"redi"}}, false, "manage this project", []string{"verification_command", "returned_sha256"}},
		{ProjectThreadBinding{RoleWorkers: []string{"pi"}}, false, "specialist role", []string{"verification_command", "returned_sha256", "extensions", "materials", "resource_ids", "use_web"}},
		{ProjectThreadBinding{Delivery: true, WorkItemID: "bound"}, false, "reviewed development item", []string{"worker_start", "work_lookup", "extensions", "materials", "resource_ids", "use_web"}},
		{ProjectThreadBinding{WorkItemID: "bound"}, false, "internal assignment", []string{"worker_start", "work_lookup", "verification_command"}},
		{ProjectThreadBinding{}, true, "Report recovery only", []string{"worker_start", "worker_continue", "worker_control", "work_lookup", "extensions", "project_manage"}},
	} {
		ops := []string{"worker_agent_report"}
		if !scenario.recovery {
			ops = append(ops, "worker_agent_delegate", "worker_agent_manage")
		}
		surface, err := coordinatorSurface(filterToolsByNames(builtInToolDefinitions(), ops), scenario.binding)
		if err != nil {
			t.Fatal(err)
		}
		prompt := coordinatorPrompt(scenario.binding, surface, false, scenario.recovery)
		if strings.Count(prompt, coordinatorPolicy) != 1 || !strings.Contains(prompt, scenario.phrase) {
			t.Fatal(prompt)
		}
		for _, tool := range surface {
			for _, excluded := range scenario.excluded {
				if tool.Name == excluded || strings.Contains(string(tool.InputSchema), `"`+excluded+`"`) || strings.Contains(prompt, excluded) {
					t.Fatalf("%s leaked %s into %s", scenario.phrase, excluded, tool.Name)
				}
			}
			if tool.Name == "worker_continue" && scenario.binding.Delivery && !strings.Contains(string(tool.InputSchema), "verification_command") {
				t.Fatal("missing independent check")
			}
		}
	}
}
