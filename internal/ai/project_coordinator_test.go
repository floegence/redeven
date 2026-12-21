package ai

import (
	"encoding/json"
	"net/http"
	"testing"
)

func writeProjectIntent(writer http.ResponseWriter, intent, call, parameters string) {
	data, err := json.Marshal(map[string]json.RawMessage{intent: json.RawMessage(parameters)})
	if err != nil {
		panic(err)
	}
	writeEncodingIntegrationCall(writer, "project_route", call, string(data))
}

func TestRoleRouterOnlyOffersAdmittedIntents(t *testing.T) {
	for _, scenario := range []struct {
		ops      []string
		canStart bool
		expected int
	}{{[]string{"worker_agent_report"}, false, 1}, {[]string{"worker_agent_delegate", "worker_agent_manage"}, false, 2}, {[]string{"worker_agent_delegate", "worker_agent_manage"}, true, 3}} {
		surface, err := coordinatorSurface(filterToolsByNames(builtInToolDefinitions(), scenario.ops), scenario.canStart)
		if err != nil || len(surface) != 1 || surface[0].Name != "project_route" {
			t.Fatal(surface, err)
		}
		var schema map[string]any
		if json.Unmarshal(surface[0].InputSchema, &schema) != nil || len(schema["properties"].(map[string]any)) != scenario.expected || admitsProjectIntent(schema, map[string]any{"start_work": map[string]any{}}) != scenario.canStart || admitsProjectIntent(schema, map[string]any{"continue_work": map[string]any{}, "work": map[string]any{}}) {
			t.Fatalf("unexpected role surface: %s", surface[0].InputSchema)
		}
	}
	if _, err := coordinatorSurface([]ToolDef{{Name: "file_read"}}, true); err == nil {
		t.Fatal("execution capability admitted")
	}
}
