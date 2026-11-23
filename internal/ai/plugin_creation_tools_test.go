package ai

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"

	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/redevpluginintegration/authorreference"
	"github.com/floegence/redevplugin/v3/pkg/authorguide"
)

func TestAuthorCapabilityFactsSurviveTheFinalModelBoundary(t *testing.T) {
	methods := []any{}
	for i := range 200 {
		methods = append(methods, map[string]any{"method": fmt.Sprintf("example.method%d", i), "declared": false,
			"missing_permissions": []string{}, "blockers": []string{"method_not_declared"}})
	}
	result := ToolResult{ToolName: "plugin_author_get_status", Status: toolResultStatusSuccess, Data: map[string]any{
		"workspace": map[string]any{"source_directory": "/managed/source"}, "documentation": authorguide.Catalog(),
		"build": map[string]any{"output": strings.Repeat("log", 20000)}, "artifacts": []any{},
		"preview_inspection": map[string]any{"scope": "author_preview", "state": "observed", "settings_target": map[string]any{"pluginInstanceID": "exact-preview"},
			"preview": map[string]any{"artifact_id": "exact-artifact", "generation": 9, "latest_rejection": map[string]any{"method": "agent.conversation.bind", "business_error_code": "CONVERSATION_CONFLICT"}, "capabilities": map[string]any{"plugin_instance_id": "exact-preview", "bindings": []any{map[string]any{"binding_id": "example", "methods": methods}}}}},
	}}
	encoded, err := encodeModelToolResult(result)
	if err != nil {
		t.Fatal(err)
	}
	// Author status preserves three separately bounded sections: build and
	// artifacts (4 KB each), plus inspection (6 KB), with envelope headroom.
	if !encoded.result.Truncated || len(encoded.text) > 16000 || encoded.fullOutput == nil {
		t.Fatal("unbounded or unretained inspection")
	}
	data := encoded.structured["data"].(map[string]any)
	if !strings.Contains(string(encoded.text), "CONVERSATION_CONFLICT") || !strings.Contains(string(encoded.text), "agent.conversation.bind") {
		t.Fatal("model lost the latest failed method or business code")
	}
	inspection := data["preview_inspection"].(map[string]any)
	preview := inspection["preview"].(map[string]any)
	if inspection["state"] != "observed" || inspection["truncated"] != true || preview["artifact_id"] != "exact-artifact" {
		t.Fatal("lost evidence identity", inspection)
	}
	capabilities := preview["capabilities"].(map[string]any)
	if capabilities["plugin_instance_id"] != "exact-preview" {
		t.Fatal("lost preview identity")
	}
	binding := capabilities["bindings"].([]any)[0].(map[string]any)
	visible := binding["methods"].([]any)
	if len(visible) == 0 || len(visible) >= 200 || binding["methods_total"] != 200 {
		t.Fatal("partial inventory not explicit", binding)
	}
	if visible[0].(map[string]any)["blockers"].([]any)[0] != "method_not_declared" {
		t.Fatal("method declaration failure lost")
	}
	if !strings.Contains(encoded.fullOutput.Text, "example.method199") || !strings.Contains(encoded.fullOutput.Text, strings.Repeat("log", 20000)) {
		t.Fatal("full evidence not retained")
	}
}

func TestReleasedAuthorGuidesReachTheModelWithoutLosingExamples(t *testing.T) {
	for _, reference := range authorguide.Catalog() {
		published, err := authorguide.Read(reference.ID)
		if err != nil {
			t.Fatal(err)
		}
		sections := []string{"overview"}
		if reference.ID == "agent-conversation" {
			sections = append(sections, "sdk", "methods")
		}
		for _, section := range sections {
			data, err := authorreference.Read(reference.ID, section)
			if err != nil {
				t.Fatal(err)
			}
			document := data["reference"].(authorguide.Document)
			if (section == "sdk" || reference.ID != "agent-conversation") && document.Content != published.Content {
				t.Fatal("platform examples lost")
			}
			encoded, err := encodeModelToolResult(ToolResult{ToolName: "plugin_author_read_guide", Status: toolResultStatusSuccess,
				Data: data})
			if err != nil || encoded.result.Truncated || len(encoded.text) > 12000 {
				t.Fatalf("guide lost at model boundary: %s %v %d", reference.ID, err, len(encoded.text))
			}
			var reply struct {
				Data struct {
					Reference   authorguide.Document
					SDKSection  string `json:"sdk_section"`
					NextSection string `json:"next_section"`
					Methods     []string
				}
			}
			if err := json.Unmarshal(encoded.text, &reply); err != nil || !reflect.DeepEqual(reply.Data.Reference, document) {
				t.Fatalf("model did not receive the complete public guide %q: %v", reference.ID, err)
			}
			if section == "overview" && reference.ID == "agent-conversation" && (reply.Data.NextSection != "methods" || reply.Data.SDKSection != "sdk") {
				t.Fatal("missing method reference")
			}
			if section == "methods" && reply.Data.NextSection != "" {
				t.Fatal("unexpected continuation")
			}
			if section == "methods" && len(reply.Data.Methods) == 0 {
				t.Fatal("model did not receive a method index")
			}
			for _, name := range reply.Data.Methods {
				exact, err := authorreference.ReadMethod(reference.ID, name)
				if err != nil {
					t.Fatal(err)
				}
				encoded, err := encodeModelToolResult(ToolResult{ToolName: "plugin_author_read_guide", Status: toolResultStatusSuccess, Data: exact})
				var result struct {
					Data struct{ Method authorguide.Method }
				}
				if err != nil || encoded.result.Truncated || len(encoded.text) > 12000 || json.Unmarshal(encoded.text, &result) != nil || !reflect.DeepEqual(result.Data.Method, exact["method"]) || result.Data.Method.Declaration.Method != name {
					t.Fatalf("model did not receive exact declaration %q", name)
				}
			}
		}
	}
}

func TestPluginAuthorStatusRetainsNamingContextInLargeModelResult(t *testing.T) {
	encoded, err := encodeModelToolResult(ToolResult{ToolName: "plugin_author_get_status", Status: toolResultStatusSuccess, Data: map[string]any{
		"project":   map[string]any{"title": "Focus timer", "revision": 17},
		"workspace": map[string]any{"source_directory": "/managed/project/source"},
		"artifacts": []any{map[string]any{"artifact_id": "latest-build", "stages": strings.Repeat("build evidence ", 1000)}},
		"build":     map[string]any{"status": "failed", "error": strings.Repeat("compiler diagnostic ", 1000)},
	}})
	if err != nil {
		t.Fatal(err)
	}
	data, ok := encoded.result.Data.(map[string]any)
	if !ok || data["project"] == nil || data["workspace"] == nil {
		t.Fatal("status lost the structured project and source context needed to rename")
	}
	project := data["project"].(map[string]any)
	if project["revision"] != json.Number("17") || project["title"] != "Focus timer" {
		t.Fatal(project)
	}
	if !encoded.result.Truncated || len(encoded.text) > 16000 {
		t.Fatal("large build evidence must remain bounded and explicitly truncated")
	}
}

func TestPluginAuthorToolDefinitionsRespectRuntimeEffects(t *testing.T) {
	for _, def := range builtInPluginAuthorToolDefinitions() {
		normalized, err := floretToolDefinitionForSnapshot(def, PermissionSnapshot{PermissionType: "full_access"})
		if err != nil {
			t.Fatal(def.Name, err)
		}
		if _, err = fltools.ValidateDefinition(normalized); err != nil {
			t.Fatal(def.Name, err)
		}
		if def.Name == "plugin_author_build" && !def.HasCapability(ToolCapabilityShell) {
			t.Fatal("build lost command approval boundary")
		}
		if def.Name != "plugin_author_get_status" && def.Name != "plugin_author_read_guide" && !def.RequiresApproval {
			t.Fatal("mutation bypasses approval", def.Name)
		}
	}
}

func TestPluginAuthorInitializationUsesOnlyAnAuthorSlug(t *testing.T) {
	for _, def := range builtInPluginAuthorToolDefinitions() {
		if def.Name != "plugin_author_initialize" {
			continue
		}
		var schema struct {
			Properties map[string]json.RawMessage `json:"properties"`
			Required   []string                   `json:"required"`
		}
		if err := json.Unmarshal(def.InputSchema, &schema); err != nil {
			t.Fatal(err)
		}
		if _, ok := schema.Properties["slug"]; !ok {
			t.Fatal("author must select a short slug")
		}
		for _, retired := range []string{"plugin_id", "publisher_id", "repository_id"} {
			if _, ok := schema.Properties[retired]; ok {
				t.Fatal("generated identity exposed as author input", retired)
			}
		}
		if len(schema.Required) != 3 || schema.Required[0] != "slug" {
			t.Fatalf("unexpected initialization inputs: %v", schema.Required)
		}
		return
	}
	t.Fatal("missing initialize tool")
}
