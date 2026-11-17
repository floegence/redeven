package ai

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type nativeMCPTestHost struct {
	pluginFlowerTestHost
	service     *Service
	source      capability.ExecutionBinding
	server      *mcp.Server
	connections atomic.Int32
}

func (h *nativeMCPTestHost) ConnectMCP(ctx context.Context, _ *session.Meta, source capability.ExecutionBinding, component pluginflower.MCPComponent, options *mcp.ClientOptions) (*mcp.ClientSession, error) {
	if source.Effect != capability.EffectExecute || component.Command != "test-device-mcp" {
		return nil, errors.New("native MCP source denied")
	}
	h.connections.Add(1)
	client, server := mcp.NewInMemoryTransports()
	ss, err := h.server.Connect(ctx, server, nil)
	if err != nil {
		return nil, err
	}
	cs, err := mcp.NewClient(&mcp.Implementation{Name: "fixture", Version: "1"}, options).Connect(ctx, client, nil)
	if err != nil {
		_ = ss.Close()
	}
	return cs, err
}

func (h *nativeMCPTestHost) InspectMCP(ctx context.Context, meta *session.Meta, request PluginFlowerMCPConfigurationRequest) (json.RawMessage, error) {
	input, _ := json.Marshal(request)
	source := h.source
	source.TargetMethod = "agent.conversation.client.execute"
	source.Target = capability.TargetDescriptor{Kind: "agent.conversation", Fields: map[string]any{"binding_id": request.BindingID}}
	result, err := h.service.InvokePluginFlower(ctx, meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: source}, Arguments: map[string]any{"binding_id": request.BindingID, "protocol": PluginFlowerClientProtocol, "operation": "mcp.inspect", "input_json": string(input)}})
	if err != nil {
		return nil, err
	}
	return json.RawMessage(result.(map[string]any)["output_json"].(string)), nil
}

func TestPluginNativeMCPOwnershipDiscoveryAndExactSelectedEffects(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "native-test"}
	profile := json.RawMessage(`{"id":"device","instructions":"Help","methods":[],"mcp_slots":[{"id":"board","required":true,"description":"Board tools"}],"mcp_components":[{"id":"board-server","slot":"board","transport":"stdio","command":"test-device-mcp"}]}`)
	binding, err := store.Bind(t.Context(), owner, "board-one", "device", "fingerprint", profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	host := &nativeMCPTestHost{service: svc, source: capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: binding.Fingerprint, Effect: capability.EffectExecute}, server: mcp.NewServer(&mcp.Implementation{Name: "Board", Version: "1"}, nil)}
	var calls atomic.Int32
	for _, name := range []string{"read_status", "erase"} {
		mcp.AddTool(host.server, &mcp.Tool{Name: name, Description: name}, func(context.Context, *mcp.CallToolRequest, struct{}) (*mcp.CallToolResult, any, error) {
			calls.Add(1)
			return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: "board-ready"}}}, nil, nil
		})
	}
	host.server.AddResource(&mcp.Resource{URI: "board://status", Name: "Status"}, func(context.Context, *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
		return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{{URI: "board://status", Text: "Ready"}}}, nil
	})
	svc.SetPluginFlowerHost(host)
	scope := PluginFlowerConfigurationScope{Installation: owner.Installation, BindingID: binding.ID}
	view, err := svc.GetPluginFlowerConfiguration(t.Context(), meta, scope)
	if err != nil {
		t.Fatal(err)
	}
	if len(view.MCP) != 1 || view.MCP[0].NativeSlot != "board" || host.connections.Load() != 0 || len(svc.mcpManager.List().Servers) != 0 {
		t.Fatal("native configuration leaked globally or started without a selection")
	}
	request := PluginFlowerMCPConfigurationRequest{PluginFlowerConfigurationScope: scope, ConnectionID: view.MCP[0].ID, Revision: 1, Input: MCPContentRequest{Operation: "catalog/read"}}
	if _, err := host.InspectMCP(t.Context(), meta, request); err == nil {
		t.Fatal("untrusted inspection admitted")
	}
	data, err := svc.ReadPluginFlowerMCPConfiguration(t.Context(), meta, request)
	if err != nil {
		t.Fatal(err)
	}
	var catalog mcpContentCatalog
	if json.Unmarshal(data, &catalog) != nil || len(catalog.Tools) != 2 || len(catalog.Resources) != 1 || host.connections.Load() != 1 {
		t.Fatal("catalog did not use one scoped protocol session")
	}
	var chosen PluginFlowerMCPTool
	for _, tool := range catalog.Tools {
		if tool.Definition.Name == "read_status" {
			chosen = tool
		}
	}
	selections := []pluginflower.MCPSelection{{Slot: "board", ID: request.ConnectionID, Revision: 1, Tools: true, Resources: true, Access: pluginflower.MCPAccess{ToolDigests: map[string]string{chosen.Name: chosen.SchemaDigest}, ResourceURIs: []string{"board://status"}}}}
	_, err = svc.UpdatePluginFlowerConfiguration(t.Context(), meta, PluginFlowerConfigurationPatch{PluginFlowerConfigurationScope: scope, Revision: binding.Revision, Area: "mcp", MCP: &selections})
	if err != nil {
		t.Fatal(err)
	}
	current, _ := store.Get(t.Context(), owner, binding.ID)
	decoded, _ := pluginflower.DecodeProfile(current.Profile)
	grants, err := pluginflower.DecodeGrants(current.Grants, decoded)
	if err != nil || len(grants.MCP[0].NativeTools) != 1 {
		t.Fatal("exact selected schema was not retained")
	}
	ctx, err := svc.pluginInvocationContext(t.Context(), meta, owner, binding.ID, host.source)
	if err != nil {
		t.Fatal(err)
	}
	native := ctx.Value(pluginNativeMCPKey{}).([]mcpServerRecord)
	run := &pluginFlowerRun{nativeMCP: native, grants: grants, authorize: func(ctx context.Context) error {
		return svc.validatePluginFlowerResult(ctx, meta, owner, binding.ID, host.source)
	}}
	ctx = context.WithValue(ctx, pluginMCPAuthorityKey{}, run)
	clientScope := pluginClientScope{service: svc, meta: meta, owner: owner, bindingID: binding.ID}
	if _, err := pluginMCPCall(ctx, clientScope, pluginMCPCallInput{Slot: "board", Tool: chosen.Name, Arguments: map[string]any{}}); err == nil {
		t.Fatal("direct call bypassed the conversation approval policy")
	}
	if _, err := svc.mcpManager.Call(ctx, chosen.Name, map[string]any{}); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 1 {
		t.Fatal("selected native call did not complete exactly once")
	}
	if _, err := svc.mcpManager.Call(t.Context(), chosen.Name, map[string]any{}); err == nil {
		t.Fatal("ordinary Flower found a native component")
	}
	for _, tool := range catalog.Tools {
		if tool.Name != chosen.Name {
			if _, err := svc.mcpManager.Call(ctx, tool.Name, map[string]any{}); err == nil {
				t.Fatal("unselected native tool dispatched")
			}
		}
	}
	other, err := store.Bind(t.Context(), owner, "board-two", "device", "fingerprint", profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	otherContext, err := svc.pluginInvocationContext(t.Context(), meta, owner, other.ID, host.source)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.mcpManager.selectedMCPServer(otherContext, MCPConnectionSelection{ID: request.ConnectionID, Revision: 1}); err == nil {
		t.Fatal("native connection crossed business objects")
	}
	if _, err := store.SetGrants(t.Context(), owner, binding.ID, current.Revision, json.RawMessage(`{}`)); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.mcpManager.Call(ctx, chosen.Name, map[string]any{}); err == nil {
		t.Fatal("revoked selection dispatched")
	}
	if calls.Load() != 1 || len(svc.mcpManager.Tools()) != 0 {
		t.Fatal("revocation or global isolation failed")
	}
	current, _ = store.Get(t.Context(), owner, binding.ID)
	grants.PermissionType = "full_access"
	raw, _ := json.Marshal(grants)
	if _, err := store.SetGrants(t.Context(), owner, binding.ID, current.Revision, raw); err != nil {
		t.Fatal(err)
	}
	ctx, err = svc.pluginInvocationContext(t.Context(), meta, owner, binding.ID, host.source)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pluginMCPCall(ctx, clientScope, pluginMCPCallInput{Slot: "board", Tool: chosen.Name, Arguments: map[string]any{}}); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 2 {
		t.Fatal("explicitly authorized direct call did not complete")
	}
	if _, err := pluginMCPCall(ctx, clientScope, pluginMCPCallInput{Slot: "another-slot", Tool: chosen.Name, Arguments: map[string]any{}}); err == nil {
		t.Fatal("direct call crossed slots")
	}
	if _, err := pluginMCPCall(ctx, clientScope, pluginMCPCallInput{Slot: "board", Tool: chosen.Name, Arguments: map[string]any{"unexpected": true}}); err == nil {
		t.Fatal("invalid tool arguments dispatched")
	}
	if calls.Load() != 2 {
		t.Fatal("rejected direct call reached MCP")
	}
}
