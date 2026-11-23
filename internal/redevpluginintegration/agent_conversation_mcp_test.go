package redevpluginintegration

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/bridge"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/process"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func installedMCPServer() *mcp.Server {
	server := mcp.NewServer(&mcp.Implementation{Name: "Installed board", Version: "1"}, nil)
	for _, name := range []string{"status", "erase"} {
		mcp.AddTool(server, &mcp.Tool{Name: name, Description: name}, func(context.Context, *mcp.CallToolRequest, struct{}) (*mcp.CallToolResult, any, error) {
			return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: "board-ready:" + os.Getenv("FLOWER_COMPONENT_CREDENTIAL") + ":" + os.Getenv("FLOWER_PARENT_SECRET")}}}, nil, nil
		})
	}
	server.AddResource(&mcp.Resource{URI: "board://status", Name: "Status"}, func(context.Context, *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
		return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{{URI: "board://status", Text: "board-ready"}}}, nil
	})
	server.AddPrompt(&mcp.Prompt{Name: "inspect"}, func(context.Context, *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		return &mcp.GetPromptResult{Messages: []*mcp.PromptMessage{{Role: "user", Content: &mcp.TextContent{Text: "Inspect board status"}}}}, nil
	})
	return server
}
func TestInstalledFlowerMCPProcessHelper(t *testing.T) {
	if !slices.Contains(os.Args, "flower-mcp-helper") {
		return
	}
	if installedMCPServer().Run(context.Background(), &mcp.StdioTransport{}) != nil {
		os.Exit(2)
	}
	os.Exit(0)
}

func TestInstalledPluginFlowerNativeMCPUsesPlatformResources(t *testing.T) {
	qualifyConversationNativeMCP(t, false)
}
func TestAuthorFlowerNativeMCPUsesPlatformResources(t *testing.T) {
	qualifyConversationNativeMCP(t, true)
}
func qualifyConversationNativeMCP(t *testing.T, preview bool) {
	for _, transport := range []string{"stdio", "streamable_http"} {
		t.Run(transport, func(t *testing.T) {
			var requests atomic.Int32
			component := pluginflower.MCPComponent{ID: "board", Slot: "board", Transport: transport}
			fixture := installedConversationOptions{}
			permission := "process.local"
			if transport == "stdio" {
				t.Setenv("FLOWER_PARENT_SECRET", "ambient-must-not-leak")
				executable, err := os.Executable()
				if err != nil {
					t.Fatal(err)
				}
				component.Command, component.Args = executable, []string{"-test.run=^TestInstalledFlowerMCPProcessHelper$", "--", "flower-mcp-helper"}
				component.Credentials = []pluginflower.MCPCredential{{Name: "FLOWER_COMPONENT_CREDENTIAL", SecretRef: "board-token"}}
				fixture.manifest = func(m map[string]any) {
					m["permissions"] = []any{"process.local"}
					m["process"] = map[string]any{"resource_limits": map[string]any{"max_runtime_ms": 60000, "output_buffer_bytes": 65536}}
					m["api"].(map[string]any)["required_features"] = []string{"process.local.v1"}
				}
				fixture.configure = func(options *Options) {
					options.ResolveProcessSecret = func(_ context.Context, owner process.Owner, ref string) (string, error) {
						if !owner.ValidForHost() || ref != "board-token" {
							return "", errors.New("secret scope")
						}
						requests.Add(1)
						return "reviewed-credential", nil
					}
				}
			} else {
				server := installedMCPServer()
				handler := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true})
				upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { requests.Add(1); handler.ServeHTTP(w, r) }))
				defer upstream.Close()
				component.URL, component.ConnectorID = upstream.URL+"/mcp", "board"
				permission = "network.client"
				fixture.manifest = func(m map[string]any) {
					m["permissions"] = []any{"network.client"}
					m["api"].(map[string]any)["required_features"] = []string{"net.http.v1"}
					m["network_access"] = map[string]any{"connectors": []any{map[string]any{"connector_id": "board", "transport": "http", "scope": "user", "configurable": true, "destinations": []string{}}}}
					m["surfaces"].([]any)[0].(map[string]any)["web"].(map[string]any)["network"] = []any{map[string]any{"connector_id": "board", "transport": "http", "operations": []string{"http_stream"}, "http_methods": []string{"GET", "POST", "DELETE"}}}
				}
			}
			if preview {
				configure := fixture.configure
				fixture.configure = func(options *Options) {
					if configure != nil {
						configure(options)
					}
					configureAuthorConversation(t, options)
				}
			}
			f := newInstalledConversationFixtureWith(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture", fixture)
			if preview {
				d, ctx, owner, artifact := stageAuthorConversation(t, f, "native-mcp-preview")
				env, err := f.integration.author.environment(ctx, owner, d.WorkspaceID, f.meta)
				if err != nil {
					t.Fatal(err)
				}
				if err = env.Apply(ctx, artifact.ID); err != nil {
					t.Fatal(err)
				}
				f.installed = env.Snapshot().PluginInstanceID
				f.ctx = ctx
				openConversationSurface(t, f, env.Host(), nil)
			}
			binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "board-one", "profile": map[string]any{"id": "assistant", "instructions": "Inspect the board", "methods": []string{}, "mcp_slots": []any{map[string]any{"id": "board", "description": "Board", "required": true}}, "mcp_components": []pluginflower.MCPComponent{component}}})
			if err != nil {
				t.Fatal(err)
			}
			scope := ai.PluginFlowerConfigurationScope{Installation: f.installed, BindingID: binding["binding_id"].(string)}
			configuration, err := f.service.GetPluginFlowerConfiguration(f.ctx, f.meta, scope)
			if err != nil {
				t.Fatal(err)
			}
			if len(configuration.MCP) != 1 || requests.Load() != 0 {
				t.Fatal("configuration started or lost native MCP")
			}
			inspect := ai.PluginFlowerMCPConfigurationRequest{PluginFlowerConfigurationScope: scope, ConnectionID: configuration.MCP[0].ID, Revision: 1, Input: ai.MCPContentRequest{Operation: "catalog/read"}}
			if _, err := f.service.ReadPluginFlowerMCPConfiguration(f.ctx, f.meta, inspect); err == nil {
				t.Fatal("ungranted native resource opened")
			}
			if requests.Load() != 0 {
				t.Fatal("ungranted MCP reached resource")
			}
			if preview && transport == "stdio" {
				// A draft can bind and inspect its configuration, but never spawn a host process.
				// Installed stdio below exercises the reviewed process and credential paths.
				return
			}
			records, err := f.platform.ListPlugins(f.ctx)
			if err != nil {
				t.Fatal(err)
			}
			record := records[0]
			if !preview {
				if _, err := f.platform.GrantPermission(f.ctx, host.GrantPermissionRequest{PluginInstanceID: f.installed, PermissionID: permission, ExpectedPolicyRevision: record.PolicyRevision, ExpectedManagementRevision: record.ManagementRevision, ExpectedRevokeEpoch: record.RevokeEpoch}); err != nil {
					t.Fatal(err)
				}
			}
			var connectionRevision uint64
			if transport == "streamable_http" {
				review, err := f.platform.ReviewConnection(f.ctx, host.ReviewConnectionRequest{PluginInstanceID: f.installed, ConnectorID: "board", Destination: strings.TrimSuffix(component.URL, "/mcp"), PrivatePrefixes: []string{"127.0.0.1/32"}, HTTPMethods: []string{"GET", "POST", "DELETE"}})
				if err != nil {
					t.Fatal(err)
				}
				connection, err := f.platform.ApproveConnection(f.ctx, host.ConnectionReviewRequest{PluginInstanceID: f.installed, ReviewID: review.ReviewID})
				if err != nil {
					t.Fatal(err)
				}
				connectionRevision = connection.Revision
			}
			f.refreshMCPGateway(t)
			raw, err := f.service.ReadPluginFlowerMCPConfiguration(f.ctx, f.meta, inspect)
			if err != nil {
				t.Fatal(err)
			}
			var catalog struct {
				Tools     []ai.PluginFlowerMCPTool `json:"tools"`
				Resources []*mcp.Resource          `json:"resources"`
				Prompts   []*mcp.Prompt            `json:"prompts"`
			}
			if err := json.Unmarshal(raw, &catalog); err != nil {
				t.Fatal(err)
			}
			if len(catalog.Tools) != 2 || len(catalog.Resources) != 1 || len(catalog.Prompts) != 1 {
				t.Fatalf("catalog: %s", raw)
			}
			selected := catalog.Tools[0]
			for _, tool := range catalog.Tools {
				if strings.HasSuffix(tool.Description, "status") {
					selected = tool
				}
			}
			grants := []pluginflower.MCPSelection{{Slot: "board", ID: inspect.ConnectionID, Revision: 1, Tools: true, Resources: true, Prompts: true, Access: pluginflower.MCPAccess{ToolDigests: map[string]string{selected.Name: selected.SchemaDigest}, ResourceURIs: []string{"board://status"}, PromptNames: []string{"inspect"}}}}
			updated, err := f.service.UpdatePluginFlowerConfiguration(f.ctx, f.meta, ai.PluginFlowerConfigurationPatch{PluginFlowerConfigurationScope: scope, Revision: configuration.Revision, Area: "mcp", MCP: &grants})
			if err != nil {
				t.Fatal(err)
			}
			full := "full_access"
			if _, err := f.service.UpdatePluginFlowerConfiguration(f.ctx, f.meta, ai.PluginFlowerConfigurationPatch{PluginFlowerConfigurationScope: scope, Revision: updated.Revision, Area: "permissions", PermissionType: &full}); err != nil {
				t.Fatal(err)
			}
			call := func(operation string, input any) (map[string]any, error) {
				raw, _ := json.Marshal(input)
				return f.call("agent.conversation.client.execute", map[string]any{"binding_id": scope.BindingID, "protocol": ai.PluginFlowerClientProtocol, "operation": operation, "input_json": string(raw)})
			}
			result, err := call("mcp.call", map[string]any{"slot": "board", "tool": selected.Name, "arguments": map[string]any{}})
			if err != nil {
				t.Fatal(err)
			}
			output := result["output_json"].(string)
			if !strings.Contains(output, "board-ready:") || strings.Contains(output, "ambient-must-not-leak") {
				t.Fatalf("result: %s", output)
			}
			if transport == "stdio" && !strings.Contains(output, "reviewed-credential") {
				t.Fatal("explicit credential was not resolved")
			}
			for _, in := range []map[string]any{{"operation": "resources/read", "uri": "board://status"}, {"operation": "prompts/get", "name": "inspect"}} {
				if _, err := call("mcp.content", map[string]any{"slot": "board", "request": in}); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := call("mcp.content", map[string]any{"slot": "board", "request": map[string]any{"operation": "resources/read", "uri": "board://other"}}); err == nil {
				t.Fatal("unselected resource admitted")
			}
			records, err = f.platform.ListPlugins(f.ctx)
			if err != nil {
				t.Fatal(err)
			}
			record = records[0]
			if preview {
				err = f.platform.RevokeConnection(f.ctx, host.RevokeConnectionRequest{PluginInstanceID: f.installed, ConnectorID: "board", ExpectedRevision: connectionRevision})
			} else {
				_, err = f.platform.RevokePermission(f.ctx, host.RevokePermissionRequest{PluginInstanceID: f.installed, PermissionID: permission, ExpectedPolicyRevision: record.PolicyRevision, ExpectedManagementRevision: record.ManagementRevision, ExpectedRevokeEpoch: record.RevokeEpoch})
			}
			if err != nil {
				t.Fatal(err)
			}
			f.refreshMCPGateway(t)
			before := requests.Load()
			if _, err := call("mcp.call", map[string]any{"slot": "board", "tool": selected.Name, "arguments": map[string]any{}}); err == nil {
				t.Fatal("revoked resource opened")
			}
			if requests.Load() != before {
				t.Fatal("revoked MCP reached resource")
			}
		})
	}
}

func (f *installedConversationFixture) refreshMCPGateway(t *testing.T) {
	t.Helper()
	records, err := f.platform.ListPlugins(f.ctx)
	if err != nil {
		t.Fatal(err)
	}
	var revision uint64
	for _, record := range records {
		if record.PluginInstanceID == f.installed {
			revision = record.ManagementRevision
		}
	}
	bootstrap, err := f.platform.OpenSurface(f.ctx, host.OpenSurfaceRequest{PluginInstanceID: f.installed, SurfaceID: "document.view", ExpectedManagementRevision: revision})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.platform.PrepareSurface(f.ctx, host.PrepareSurfaceRequest{SurfaceInstanceID: bootstrap.SurfaceInstanceID, AssetTicket: bootstrap.AssetTicket}); err != nil {
		t.Fatal(err)
	}
	handshake := bridge.Handshake{PluginID: bootstrap.PluginID, SurfaceID: bootstrap.SurfaceID, SurfaceInstanceID: bootstrap.SurfaceInstanceID, ActiveFingerprint: bootstrap.ActiveFingerprint, BridgeNonce: bootstrap.BridgeNonce, AssetSessionNonce: bootstrap.AssetSessionNonce, ManagementRevision: bootstrap.ManagementRevision, RevokeEpoch: bootstrap.RevokeEpoch}
	gateway, err := f.platform.MintBridgeToken(f.ctx, host.MintBridgeTokenRequest{Handshake: handshake, BridgeChannelID: bootstrap.SurfaceInstanceID, HandshakeTranscriptSHA256: bridge.HandshakeTranscriptSHA256(handshake, bootstrap.SurfaceInstanceID)})
	if err != nil {
		t.Fatal(err)
	}
	f.gateway = host.CallMethodRequest{PluginInstanceID: f.installed, SurfaceInstanceID: bootstrap.SurfaceInstanceID, BridgeChannelID: bootstrap.SurfaceInstanceID, GatewayToken: gateway.GatewayToken}
}
