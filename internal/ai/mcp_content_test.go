package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func mcpContentFixture(t *testing.T) (*mcpManager, MCPConnectionSelection, *atomic.Int32) {
	t.Helper()
	var reads atomic.Int32
	server := mcp.NewServer(&mcp.Implementation{Name: "Fixture content", Version: "1"}, nil)
	read := func(_ context.Context, request *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
		reads.Add(1)
		return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{{URI: request.Params.URI, MIMEType: "text/plain", Text: "Device temperature: 21 C"}}}, nil
	}
	server.AddResource(&mcp.Resource{URI: "device://board/status", Name: "Board status", MIMEType: "text/plain"}, read)
	server.AddResourceTemplate(&mcp.ResourceTemplate{URITemplate: "device://board/{register}", Name: "Register"}, read)
	server.AddPrompt(&mcp.Prompt{Name: "inspect", Description: "Inspect a selected board", Arguments: []*mcp.PromptArgument{{Name: "board", Required: true}}}, func(_ context.Context, request *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		reads.Add(1)
		return &mcp.GetPromptResult{Description: "Board inspection", Messages: []*mcp.PromptMessage{{Role: "user", Content: &mcp.TextContent{Text: "Inspect board " + request.Params.Arguments["board"]}}}}, nil
	})
	httpServer := httptest.NewServer(mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true}))
	t.Cleanup(httpServer.Close)
	manager, err := openMCPManager(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := manager.Save(t.Context(), MCPServerInput{ID: "content", Transport: "http", URL: httpServer.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	return manager, MCPConnectionSelection{ID: "content", Revision: catalog.Servers[0].Revision, Resources: true, Prompts: true}, &reads
}

func TestMCPContentSelectionFiltersCatalogAndRejectsExpandedScope(t *testing.T) {
	manager, selection, reads := mcpContentFixture(t)
	selection.Access = &pluginflower.MCPAccess{ResourceTemplates: []pluginflower.MCPResourceTemplate{{URI: "device://board/{register}", Parameters: map[string][]string{"register": {"status"}}}}}
	hooks := mcpSessionHooks{authorize: func(context.Context) error { return nil }}
	data, err := manager.content(t.Context(), selection, MCPContentRequest{Operation: "prompts/list"}, hooks)
	if err != nil || strings.Contains(string(data), "inspect") {
		t.Fatalf("unselected prompt disclosed: %s %v", data, err)
	}
	for _, request := range []MCPContentRequest{
		{Operation: "resources/read", URI: "device://board/private"},
		{Operation: "resources/read", URI: "device://other/status"},
		{Operation: "prompts/get", Name: "inspect", Arguments: map[string]string{"board": "alpha"}},
	} {
		if _, err := manager.content(t.Context(), selection, request, hooks); err == nil {
			t.Fatalf("unselected content accepted: %+v", request)
		}
	}
	if reads.Load() != 0 {
		t.Fatal("rejected content reached server")
	}
	data, err = manager.content(t.Context(), selection, MCPContentRequest{Operation: "resources/read", URI: "device://board/status"}, hooks)
	if err != nil || !strings.Contains(string(data), "21 C") {
		t.Fatalf("selected template failed: %s %v", data, err)
	}
	selection.Access.PromptNames = []string{"inspect"}
	if _, err := manager.content(t.Context(), selection, MCPContentRequest{Operation: "prompts/get", Name: "inspect", Arguments: map[string]string{"board": "alpha"}}, hooks); err != nil {
		t.Fatal(err)
	}
	if reads.Load() != 2 {
		t.Fatalf("expected one selected resource and prompt read, got %d", reads.Load())
	}
}

func TestMCPResourceAndPromptOnlyServer(t *testing.T) {
	manager, selection, reads := mcpContentFixture(t)
	hooks := mcpSessionHooks{authorize: func(context.Context) error { return nil }}
	for _, item := range []struct {
		request  MCPContentRequest
		contains string
	}{
		{MCPContentRequest{Operation: "resources/list"}, "device://board/status"},
		{MCPContentRequest{Operation: "resources/templates/list"}, "device://board/{register}"},
		{MCPContentRequest{Operation: "resources/read", URI: "device://board/status"}, "Device temperature: 21 C"},
		{MCPContentRequest{Operation: "prompts/list"}, "inspect"},
		{MCPContentRequest{Operation: "prompts/get", Name: "inspect", Arguments: map[string]string{"board": "alpha"}}, "Inspect board alpha"},
	} {
		t.Run(item.request.Operation, func(t *testing.T) {
			data, err := manager.content(t.Context(), selection, item.request, hooks)
			if err != nil || !json.Valid(data) || !strings.Contains(string(data), item.contains) {
				t.Fatalf("content=%s error=%v", data, err)
			}
		})
	}
	if reads.Load() != 2 {
		t.Fatalf("discovery executed content handlers: %d", reads.Load())
	}
	if len(manager.Tools()) != 0 {
		t.Fatal("resource discovery invented remote tools")
	}
}

func TestMCPContentDiscoveryOnToolsOnlyServer(t *testing.T) {
	server := mcp.NewServer(&mcp.Implementation{Name: "Tools only", Version: "1"}, nil)
	httpServer := httptest.NewServer(mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true}))
	t.Cleanup(httpServer.Close)
	manager, err := openMCPManager(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := manager.Save(t.Context(), MCPServerInput{ID: "tools-only", Transport: "http", URL: httpServer.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	selection := MCPConnectionSelection{ID: "tools-only", Revision: catalog.Servers[0].Revision, Resources: true, Prompts: true}
	hooks := mcpSessionHooks{authorize: func(context.Context) error { return nil }}
	for operation, key := range map[string]string{"resources/list": "resources", "resources/templates/list": "resourceTemplates", "prompts/list": "prompts"} {
		raw, err := manager.content(t.Context(), selection, MCPContentRequest{Operation: operation}, hooks)
		var result map[string]json.RawMessage
		if err != nil || json.Unmarshal(raw, &result) != nil || string(result[key]) != "[]" || string(result["capability_available"]) != "false" {
			t.Fatalf("%s: %s %v", operation, raw, err)
		}
	}
	for _, input := range []MCPContentRequest{{Operation: "resources/read", URI: "device://board/status"}, {Operation: "prompts/get", Name: "inspect"}} {
		if _, err := manager.content(t.Context(), selection, input, hooks); err == nil {
			t.Fatalf("unsupported content accepted: %+v", input)
		}
	}
}

func TestMCPContentRequiresExactConnectionAndFeatureGrants(t *testing.T) {
	manager, selection, reads := mcpContentFixture(t)
	hooks := mcpSessionHooks{authorize: func(context.Context) error { return nil }}
	for _, selection := range []MCPConnectionSelection{
		{ID: selection.ID, Revision: selection.Revision},
		{ID: "other", Revision: selection.Revision, Resources: true},
		{ID: selection.ID, Revision: selection.Revision + 1, Resources: true},
	} {
		if _, err := manager.content(t.Context(), selection, MCPContentRequest{Operation: "resources/read", URI: "device://board/status"}, hooks); err == nil {
			t.Fatal("ungranted resource read accepted")
		}
	}
	if _, err := manager.content(t.Context(), selection, MCPContentRequest{Operation: "resources/read", URI: "device://board/status"}, mcpSessionHooks{}); err == nil {
		t.Fatal("content read accepted without live authority")
	}
	if reads.Load() != 0 {
		t.Fatal("unauthorized request reached resource handler")
	}
}

func TestMCPContentRechecksAuthorityAfterConnectionAndAfterRead(t *testing.T) {
	for _, denyAt := range []int32{2, 3} {
		t.Run(string(rune('0'+denyAt)), func(t *testing.T) {
			manager, selection, reads := mcpContentFixture(t)
			var checks atomic.Int32
			revoked := errors.New("binding revoked")
			hooks := mcpSessionHooks{authorize: func(context.Context) error {
				if checks.Add(1) >= denyAt {
					return revoked
				}
				return nil
			}}
			data, err := manager.content(t.Context(), selection, MCPContentRequest{Operation: "resources/read", URI: "device://board/status"}, hooks)
			if !errors.Is(err, revoked) || len(data) > 0 {
				t.Fatalf("revoked read disclosed content: %s %v", data, err)
			}
			if got := reads.Load(); got != denyAt-2 {
				t.Fatalf("resource handler ran %d times", got)
			}
		})
	}
}

func TestMCPResourceTemplateExpansionPreservesSelectedParameterDomain(t *testing.T) {
	manager, selection, reads := mcpContentFixture(t)
	selection.Access = &pluginflower.MCPAccess{ResourceTemplates: []pluginflower.MCPResourceTemplate{{URI: "device://board/{register}", Parameters: map[string][]string{"register": {"status"}}}}}
	hooks := mcpSessionHooks{authorize: func(context.Context) error { return nil }}
	for _, arguments := range []map[string]string{{}, {"register": "private"}, {"register": "status", "extra": "unreviewed"}} {
		if _, err := manager.content(t.Context(), selection, MCPContentRequest{Operation: "resources/read", Template: "device://board/{register}", Arguments: arguments}, hooks); err == nil {
			t.Fatalf("unreviewed expansion: %v", arguments)
		}
	}
	if reads.Load() != 0 {
		t.Fatal("invalid template reached server")
	}
	raw, err := manager.content(t.Context(), selection, MCPContentRequest{Operation: "resources/templates/list"}, hooks)
	if err != nil || !strings.Contains(string(raw), `"parameters":["register"]`) {
		t.Fatalf("missing parameters: %s %v", raw, err)
	}
	raw, err = manager.content(t.Context(), selection, MCPContentRequest{Operation: "resources/read", Template: "device://board/{register}", Arguments: map[string]string{"register": "status"}}, hooks)
	if err != nil || !strings.Contains(string(raw), "21 C") || reads.Load() != 1 {
		t.Fatalf("selected template: %s %v", raw, err)
	}
}
