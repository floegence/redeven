//go:build floeterm_native

package agent

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"testing"
	"time"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
	"github.com/floegence/flowersec/flowersec-go/v8/controlplane"
	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/config"
	envui "github.com/floegence/redeven/internal/envapp/ui"
	"github.com/floegence/redeven/internal/session"
)

// The fixture substitutes the Region issuer and the model. The real Agent
// spends each grant, serves encrypted HTTP and terminal streams, and must
// fully retire channel A before client B can start.
func TestCloudSharedTerminalClientExit(t *testing.T) {
	if os.Getenv("REDEVEN_CLOUD_TERMINAL_ACCEPTANCE") != "1" {
		t.Skip("explicit Cloud browser acceptance")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 210*time.Second)
	defer cancel()
	cfg := cloudLinkRemoteConfig(t, "")
	cfg.Shell = "/bin/bash"
	root := t.TempDir()
	configPath := filepath.Join(root, "local-environment", "config.json")
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(config.Save(configPath, cfg))
	a, err := New(Options{Config: cfg, ConfigPath: configPath, StateRoot: root, AccessGate: accessgate.New(accessgate.Options{}), EffectiveRunMode: "remote", Version: "dev", LogOutput: os.Stderr})
	must(err)
	a.runCtx = ctx
	a.controlRegistered = true
	authority := &turnAuthorityFixture{ttl: 4}
	a.controlRPC = authority
	defer func() {
		if authority.checks.Load() < 3 {
			t.Error("missing turn renewals")
		}
	}()
	defer func() {
		cancel()
		a.beginSessionShutdown()
		a.stopAllSessions()
		if !a.waitForSessions(5 * time.Second) {
			t.Error("Cloud channels not drained")
		}
		a.term.Cleanup()
		must(a.code.Close())
	}()
	origin, err := a.code.ExternalOriginForEnvApp(cfg.EnvironmentID)
	must(err)
	// Region provides static assets and a controlling service worker. Session
	// HTTP and the terminal stream both use the actual data channels.
	region := http.NewServeMux()
	region.Handle("/_redeven_proxy/", http.StripPrefix("/_redeven_proxy/", http.FileServerFS(envui.DistFS())))
	region.HandleFunc("/_redeven_sw.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/javascript")
		fmt.Fprint(w, "self.oninstall=()=>self.skipWaiting();self.onactivate=e=>e.waitUntil(self.clients.claim());")
	})
	identity := httptest.NewTLSServer(region)
	defer identity.Close()
	controllerOrigin := identity.URL
	spki := sha256.Sum256(identity.Certificate().RawSubjectPublicKeyInfo)
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	ws := flowersec.NewWebSocketTunnelListener()
	url := "wss://" + listener.Addr().String() + flowersec.WebSocketTunnelPath
	records := make(map[string]controlplane.AuthorizationRecord)
	tunnel, err := flowersec.NewTunnelRuntime(flowersec.TunnelRuntimeOptions{
		AllowedOrigins: []string{controllerOrigin, cfg.AccessPointOrigin}, Listeners: []flowersec.TunnelListener{ws}, IngressEndpoints: map[flowersec.TunnelListener]string{ws: url},
		Authorize: func(_ context.Context, request controlplane.RuntimeAuthorizationRequest) (controlplane.TunnelAuthorizationResponse, error) {
			record, ok := records[request.LookupKey()]
			if !ok {
				return controlplane.TunnelAuthorizationResponse{}, fmt.Errorf("unknown fixture artifact")
			}
			return controlplane.AuthorizeTunnelRuntime(request, record, "window-"+request.LookupKey()[:8])
		},
		Release: func(context.Context, string) {},
	})
	if err != nil {
		t.Fatal(err)
	}

	certificate, roots := identity.TLS.Certificates[0], x509.NewCertPool()
	roots.AddCert(identity.Certificate())
	relay, err := flowersec.NewWebSocketHTTPServer(flowersec.WebSocketHTTPServerOptions{Handler: tunnel.Handler(), TLSConfig: &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{certificate}}})
	if err != nil {
		listener.Close()
		t.Fatal(err)
	}
	defer relay.Close()

	endpoints, err := controlplane.NewEndpointSet(controlplane.EndpointConfig{ID: "relay", URL: url, TLS: controlplane.CAPolicy()})
	if err != nil {
		t.Fatal(err)
	}

	a.controlTrustRoots = roots
	const scopeJSON = `{"appBasePath":"/_redeven_proxy/","http":{"additionalPathPrefixes":["/_redevplugin/api/plugins/"],"extraRequestHeaders":["X-ReDevPlugin-CSRF"]},"limits":{"maxWsFrameBytes":33554432},"mode":"service_worker","serviceWorker":{"scope":"/","scriptUrl":"/_redeven_sw.js"},"version":2}`
	scope := controlplane.Scope{Name: "proxy.runtime", Version: 2, Critical: true, Payload: json.RawMessage(scopeJSON)}
	type connection struct {
		artifacts     map[string]string
		notifications [][]byte
	}
	var clients []connection
	for _, client := range []string{"first", "no-shell", "after-question", "other-input", "owner-input", "after-approval", "other-approval", "owner-approval", "revoked", "cancel", "reopened", "after-input", "two-exits", "completed", "split"} {
		member := "user"
		if client == "other-approval" || client == "other-input" {
			member = "other"
		}
		c := connection{artifacts: map[string]string{"appOrigin": origin, "controllerOrigin": controllerOrigin, "namespace": cfg.CloudAssociation.NamespacePublicID, "env": cfg.EnvironmentID, "spki": base64.StdEncoding.EncodeToString(spki[:]), "scope": scopeJSON}}
		for _, kind := range []string{"envapp_proxy", "envapp_rpc"} {
			id := client + "-" + kind
			expiry := time.Now().Add(4 * time.Minute).Truncate(time.Second)
			pair, err := controlplane.NewIssuer().IssueTunnelPair(controlplane.TunnelIssueOptions{
				Session:   controlplane.SessionOptions{ChannelID: id, ExpiresAt: expiry, MaxInboundStreams: 128},
				Endpoints: endpoints, RendezvousGroupID: id, ListenerAudience: "terminal-relay",
				FirstEndpointID: "browser", SecondEndpointID: "runtime",
				FirstMetadata: controlplane.ArtifactMetadata{Scopes: []controlplane.Scope{scope}},
			})
			must(err)
			records[pair.First.LookupKey()], records[pair.Second.LookupKey()] = pair.First.AuthorizationRecord(), pair.Second.AuthorizationRecord()
			notice, err := json.Marshal(session.GrantServerNotify{
				GrantServer: &session.ChannelInitGrant{ChannelID: id, ArtifactJSON: pair.Second.ArtifactJSON(), ArtifactExpiresAtUnixS: expiry.Unix()},
				SessionMeta: &session.Meta{
					ChannelID: id, EndpointID: cfg.EnvironmentID, UserPublicID: member, NamespacePublicID: cfg.CloudAssociation.NamespacePublicID,
					FloeApp: FloeAppRedevenAgent, CodeSpaceID: "env-ui", SessionKind: kind, AppOrigin: controllerOrigin,
					CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true, CreatedAtUnixMs: time.Now().UnixMilli(),
				}})
			must(err)
			c.artifacts[kind] = string(pair.First.ArtifactJSON())
			c.notifications = append(c.notifications, notice)
		}
		clients = append(clients, c)
	}
	// Publish the lookup table only after every entry is immutable.
	go func() { _ = relay.Serve(listener) }()
	prefix := "/" + rand.Text()
	var mu sync.Mutex
	issued := 0
	fixture := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		a.mu.Lock()
		active := len(a.sessions)
		a.mu.Unlock()
		switch r.URL.Path {
		case prefix + "/detached":
			fmt.Fprint(w, active == 0)
		case prefix + "/revoke":
			if active != 0 {
				http.Error(w, "expected no data sessions", 409)
				return
			}
			authority.deny.Store(true)
		case prefix + "/connect":
			authority.deny.Store(false)
			if active != 0 || issued >= len(clients) {
				http.Error(w, "previous session not retired", 409)
				return
			}
			for _, notice := range clients[issued].notifications {
				a.handleGrantNotify(ctx, notice)
			}
			_ = json.NewEncoder(w).Encode(clients[issued].artifacts)
			issued++
		default:
			http.NotFound(w, r)
		}
	}))
	defer fixture.Close()
	t.Logf("fixture listeners: region=%s relay=%s issuer=%s", controllerOrigin, listener.Addr(), fixture.URL)
	script, err := filepath.Abs("../envapp/ui_src/scripts/checkCloudTerminalExit.mjs")
	must(err)
	cmd := exec.CommandContext(ctx, "node", script, fixture.URL+prefix)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	must(cmd.Run())
	mu.Lock()
	defer mu.Unlock()
	if issued != len(clients) {
		t.Fatalf("expected %d Cloud connections, got %d", len(clients), issued)
	}
}
