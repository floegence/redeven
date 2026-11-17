package redevpluginintegration

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/process"
	"github.com/floegence/redevplugin/v3/pkg/sessionctx"
	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

var _ ai.PluginFlowerMCPHost = (*pluginFlowerNativeHost)(nil)

// This is protocol framing over the released platform resource owner. Every
// request and byte stream retains the original invocation and its independent
// process/network grant; no ambient process or HTTP client is substituted.
func (h *pluginFlowerNativeHost) ConnectMCP(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding, component pluginflower.MCPComponent, options *mcp.ClientOptions) (*mcp.ClientSession, error) {
	ctx, platform, err := h.context(ctx, meta, source)
	if err != nil {
		return nil, err
	}
	var transport mcp.Transport
	var closeProcess func() error
	switch component.Transport {
	case "stdio":
		references := map[string]string{}
		for _, credential := range component.Credentials {
			references[credential.Name] = credential.SecretRef
		}
		requestID, err := uuid.NewRandom()
		if err != nil {
			return nil, err
		}
		resource, err := platform.OpenCapabilityProcess(ctx, source, process.StartRequest{Program: component.Command, Argv: component.Args, SecretReferences: references, ClientKey: "flower-mcp:" + requestID.String()})
		if err != nil {
			return nil, err
		}
		closeProcess = resource.Close
		// stderr is intentionally not mixed into the JSON-RPC stream or model data.
		go func() { _, _ = io.Copy(io.Discard, resource.Stderr) }()
		transport = &mcp.IOTransport{Reader: resource.Stdout, Writer: resource.Stdin}
	case "streamable_http":
		if component.ConnectorID == "" || len(component.Credentials) != 0 {
			return nil, pluginflower.ErrInvalid
		}
		transport = &mcp.StreamableClientTransport{Endpoint: component.URL,
			HTTPClient: &http.Client{Transport: pluginMCPHTTPTransport{h: h, meta: meta, source: source, connector: component.ConnectorID}, CheckRedirect: func(*http.Request, []*http.Request) error {
				return errors.New("MCP redirects require an explicitly reviewed connection")
			}},
			MaxRetries: -1, DisableStandaloneSSE: true, MaxEventSize: 48 << 20}
	default:
		return nil, pluginflower.ErrInvalid
	}
	result, err := mcp.NewClient(&mcp.Implementation{Name: "Redeven Flower", Version: "1"}, options).Connect(ctx, transport, nil)
	if err != nil && closeProcess != nil {
		_ = closeProcess()
	}
	return result, err
}

type pluginMCPHTTPTransport struct {
	h         *pluginFlowerNativeHost
	meta      *session.Meta
	source    capability.ExecutionBinding
	connector string
}

func (t pluginMCPHTTPTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	ctx, platform, err := t.h.context(request.Context(), t.meta, t.source)
	if err != nil {
		return nil, err
	}
	return platform.OpenCapabilityHTTP(ctx, t.source, t.connector, request)
}

// Only the authenticated settings path installs the private AI inspection
// context. The platform creates an execute Source; callers cannot forge one.
func (h *pluginFlowerNativeHost) InspectMCP(ctx context.Context, meta *session.Meta, request ai.PluginFlowerMCPConfigurationRequest) (json.RawMessage, error) {
	platform, sessions, err := h.target(request.Installation)
	if err != nil || meta == nil {
		return nil, pluginflower.ErrUnavailable
	}
	scope, err := sessions.ResolveSession(ctx, meta.ChannelID)
	if err != nil {
		return nil, err
	}
	current, err := sessions.ResolveCurrentMeta(ctx, scope)
	if err != nil || current.UserPublicID != meta.UserPublicID || current.EndpointID != meta.EndpointID || current.ChannelID != meta.ChannelID {
		return nil, pluginflower.ErrUnavailable
	}
	ctx = sessionctx.WithContext(ctx, scope)
	raw, err := json.Marshal(request)
	if err != nil {
		return nil, err
	}
	result, err := platform.CallInstalledCapability(ctx, host.InstalledCapabilityRequest{PluginInstanceID: request.Installation, Method: "agent.conversation.client.execute", Params: map[string]any{"binding_id": request.BindingID, "protocol": ai.PluginFlowerClientProtocol, "operation": "mcp.inspect", "input_json": string(raw)}})
	if err != nil {
		return nil, err
	}
	data, ok := result.Data.(map[string]any)
	if !ok {
		return nil, pluginflower.ErrUnavailable
	}
	output, ok := data["output_json"].(string)
	if !ok || !json.Valid([]byte(output)) {
		return nil, pluginflower.ErrUnavailable
	}
	return json.RawMessage(output), nil
}
