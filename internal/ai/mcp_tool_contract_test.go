package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestMCPToolOutputContract(t *testing.T) {
	for _, invalid := range []bool{false, true} {
		t.Run(map[bool]string{false: "valid", true: "invalid"}[invalid], func(t *testing.T) {
			var calls atomic.Int32
			server := mcp.NewServer(&mcp.Implementation{Name: "output-fixture", Version: "1"}, nil)
			tool := &mcp.Tool{Name: "change", InputSchema: map[string]any{"type": "object"}, OutputSchema: map[string]any{"type": "object", "properties": map[string]any{"revision": map[string]any{"type": "integer"}}, "required": []string{"revision"}}}
			server.AddTool(tool, func(context.Context, *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
				calls.Add(1)
				var revision any = 7
				if invalid {
					revision = "invalid"
				}
				return &mcp.CallToolResult{StructuredContent: map[string]any{"revision": revision}, Content: []mcp.Content{&mcp.TextContent{Text: "changed"}}}, nil
			})
			httpServer := httptest.NewServer(mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true}))
			defer httpServer.Close()
			root := t.TempDir()
			manager, err := openMCPManager(root)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = manager.Save(t.Context(), MCPServerInput{ID: "fixture", Name: "Fixture", Transport: "http", URL: httpServer.URL, Enabled: true}); err != nil {
				t.Fatal(err)
			}
			manager, err = openMCPManager(root)
			if err != nil {
				t.Fatal(err)
			}
			tools := manager.Tools()
			if len(tools) != 1 || len(tools[0].OutputSchema) == 0 {
				t.Fatal("output schema lost through persistence")
			}
			result, err := manager.Call(t.Context(), tools[0].Name, map[string]any{})
			if invalid {
				if err == nil || errors.Is(err, errMCPEffectUnknown) || !strings.Contains(string(result), `"invocation_completed":true`) || !strings.Contains(string(result), "output_validation") {
					t.Fatalf("invalid completed result: %s %v", result, err)
				}
			} else if err != nil || !strings.Contains(string(result), `"revision":7`) {
				t.Fatalf("valid result: %s %v", result, err)
			}
			if calls.Load() != 1 {
				t.Fatalf("tool replayed: %d", calls.Load())
			}
			server.AddTool(&mcp.Tool{Name: "change", InputSchema: map[string]any{"type": "object"}, OutputSchema: map[string]any{"type": "string"}}, func(context.Context, *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
				calls.Add(1)
				return &mcp.CallToolResult{}, nil
			})
			if _, err = manager.Call(t.Context(), tools[0].Name, map[string]any{}); err == nil || errors.Is(err, errMCPEffectUnknown) {
				t.Fatalf("changed output contract dispatched: %v", err)
			}
			if calls.Load() != 1 {
				t.Fatal("changed contract reached tool")
			}
		})
	}
}

func TestMCPOutputSchemaDoesNotLoadExternalReferences(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { calls.Add(1) }))
	defer server.Close()
	raw, _ := json.Marshal(map[string]any{"$ref": server.URL + "/schema"})
	if _, err := resolveMCPOutputSchema(raw); err == nil {
		t.Fatal("external reference accepted")
	}
	if calls.Load() != 0 {
		t.Fatal("schema fetched an external URL")
	}
}

func TestMCPLegacyOutputSchemaMigration(t *testing.T) {
	for _, version := range []int{1, 2} {
		t.Run(string(rune('0'+version)), func(t *testing.T) {
			root := t.TempDir()
			path := filepath.Join(root, "ai", "mcp.json")
			if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
				t.Fatal(err)
			}
			input := mcpStore{SchemaVersion: version, Revision: 3, Servers: []mcpServerRecord{{MCPServerInput: MCPServerInput{ID: "old", Name: "Old", Revision: 2, Transport: "stdio", Command: "fixture"}, Tools: []mcpToolRecord{{Name: "tool", Schema: json.RawMessage(`{"type":"object"}`)}}}}}
			before, _ := json.Marshal(input)
			if err := os.WriteFile(path, before, 0600); err != nil {
				t.Fatal(err)
			}
			manager, err := openMCPManager(root)
			if err != nil {
				t.Fatal(err)
			}
			if manager.revision != 3 || len(manager.servers) != 1 || manager.servers[0].Revision != 2 {
				t.Fatal("migration changed records")
			}
			after, _ := os.ReadFile(path)
			var migrated mcpStore
			if json.Unmarshal(after, &migrated) != nil || migrated.SchemaVersion != 3 {
				t.Fatal("migration not persisted")
			}
			input.Servers[0].Tools[0].OutputSchema = json.RawMessage(`{"type":"object"}`)
			before, _ = json.Marshal(input)
			if err := os.WriteFile(path, before, 0600); err != nil {
				t.Fatal(err)
			}
			if _, err = openMCPManager(root); err == nil {
				t.Fatal("drifted legacy payload accepted")
			}
			after, _ = os.ReadFile(path)
			if string(before) != string(after) {
				t.Fatal("rejected input changed")
			}
		})
	}
}
