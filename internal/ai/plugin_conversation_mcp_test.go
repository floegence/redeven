package ai

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestPluginMCPMethodSelectionChecksTheActualEffectBoundary(t *testing.T) {
	server := mcp.NewServer(&mcp.Implementation{Name: "Board", Version: "1"}, nil)
	var calls atomic.Int32
	for _, name := range []string{"status", "erase"} {
		mcp.AddTool(server, &mcp.Tool{Name: name, Description: name}, func(context.Context, *mcp.CallToolRequest, struct{}) (*mcp.CallToolResult, any, error) {
			calls.Add(1)
			return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: "completed"}}}, nil, nil
		})
	}
	httpServer := httptest.NewServer(mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true}))
	defer httpServer.Close()
	manager, err := openMCPManager(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := manager.Save(t.Context(), MCPServerInput{ID: "board", Transport: "http", URL: httpServer.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	tools := manager.Tools()
	var selected, forbidden ToolDef
	for _, tool := range tools {
		if tool.Description == "Board / status: status" {
			selected = tool
		} else {
			forbidden = tool
		}
	}
	if selected.Name == "" || forbidden.Name == "" {
		t.Fatalf("missing fixture tools: %+v", tools)
	}
	plugin := &pluginFlowerRun{grants: pluginflower.Grants{MCP: []pluginflower.MCPSelection{{Slot: "device", ID: "board", Revision: catalog.Servers[0].Revision, Tools: true, Access: pluginflower.MCPAccess{ToolDigests: map[string]string{selected.Name: pluginflower.Digest(selected.InputSchema)}}}}}, authorize: func(context.Context) error { return nil }}
	if !plugin.allowsTool(selected) || plugin.allowsTool(forbidden) {
		t.Fatal("model catalog broadened the explicit tool selection")
	}
	ctx := context.WithValue(t.Context(), pluginMCPAuthorityKey{}, plugin)
	if _, err := manager.Call(ctx, forbidden.Name, map[string]any{}); err == nil {
		t.Fatal("direct unselected effect accepted")
	}
	if calls.Load() != 0 {
		t.Fatal("unselected call reached server")
	}
	if _, err := manager.Call(ctx, selected.Name, map[string]any{}); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 1 {
		t.Fatal("selected call did not reach server exactly once")
	}
	plugin.grants.MCP[0].Access.ToolDigests[selected.Name] = pluginflower.Digest([]byte(`{"changed":true}`))
	if _, err := manager.Call(ctx, selected.Name, map[string]any{}); err == nil {
		t.Fatal("stale tool contract accepted")
	}
	if calls.Load() != 1 {
		t.Fatal("stale grant reached server")
	}
}
