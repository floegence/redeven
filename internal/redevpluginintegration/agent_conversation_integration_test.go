package redevpluginintegration

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/redevpluginintegration/authorreference"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/bridge"
	"github.com/floegence/redevplugin/v3/pkg/execution"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/pluginpkg"
	"github.com/floegence/redevplugin/v3/pkg/registry"
	"github.com/floegence/redevplugin/v3/pkg/sessionctx"
)

type conversationServiceProvider struct {
	mu      sync.RWMutex
	service *ai.Service
}

func TestFlowerRegistersOnlyImplementedConversationContracts(t *testing.T) {
	contracts, err := authorreference.FlowerContracts()
	if err != nil {
		t.Fatal(err)
	}
	var versions []string
	for _, contract := range contracts {
		versions = append(versions, contract.Pin.ContractVersion)
	}
	if !slices.Equal(versions, []string{"1.4.0", "1.3.0", "1.2.0", "1.1.0", "1.0.0"}) {
		t.Fatalf("registered Flower contracts: %v", versions)
	}
}

func TestInstalledPluginFlowerHeadlessObserverPublishesContractSnapshot(t *testing.T) {
	f := newInstalledConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture")
	binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "headless", "profile": map[string]any{"id": "assistant", "instructions": "Help", "methods": []string{}}})
	if err != nil {
		t.Fatal(err)
	}
	conversation, err := f.call("agent.conversation.open", map[string]any{"binding_id": binding["binding_id"], "key": "main"})
	if err != nil {
		t.Fatal(err)
	}
	req := f.gateway
	req.Method = "agent.conversation.observe"
	req.Params = map[string]any{"binding_id": binding["binding_id"], "conversation_id": conversation["conversation_id"]}
	result, err := f.integration.host.CallPluginMethod(f.ctx, req)
	if err != nil || result.ExecutionID == "" {
		t.Fatalf("headless open: %+v %v", result, err)
	}
	defer func() { _, _ = f.integration.host.CancelExecution(f.ctx, result.ExecutionID, "test detached") }()
	ctx, cancel := context.WithTimeout(f.ctx, 5*time.Second)
	defer cancel()
	tick := time.NewTicker(10 * time.Millisecond)
	defer tick.Stop()
	for {
		events, err := f.integration.host.EventsAfter(ctx, result.ExecutionID, 0, 20)
		if err != nil {
			t.Fatal(err)
		}
		for _, event := range events {
			if event.Kind != execution.EventData {
				continue
			}
			raw, _ := event.Payload["data"].(string)
			data, err := base64.StdEncoding.DecodeString(raw)
			if err != nil {
				t.Fatal(err)
			}
			var observed ai.PluginFlowerEvent
			if err := json.Unmarshal(data, &observed); err != nil {
				t.Fatal(err)
			}
			if observed.Kind != "snapshot" || observed.Cursor == "" || observed.ConversationID != conversation["conversation_id"] || !strings.Contains(observed.DetailsJSON, "redeven.flower.events/1") {
				t.Fatalf("invalid headless snapshot: %s", data)
			}
			return
		}
		select {
		case <-ctx.Done():
			t.Fatal("headless observer emitted no snapshot")
		case <-tick.C:
		}
	}
}

func TestInstalledPluginFlowerObserverSurvivesConstructionAndOpeningRequest(t *testing.T) {
	f := newInstalledConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture")
	binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "observation", "profile": map[string]any{"id": "assistant", "instructions": "Help", "methods": []string{}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.call("agent.conversation.open", map[string]any{"binding_id": binding["binding_id"], "key": "main"}); err != nil {
		t.Fatal(err)
	}
	req := f.gateway
	req.Method = "agent.conversation.client.observe"
	req.Params = map[string]any{"binding_id": binding["binding_id"], "protocol": ai.PluginFlowerClientProtocol}
	opening, closeOpening := context.WithCancel(f.ctx)
	out, err := f.integration.host.CallPluginMethod(opening, req)
	closeOpening()
	if err != nil || out.ExecutionID == "" {
		t.Fatalf("observe: %+v %v", out, err)
	}
	deadline, cancel := context.WithTimeout(f.ctx, 5*time.Second)
	defer cancel()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		state, err := f.integration.host.GetExecution(deadline, out.ExecutionID)
		if err != nil {
			t.Fatal(err)
		}
		if state.Cursor >= 3 {
			if state.Status != execution.StatusRunning {
				t.Fatalf("observer terminated before baseline: %+v", state)
			}
			break
		}
		select {
		case <-deadline.Done():
			t.Fatalf("no complete baseline: %+v", state)
		case <-ticker.C:
		}
	}
	if _, err := f.integration.host.CancelExecution(deadline, out.ExecutionID, "view detached"); err != nil {
		t.Fatal(err)
	}
	for {
		state, err := f.integration.host.GetExecution(deadline, out.ExecutionID)
		if err != nil {
			t.Fatal(err)
		}
		if state.Status == execution.StatusCanceled || state.Status == execution.StatusCompleted {
			break
		}
		select {
		case <-deadline.Done():
			t.Fatalf("observer did not close: %+v", state)
		case <-ticker.C:
		}
	}
}

func (p *conversationServiceProvider) AcquireAIService(ctx context.Context) (*ai.Service, context.Context, uint64, func(), error) {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.service == nil {
		return nil, nil, 0, nil, fmt.Errorf("not ready")
	}
	return p.service, ctx, 1, func() {}, nil
}
func (p *conversationServiceProvider) set(s *ai.Service) { p.mu.Lock(); p.service = s; p.mu.Unlock() }

type installedConversationFixture struct {
	integration  *Integration
	platform     *host.Host
	packageBytes []byte
	service      *ai.Service
	store        *pluginflower.Store
	meta         *session.Meta
	ctx          context.Context
	installed    string
	gateway      host.CallMethodRequest
	receiver     host.SurfaceMethodsRequest
	dispose      host.DisposeSurfaceRequest
}

type installedConversationOptions struct {
	uiSource       []string
	agents         string // optional standalone agents.json for a public SDK consumer
	manifest       func(map[string]any)
	configure      func(*Options)
	grants         []string
	authorMethods  []string // exact capability declarations for an independent SDK consumer
	legacyContract bool
}

func conversationFixturePermissions(extra []string) []string {
	return append([]string{"agent.conversation.read", "agent.conversation.write", "agent.conversation.execute", "agent.conversation.delete", "agent.conversation.manage"}, extra...)
}

func newInstalledConversationFixture(t *testing.T, provider config.AIProvider, key string, uiSource ...string) *installedConversationFixture {
	return newInstalledConversationFixtureWith(t, provider, key, installedConversationOptions{uiSource: uiSource})
}
func newInstalledConversationFixtureWith(t *testing.T, provider config.AIProvider, key string, fixture installedConversationOptions) *installedConversationFixture {
	t.Helper()
	uiSource := fixture.uiSource
	root := t.TempDir()
	store, err := pluginflower.Open(filepath.Join(root, "bindings.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	meta := &session.Meta{ChannelID: "flower-channel", EndpointID: "flower-env", UserPublicID: "flower-user", NamespacePublicID: "flower-namespace", FloeApp: "com.floegence.redeven.agent", CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true}
	serviceProvider := &conversationServiceProvider{}
	options := ownerScopeTestOptions(t, root)
	options.AgentHomeDir = t.TempDir()
	options.Flower = serviceProvider
	options.FlowerStore = store
	options.PermissionPolicy = testPermissionPolicy(t, "execute_read_write")
	options.ResolveSessionMeta = func(id string) (*session.Meta, bool) { return meta, id == meta.ChannelID }
	if fixture.configure != nil {
		fixture.configure(&options)
	}
	// The product cancels its bounded initialization context as soon as New
	// returns. Integration.Close, not that opening deadline, owns live work.
	constructionCtx, finishConstruction := context.WithCancel(t.Context())
	integration, err := New(constructionCtx, options)
	finishConstruction()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = integration.Close() })
	svc, err := ai.NewService(ai.Options{StateDir: filepath.Join(root, "ai"), AgentHomeDir: options.AgentHomeDir, Shell: "/bin/sh", Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), PluginFlower: store, PluginFlowerHost: integration.FlowerHost(), Config: &config.AIConfig{CurrentModelID: provider.ID + "/" + provider.EffectiveModels()[0].ModelName, Providers: []config.AIProvider{provider}}, ResolveProviderAPIKey: func(id string) (string, bool, error) { return key, id == provider.ID, nil }})
	if err != nil {
		t.Fatal(err)
	}
	serviceProvider.set(svc)
	t.Cleanup(func() { serviceProvider.set(nil); _ = svc.Close() })
	request := authenticatedRequest(http.MethodPost, "/_redevplugin/api/plugins/catalog/query", meta.ChannelID)
	request.Body = io.NopCloser(strings.NewReader("{}"))
	request.Header.Set("Content-Type", "application/json")
	request = WithRouteRole(request, RouteRoleEnvTrusted)
	request, err = WithTrustedOrigin(request, "https://env.example.test")
	if err != nil {
		t.Fatal(err)
	}
	request.Host = "env.example.test"
	request.Header.Set("Origin", "https://env.example.test")
	request.Header.Set(csrfHeader, csrfProof)
	response := httptest.NewRecorder()
	integration.Handler().ServeHTTP(response, request)
	if response.Code != 200 {
		t.Fatalf("authenticate: %d %s", response.Code, response.Body.String())
	}
	resolved, err := canonicalPluginSessionContextFromMeta(meta.ChannelID, meta)
	if err != nil {
		t.Fatal(err)
	}
	resolved.CanRead = true
	resolved.CanWrite = true
	ctx := sessionctx.WithContext(context.WithValue(t.Context(), trustedOriginContextKey{}, "https://env.example.test"), resolved)
	contracts, err := authorreference.FlowerContracts()
	if err != nil {
		t.Fatal(err)
	}
	contract := contracts[0]
	if fixture.legacyContract {
		contract = contracts[len(contracts)-1]
	}
	methods := []any{}
	permissions := conversationFixturePermissions(fixture.grants)
	var authorGrants []string
	for _, method := range contract.Contract.Methods {
		if fixture.authorMethods != nil {
			if !slices.Contains(fixture.authorMethods, strings.TrimPrefix(method.Name, "agent.conversation.")) {
				continue
			}
			for _, permission := range method.RequiredPermissions {
				if !slices.Contains(authorGrants, permission) {
					authorGrants = append(authorGrants, permission)
				}
			}
		}
		if slices.ContainsFunc(method.RequiredPermissions, func(id string) bool { return !slices.Contains(permissions, id) }) {
			continue
		}
		methods = append(methods, map[string]any{"method": method.Name, "route": map[string]any{"kind": "capability", "binding_id": "flower", "target_method": method.Name}})
	}
	empty := map[string]any{"type": "object", "properties": map[string]any{}, "additionalProperties": false}
	valueSchema := map[string]any{"type": "object", "properties": map[string]any{"value": map[string]any{"type": "string", "maxLength": 256}}, "required": []string{"value"}, "additionalProperties": false}
	for _, name := range []string{"document.read", "document.apply"} {
		effect, input := "read", empty
		if name == "document.apply" {
			effect, input = "write", valueSchema
		}
		methods = append(methods, map[string]any{"method": name, "effect": effect, "execution": "sync", "route": map[string]any{"kind": "surface", "surface_id": "document.view"}, "request_schema": input, "response_schema": valueSchema})
	}
	manifest := map[string]any{"schema_version": "redevplugin.manifest.v9", "publisher": map[string]any{"publisher_id": "dev.redeven.acceptance", "display_name": "Acceptance"}, "plugin": map[string]any{"plugin_id": "dev.redeven.acceptance.conversation", "display_name": "Flower integration acceptance", "version": "1.0.0"}, "api": map[string]any{"major": 1, "required_features": []string{}, "optional_features": []string{}}, "permissions": []any{}, "presentation": map[string]any{"locales": map[string]any{"default": "en-US"}}, "surfaces": []any{map[string]any{"surface_id": "document.view", "kind": "view", "label": "Document", "entry": "ui/index.html", "web": map[string]any{"root": "ui", "spa": false}}}, "workers": []any{}, "capability_bindings": []any{map[string]any{"binding_id": "flower", "contract": contract.Pin}}, "methods": methods}
	if fixture.manifest != nil {
		fixture.manifest(manifest)
	}
	directory := t.TempDir()
	if err := os.Mkdir(filepath.Join(directory, "ui"), 0700); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(manifest)
	if err := os.WriteFile(filepath.Join(directory, "manifest.json"), raw, 0600); err != nil {
		t.Fatal(err)
	}
	if len(uiSource) > 0 {
		roleFiles := fixture.agents
		if roleFiles == "" {
			roleFiles = "testdata/flower-browser"
		}
		if err := os.CopyFS(directory, os.DirFS(roleFiles)); err != nil {
			t.Fatal(err)
		}
		if err := os.CopyFS(filepath.Join(directory, "ui"), os.DirFS(uiSource[0])); err != nil {
			t.Fatal(err)
		}
	} else if err := os.WriteFile(filepath.Join(directory, "ui/index.html"), []byte("<!doctype html><html><body>Flower integration acceptance</body></html>"), 0600); err != nil {
		t.Fatal(err)
	}
	var archive bytes.Buffer
	if _, err := pluginpkg.BuildFromDir(ctx, directory, &archive, pluginpkg.DefaultReadLimits()); err != nil {
		t.Fatal(err)
	}
	inspected, err := integration.host.InspectUploadedExternalPackage(ctx, host.InspectUploadedExternalPackageRequest{Intent: host.ExternalPackageIntent{Action: "install"}, Package: bytes.NewReader(archive.Bytes()), DeclaredSize: int64(archive.Len())})
	if err != nil {
		t.Fatal(err)
	}
	installed := installInspectedTestPackage(t, ctx, integration.host, inspected.InspectionID, inspected.InspectedHashes.PackageSHA256)
	f := &installedConversationFixture{packageBytes: bytes.Clone(archive.Bytes()), integration: integration, service: svc, store: store, meta: meta, ctx: ctx, installed: installed.PluginInstanceID}
	if fixture.authorMethods != nil {
		openConversationSurfaceWithPermissions(t, f, integration.host, authorGrants)
	} else {
		openConversationSurface(t, f, integration.host, fixture.grants)
	}
	return f
}

func openConversationSurface(t *testing.T, f *installedConversationFixture, platform *host.Host, grants []string) {
	t.Helper()
	openConversationSurfaceWithPermissions(t, f, platform, conversationFixturePermissions(grants))
}

func openConversationSurfaceWithPermissions(t *testing.T, f *installedConversationFixture, platform *host.Host, permissions []string) {
	t.Helper()
	ctx := f.ctx
	if platform != f.integration.host {
		permissions = nil
	}
	current := func() registry.PluginRecord {
		t.Helper()
		records, err := platform.ListPlugins(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range records {
			if r.PluginInstanceID == f.installed {
				return r
			}
		}
		t.Fatal("installation missing")
		return registry.PluginRecord{}
	}
	for _, permission := range permissions {
		r := current()
		if _, err := platform.GrantPermission(ctx, host.GrantPermissionRequest{PluginInstanceID: r.PluginInstanceID, PermissionID: permission, ExpectedPolicyRevision: r.PolicyRevision, ExpectedManagementRevision: r.ManagementRevision, ExpectedRevokeEpoch: r.RevokeEpoch}); err != nil {
			t.Fatal(err)
		}
	}
	r := current()
	openGrantedConversationSurface(t, f, platform, r)
}

func openGrantedConversationSurface(t *testing.T, f *installedConversationFixture, platform *host.Host, r registry.PluginRecord) {
	t.Helper()
	ctx := f.ctx
	bootstrap, err := platform.OpenSurface(ctx, host.OpenSurfaceRequest{PluginInstanceID: r.PluginInstanceID, SurfaceID: "document.view", SurfaceInstanceID: "flower-surface", ExpectedManagementRevision: r.ManagementRevision})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := platform.PrepareSurface(ctx, host.PrepareSurfaceRequest{SurfaceInstanceID: bootstrap.SurfaceInstanceID, AssetTicket: bootstrap.AssetTicket}); err != nil {
		t.Fatal(err)
	}
	handshake := bridge.Handshake{PluginID: bootstrap.PluginID, SurfaceID: bootstrap.SurfaceID, SurfaceInstanceID: bootstrap.SurfaceInstanceID, ActiveFingerprint: bootstrap.ActiveFingerprint, BridgeNonce: bootstrap.BridgeNonce, AssetSessionNonce: bootstrap.AssetSessionNonce, ManagementRevision: bootstrap.ManagementRevision, RevokeEpoch: bootstrap.RevokeEpoch}
	gateway, err := platform.MintBridgeToken(ctx, host.MintBridgeTokenRequest{Handshake: handshake, BridgeChannelID: "flower-bridge", HandshakeTranscriptSHA256: bridge.HandshakeTranscriptSHA256(handshake, "flower-bridge")})
	if err != nil {
		t.Fatal(err)
	}
	receiver := host.SurfaceMethodsRequest{PluginInstanceID: r.PluginInstanceID, SurfaceInstanceID: "flower-surface", BridgeChannelID: "flower-bridge", GatewayToken: gateway.GatewayToken, Operation: "register", Methods: []string{"document.read", "document.apply"}}
	registered, err := platform.SurfaceMethods(ctx, receiver)
	if err != nil {
		t.Fatal(err)
	}
	receiver.ReceiverID = registered.ReceiverID
	receiver.Methods = nil
	f.platform = platform
	f.dispose = host.DisposeSurfaceRequest{SurfaceInstanceID: bootstrap.SurfaceInstanceID, BridgeNonce: bootstrap.BridgeNonce}
	f.gateway = host.CallMethodRequest{PluginInstanceID: r.PluginInstanceID, SurfaceInstanceID: receiver.SurfaceInstanceID, BridgeChannelID: receiver.BridgeChannelID, GatewayToken: gateway.GatewayToken}
	f.receiver = receiver
}

func (f *installedConversationFixture) call(method string, params map[string]any) (map[string]any, error) {
	req := f.gateway
	req.Method = method
	// Match the canonical JSON values produced by the HTTP gateway.
	encoded, err := json.Marshal(params)
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(encoded, &req.Params); err != nil {
		return nil, err
	}
	out, err := f.platform.CallPluginMethod(f.ctx, req)
	if err != nil {
		return nil, err
	}
	raw, err := json.Marshal(out.Data)
	if err != nil {
		return nil, err
	}
	var result map[string]any
	err = json.Unmarshal(raw, &result)
	return result, err
}

func TestInstalledPluginFlowerTemporaryWindowEndsOnSurfaceDisposal(t *testing.T) {
	const move, reply = "private-test-move-F7-9eed", "private-test-reply-D4-5e43"
	var providerCalls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		providerCalls.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, `data: {"type":"response.completed","response":{"id":"answer","status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":%q}]}]}}`+"\n\n", reply)
	}))
	defer provider.Close()
	var root string
	f := newInstalledConversationFixtureWith(t, config.AIProvider{ID: "fixture", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture", installedConversationOptions{configure: func(o *Options) { root = o.StateDir }})
	b, err := f.call("agent.conversation.bind", map[string]any{"object_key": "game", "profile": map[string]any{"id": "opponent", "instructions": "Play", "methods": []string{}}})
	if err != nil {
		t.Fatal(err)
	}
	open := func(lifetime string) any {
		t.Helper()
		v, err := f.call("agent.conversation.open", map[string]any{"binding_id": b["binding_id"], "key": "board", "lifetime": lifetime})
		if err != nil {
			t.Fatal(err)
		}
		return v["conversation_id"]
	}
	durable, first := open("persistent"), open("temporary")
	if first == durable || open("temporary") != first {
		t.Fatal("window identity")
	}
	args := map[string]any{"binding_id": b["binding_id"], "conversation_id": first}
	if _, err := f.call("agent.conversation.send", map[string]any{"binding_id": b["binding_id"], "conversation_id": first, "text": move, "request_id": "one-move"}); err != nil {
		t.Fatal(err)
	}
	read := map[string]any{"binding_id": b["binding_id"], "conversation_id": first}
	seen := false
	for deadline := time.Now().Add(20 * time.Second); !seen && time.Now().Before(deadline); {
		page, err := f.call("agent.conversation.events.read", read)
		if err != nil {
			t.Fatal(err)
		}
		for _, item := range page["events"].([]any) {
			event := item.(map[string]any)
			read["after"] = event["cursor"]
			raw, _ := json.Marshal(event)
			seen = seen || bytes.Contains(raw, []byte(reply))
		}
	}
	if !seen {
		t.Fatal("no temporary reply on the installed bridge")
	}
	callsBeforeRead := providerCalls.Load()
	for _, tc := range []struct {
		conversation  any
		request, want string
	}{{first, "one-move", `{"state":"completed","text":"` + reply + `"}`}, {durable, "one-move", `{"state":"unknown"}`}, {first, "absent", `{"state":"unknown"}`}} {
		for deadline := time.Now().Add(15 * time.Second); ; {
			page, err := f.call("agent.conversation.client.read", map[string]any{"binding_id": b["binding_id"], "conversation_id": tc.conversation, "protocol": ai.PluginFlowerClientProtocol, "operation": "conversation.reply", "input_json": fmt.Sprintf(`{"request_id":%q}`, tc.request)})
			if err != nil {
				t.Fatal(err)
			}
			if page["output_json"] == tc.want {
				break
			}
			if time.Now().After(deadline) {
				t.Fatalf("reply: %v, want %s", page, tc.want)
			}
			time.Sleep(20 * time.Millisecond)
		}
	}
	if callsBeforeRead == 0 || providerCalls.Load() != callsBeforeRead {
		t.Fatal("reading original, missing or unrelated replies dispatched model work")
	}
	if _, err := f.call("agent.conversation.observe", args); err == nil {
		t.Fatal("durable event queue admitted a temporary conversation")
	}
	if err := f.platform.DisposeSurface(f.ctx, f.dispose); err != nil {
		t.Fatal(err)
	}
	records, err := f.platform.ListPlugins(f.ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range records {
		if r.PluginInstanceID == f.installed {
			openGrantedConversationSurface(t, f, f.platform, r)
			break
		}
	}
	if fresh := open("temporary"); fresh == first {
		t.Fatal("reopened deleted window")
	}
	get := f.gateway
	get.Method, get.Params = "agent.conversation.get", args
	if _, err := f.platform.CallPluginMethod(f.ctx, get); err == nil {
		t.Fatal("stale handle survived disposal")
	} else if business, ok := host.AsValidatedCapabilityBusinessError(err); !ok || business.Code != "CONVERSATION_CLOSED" {
		t.Fatalf("stale handle: %v", err)
	}
	if open("persistent") != durable {
		t.Fatal("disposal affected durable conversation")
	}
	var control, flower bool
	if err := filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.Contains(d.Name(), ".sqlite") {
			return err
		}
		control = control || d.Name() == "control.sqlite"
		flower = flower || d.Name() == "floret_threads.sqlite"
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for _, marker := range []string{move, reply} {
			if bytes.Contains(raw, []byte(marker)) {
				return fmt.Errorf("temporary content written to %s", path)
			}
			// Match an interior base64 fragment for every possible alignment.
			for offset := 0; offset < 3; offset++ {
				span := (len(marker) - offset) / 3 * 3
				encoded := base64.StdEncoding.EncodeToString([]byte(marker[offset : offset+span]))
				if bytes.Contains(raw, []byte(encoded)) {
					return fmt.Errorf("encoded temporary content written to %s", path)
				}
			}
		}
		return nil
	}); err != nil || !control || !flower {
		t.Fatalf("database inspection: control=%v flower=%v err=%v", control, flower, err)
	}
}

func TestInstalledPluginFlowerExecutesNativeMethodAndKeepsHistoryScoped(t *testing.T) {
	qualifyConversationNativeMethod(t, false)
}

func TestAuthorFlowerExecutesNativeMethodAndKeepsHistoryScoped(t *testing.T) {
	qualifyConversationNativeMethod(t, true)
}

func qualifyConversationNativeMethod(t *testing.T, preview bool) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid", 400)
			return
		}
		var requestedTool string
		tools, _ := body["tools"].([]any)
		messages, _ := body["input"].([]any)
		hasResult := false
		for _, raw := range messages {
			m, _ := raw.(map[string]any)
			if m["type"] == "function_call_output" {
				hasResult = true
			}
		}
		for _, raw := range tools {
			tool, _ := raw.(map[string]any)
			description, _ := tool["description"].(string)
			if strings.HasPrefix(description, "document.apply:") {
				requestedTool, _ = tool["name"].(string)
			}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		emit := func(v any) {
			raw, _ := json.Marshal(v)
			_, _ = fmt.Fprintf(w, "data: %s\n\n", raw)
			w.(http.Flusher).Flush()
		}
		output := []any{map[string]any{"type": "message", "role": "assistant", "content": []any{map[string]any{"type": "output_text", "text": "Applied and confirmed."}}}}
		if len(tools) > 0 && !hasResult {
			if requestedTool == "" {
				t.Error("installed native method absent from provider request")
			}
			output = []any{map[string]any{"type": "function_call", "id": "item-native-apply", "call_id": "native-apply", "name": requestedTool, "arguments": `{"value":"plugin-flower-verified"}`}}
		}
		emit(map[string]any{"type": "response.completed", "response": map[string]any{"id": "reply", "status": "completed", "output": output}})
	}))
	defer provider.Close()
	configuration := config.AIProvider{ID: "deepseek", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}
	var f *installedConversationFixture
	if preview {
		f = authorConversationFixture(t, configuration)
		d, ctx, owner, artifact := stageAuthorConversation(t, f, "native-method-preview")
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
	} else {
		f = newInstalledConversationFixture(t, configuration, "fixture")
	}
	binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "document-alpha", "profile": map[string]any{"id": "assistant", "instructions": "Use document methods to perform requested work.", "methods": []string{"document.read", "document.apply"}}})
	if err != nil {
		t.Fatal("public bind", err)
	}
	bindingID := binding["binding_id"].(string)
	mode := "full_access"
	if _, err := f.service.UpdatePluginFlowerConfiguration(f.ctx, f.meta, ai.PluginFlowerConfigurationPatch{PluginFlowerConfigurationScope: ai.PluginFlowerConfigurationScope{Installation: f.installed, BindingID: bindingID}, Revision: int64(binding["revision"].(float64)), Area: "permissions", PermissionType: &mode}); err != nil {
		t.Fatal(err)
	}
	conversation, err := f.call("agent.conversation.open", map[string]any{"binding_id": bindingID, "key": "main", "title": "Private plugin conversation"})
	if err != nil {
		t.Fatal("public open", err)
	}
	conversationID := conversation["conversation_id"].(string)
	receipt, err := f.call("agent.conversation.send", map[string]any{"binding_id": bindingID, "conversation_id": conversationID, "request_id": "apply-once", "text": "Set the document value to plugin-flower-verified.", "model_id": "deepseek/deepseek-flash"})
	if err != nil {
		t.Fatal("public send", err)
	}
	if receipt["state"] != "accepted" {
		t.Fatalf("send receipt: %+v", receipt)
	}
	claim := f.receiver
	claim.Operation = "claim"
	ctx, cancel := context.WithTimeout(f.ctx, 15*time.Second)
	defer cancel()
	var native host.SurfaceMethodsResult
	for {
		native, err = f.platform.SurfaceMethods(ctx, claim)
		if err != nil {
			t.Fatal(err)
		}
		if native.Invocation != nil {
			break
		}
		if ctx.Err() != nil {
			t.Fatal(ctx.Err())
		}
	}
	if native.Invocation.Method != "document.apply" || native.Invocation.Params["value"] != "plugin-flower-verified" {
		t.Fatalf("wrong native effect: %+v", native.Invocation)
	}
	complete := f.receiver
	complete.Operation = "complete"
	complete.InvocationID = native.Invocation.InvocationID
	complete.Data = map[string]any{"value": "plugin-flower-verified"}
	if _, err := f.platform.SurfaceMethods(ctx, complete); err != nil {
		t.Fatal(err)
	}
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		state, err := f.call("agent.conversation.get", map[string]any{"binding_id": bindingID, "conversation_id": conversationID})
		if err != nil {
			t.Fatal(err)
		}
		if state["state"] == "idle" {
			break
		}
		select {
		case <-ctx.Done():
			t.Fatalf("canonical did not settle: %+v", state)
		case <-ticker.C:
		}
	}
	if list, err := f.service.ListThreads(ctx, f.meta, 50, ""); err != nil || len(list.Threads) != 0 {
		t.Fatalf("ordinary Flower history leaked: %+v %v", list, err)
	}
	publicHistory, err := f.call("agent.conversation.history", map[string]any{"binding_id": bindingID, "conversation_id": conversationID})
	if err != nil {
		t.Fatal(err)
	}
	toolRows := 0
	for _, raw := range publicHistory["items"].([]any) {
		row := raw.(map[string]any)
		if row["role"] != "tool" {
			continue
		}
		toolRows++
		if row["tool_status"] != "success" || row["preview"] != "" {
			t.Fatalf("public tool status: %+v", row)
		}
		if _, err := f.call("agent.conversation.body", map[string]any{"binding_id": bindingID, "conversation_id": conversationID, "ref": row["id"]}); err == nil {
			t.Fatal("tool status granted access to private content")
		}
	}
	if toolRows == 0 {
		t.Fatal("public history omitted the completed tool")
	}
	owner := pluginflower.Owner{User: f.meta.UserPublicID, Environment: f.meta.EndpointID, Installation: f.installed}
	c, err := f.store.Conversation(ctx, owner, bindingID, conversationID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.GetThread(ctx, f.meta, c.ThreadID); err == nil {
		t.Fatal("ordinary direct route acquired plugin history")
	}
	other, err := f.call("agent.conversation.bind", map[string]any{"object_key": "document-beta", "profile": map[string]any{"id": "assistant", "instructions": "Help", "methods": []string{"document.read"}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.call("agent.conversation.get", map[string]any{"binding_id": other["binding_id"], "conversation_id": conversationID}); err == nil {
		t.Fatal("sibling business object read private history")
	}
}

func TestInstalledPluginFlowerUninstallRetainsOrPurgesItsOwnData(t *testing.T) {
	for _, remove := range []bool{false, true} {
		t.Run(fmt.Sprint(remove), func(t *testing.T) {
			f := newInstalledConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture")
			binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "retention", "profile": map[string]any{"id": "assistant", "instructions": "Help", "methods": []string{}}})
			if err != nil {
				t.Fatal(err)
			}
			id := binding["binding_id"].(string)
			conversation, err := f.call("agent.conversation.open", map[string]any{"binding_id": id, "key": "history"})
			if err != nil {
				t.Fatal(err)
			}
			owner := pluginflower.Owner{User: f.meta.UserPublicID, Environment: f.meta.EndpointID, Installation: f.installed}
			canonical, err := f.store.Conversation(f.ctx, owner, id, conversation["conversation_id"].(string))
			if err != nil {
				t.Fatal(err)
			}
			records, err := f.integration.host.ListPlugins(f.ctx)
			if err != nil || len(records) != 1 {
				t.Fatal(err)
			}
			if _, err := f.integration.host.UninstallPlugin(f.ctx, host.UninstallRequest{PluginInstanceID: f.installed, ExpectedManagementRevision: records[0].ManagementRevision, DeleteData: remove}); err != nil {
				t.Fatal(err)
			}
			waitState := func(want string) {
				t.Helper()
				ctx, cancel := context.WithTimeout(f.ctx, 8*time.Second)
				defer cancel()
				tick := time.NewTicker(10 * time.Millisecond)
				defer tick.Stop()
				for {
					current, err := f.store.Get(ctx, owner, id)
					if err != nil {
						t.Fatal(err)
					}
					if current.Lifecycle == want {
						return
					}
					select {
					case <-ctx.Done():
						t.Fatalf("lifecycle=%s, want=%s", current.Lifecycle, want)
					case <-tick.C:
					}
				}
			}
			if !remove {
				waitState("suspended")
				if _, err := f.store.Conversation(f.ctx, owner, id, canonical.ID); err != nil {
					t.Fatal("retained history lost", err)
				}
				retained, err := f.integration.host.ListRetainedData(f.ctx, host.ListRetainedDataRequest{PluginInstanceID: f.installed})
				if err != nil || len(retained) != 1 {
					t.Fatalf("retained=%+v %v", retained, err)
				}
				if _, err := f.integration.host.DeleteRetainedData(f.ctx, host.DeleteRetainedDataRequest{PluginInstanceID: f.installed, ExpectedBindingRevision: retained[0].Revision}); err != nil {
					t.Fatal(err)
				}
			}
			waitState("deleted")
			if list, err := f.service.ListThreads(f.ctx, f.meta, 50, ""); err != nil || len(list.Threads) != 0 {
				t.Fatalf("uninstalled history escaped isolation: %+v %v", list, err)
			}
			if _, err := f.call("agent.conversation.get", map[string]any{"binding_id": id, "conversation_id": canonical.ID}); err == nil {
				t.Fatal("revoked surface still read deleted history")
			}
		})
	}
}

func TestInstalledPluginFlowerPreservesPublishedLegacyContract(t *testing.T) {
	f := newInstalledConversationFixtureWith(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture", installedConversationOptions{legacyContract: true})
	binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "legacy", "profile": map[string]any{"id": "assistant", "instructions": "Help", "methods": []string{}}})
	if err != nil {
		t.Fatal(err)
	}
	conversation, err := f.call("agent.conversation.open", map[string]any{"binding_id": binding["binding_id"], "key": "main"})
	if err != nil {
		t.Fatal(err)
	}
	read, err := f.call("agent.conversation.client.read", map[string]any{"binding_id": binding["binding_id"], "protocol": ai.PluginFlowerClientProtocol, "operation": "conversation.resolve", "input_json": `{"id":"` + conversation["conversation_id"].(string) + `"}`})
	if err != nil {
		t.Fatal(err)
	}
	var identity map[string]any
	if json.Unmarshal([]byte(read["output_json"].(string)), &identity) != nil || identity["conversation_id"] != conversation["conversation_id"] || identity["thread_id"] == "" {
		t.Fatal("legacy client did not resolve its own conversation")
	}
}

func TestInstalledPluginFlowerRetainedRecoveryUsesExactPlatformReceipt(t *testing.T) {
	f := newInstalledConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}, "fixture")
	binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "recovery", "profile": map[string]any{"id": "assistant", "instructions": "Help", "methods": []string{}}})
	if err != nil {
		t.Fatal(err)
	}
	source := pluginflower.Owner{User: f.meta.UserPublicID, Environment: f.meta.EndpointID, Installation: f.installed}
	old, err := f.store.Get(f.ctx, source, binding["binding_id"].(string))
	if err != nil {
		t.Fatal(err)
	}
	inspected, err := f.integration.host.InspectUploadedExternalPackage(f.ctx, host.InspectUploadedExternalPackageRequest{Intent: host.ExternalPackageIntent{Action: "install"}, Package: bytes.NewReader(f.packageBytes), DeclaredSize: int64(len(f.packageBytes))})
	if err != nil {
		t.Fatal(err)
	}
	installed := installInspectedTestPackage(t, f.ctx, f.integration.host, inspected.InspectionID, inspected.InspectedHashes.PackageSHA256)
	target := source
	target.Installation = installed.PluginInstanceID
	fresh, err := f.store.Bind(f.ctx, target, old.ObjectKey, old.ProfileID, old.Fingerprint, old.Profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	records, err := f.integration.host.ListPlugins(f.ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, record := range records {
		if record.PluginInstanceID == source.Installation {
			_, err = f.integration.host.UninstallPlugin(f.ctx, host.UninstallRequest{PluginInstanceID: record.PluginInstanceID, ExpectedManagementRevision: record.ManagementRevision})
		} else if record.PluginInstanceID == target.Installation {
			_, err = f.integration.host.DisablePlugin(f.ctx, host.DisableRequest{PluginInstanceID: record.PluginInstanceID, ExpectedManagementRevision: record.ManagementRevision})
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	plan, err := f.integration.host.InspectRetainedRecovery(f.ctx, host.InspectRetainedRecoveryRequest{SourcePluginInstanceID: source.Installation, TargetPluginInstanceID: target.Installation})
	if err != nil {
		t.Fatal(err)
	}
	if err := f.store.ApplyInstallationLifecycle(f.ctx, pluginflower.InstallationLifecycle{EventID: "lost-recovery-receipt", Installation: target.Installation, SourceInstallation: source.Installation, PlanHash: plan.PlanHash, Operation: "retained_recovered", Outcome: "unknown"}); err != nil {
		t.Fatal(err)
	}
	request := func(action string, input host.RetainedRecoveryRequest) *httptest.ResponseRecorder {
		t.Helper()
		body, _ := json.Marshal(input)
		req := authenticatedRequest(http.MethodPost, "/_redevplugin/api/plugins/retained-data/recovery/"+action, f.meta.ChannelID)
		req.Body = io.NopCloser(bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req = WithRouteRole(req, RouteRoleEnvTrusted)
		req, err = WithTrustedOrigin(req, "https://env.example.test")
		if err != nil {
			t.Fatal(err)
		}
		req.Host = "env.example.test"
		req.Header.Set("Origin", "https://env.example.test")
		req.Header.Set(csrfHeader, csrfProof)
		response := httptest.NewRecorder()
		f.integration.Handler().ServeHTTP(response, req)
		return response
	}
	changed := plan
	changed.PlanHash = strings.Repeat("0", 64)
	if response := request("status", changed); response.Code == 200 {
		t.Fatal("tampered plan reconciled")
	}
	if response := request("status", plan); response.Code != 200 {
		t.Fatalf("pending %d %s", response.Code, response.Body.String())
	}
	sealed, _ := f.store.Get(f.ctx, source, old.ID)
	if sealed.Lifecycle != "suspended" {
		t.Fatal("pending status guessed recovery")
	}
	if response := request("commit", plan); response.Code != 200 {
		t.Fatalf("commit %d %s", response.Code, response.Body.String())
	}
	for range 3 {
		response := request("status", plan)
		if response.Code != 200 {
			t.Fatalf("status %d %s", response.Code, response.Body.String())
		}
		restored, err := f.store.Get(f.ctx, target, old.ID)
		if err != nil || restored.Lifecycle != "active" {
			t.Fatalf("restored %+v %v", restored, err)
		}
		retained, err := f.store.Get(f.ctx, source, fresh.ID)
		if err != nil || retained.Lifecycle != "suspended" {
			t.Fatalf("retained %+v %v", retained, err)
		}
	}
	if response := request("commit", plan); response.Code == 200 {
		t.Fatal("repeated commit reversed recovery")
	}
}
