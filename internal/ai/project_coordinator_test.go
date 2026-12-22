package ai

import (
	"context"
	"encoding/json"
	"maps"
	"slices"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/projects"
)

func TestRoleRouterOnlyOffersAdmittedFunctions(t *testing.T) {
	for _, scenario := range []struct {
		expected []string
		general  bool
	}{
		{[]string{"worker_continue", "worker_control", "worker_result"}, false},
		{[]string{"worker_continue", "worker_control", "worker_result", "worker_start", "work_lookup"}, true},
	} {
		binding := projects.ThreadBinding{Manager: true}
		if !scenario.general {
			binding.WorkItemID = "bound"
		}
		var surface []ToolDef
		for _, tool := range projectToolDefinitions(&binding, true) {
			if tool.Namespace == "builtin.project_worker" {
				surface = append(surface, tool)
			}
		}
		if len(surface) != len(scenario.expected) {
			t.Fatalf("got %d tools for %v", len(surface), scenario)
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
	for _, tool := range builtInToolDefinitions() {
		if slices.Contains([]string{"worker_agent_delegate", "worker_agent_manage", "worker_agent_report", "project_assign", "project_resources"}, tool.Name) {
			t.Fatalf("historical operation %s is callable", tool.Name)
		}
	}
}

func TestRoleRouterHistoricalToolCeilings(t *testing.T) {
	root := t.TempDir()
	for _, tc := range []struct{ prior, want []string }{
		{[]string{"worker_agent_delegate"}, []string{"worker_continue"}},
		{[]string{"worker_agent_manage"}, []string{"work_lookup", "worker_control"}},
		{[]string{"worker_agent_delegate", "worker_agent_manage"}, []string{"work_lookup", "worker_continue", "worker_control", "worker_start"}},
		{[]string{"worker_agent_report"}, []string{"worker_result"}},
		{[]string{"project_assign", "project_resources"}, []string{"capability_lookup", "role_delegate"}},
		{[]string{"worker_start"}, []string{"worker_start"}},
	} {
		r := newRun(runOptions{WorkingDir: root, AgentHomeDir: root, ThreadID: "role", ToolAllowlist: tc.prior})
		if actual := slices.Sorted(maps.Keys(r.toolAllowlist)); !slices.Equal(actual, tc.want) {
			t.Fatalf("allowlist %v became %v, want %v", tc.prior, actual, tc.want)
		}
	}
}

func TestRoleRouterRejectsMixedDispatchFields(t *testing.T) {
	for _, tc := range []struct{ name, field string }{
		{"worker_start", "work_item_id"}, {"worker_start", "previous_run_id"},
		{"worker_start", "verification_command"}, {"worker_start", "returned_sha256"},
		{"worker_continue", "goal"}, {"worker_continue", "acceptance_criteria"},
		{"worker_agent_delegate", "task"},
	} {
		if _, _, _, err := decodeWorkerDispatch(tc.name, map[string]any{tc.field: "unexpected"}); err == nil {
			t.Fatalf("%s accepted %s", tc.name, tc.field)
		}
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
		binding  projects.ThreadBinding
		recovery bool
		phrase   string
		excluded []string
	}{
		{projects.ThreadBinding{Manager: true, RoleWorkers: []string{"redi"}}, false, "manage this project", []string{"verification_command", "returned_sha256"}},
		{projects.ThreadBinding{RoleWorkers: []string{"pi"}}, false, "specialist role", []string{"verification_command", "returned_sha256", "extensions", "materials", "resource_ids", "use_web"}},
		{projects.ThreadBinding{Delivery: true, WorkItemID: "bound"}, false, "reviewed development item", []string{"worker_start", "work_lookup", "extensions", "materials", "resource_ids", "use_web"}},
		{projects.ThreadBinding{WorkItemID: "bound"}, false, "internal assignment", []string{"worker_start", "work_lookup", "verification_command"}},
		{projects.ThreadBinding{}, true, "Report recovery only", []string{"worker_start", "worker_continue", "worker_control", "work_lookup", "extensions", "project_manage"}},
	} {
		ops := []string{"worker_result"}
		if !scenario.recovery {
			ops = append(ops, "worker_start", "worker_continue", "worker_control", "work_lookup")
		}
		surface := filterToolsByNames(projectToolDefinitions(&scenario.binding, true), ops)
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

func registerBuiltInTools(reg *InMemoryToolRegistry, r *run) error {
	snapshot, err := r.resolveWorkSnapshot(context.Background())
	if err != nil {
		return err
	}
	return registerWorkTools(reg, r, snapshot, FlowerPermissionFullAccess)
}
