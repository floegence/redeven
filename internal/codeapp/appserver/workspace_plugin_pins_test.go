package appserver

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/storagecontract"
)

func TestWorkspacePluginPinsAcrossEntrySessions(t *testing.T) {
	configPath, stateDir := writeTestConfig(t), t.TempDir()
	cfg, err := config.Load(configPath)
	if err != nil {
		t.Fatal(err)
	}
	root := storagecontract.LocationPath(stateDir, "personal-ui")
	legacy := func(user, pin string) {
		t.Helper()
		key, _ := json.Marshal([]string{session.LocalEnvironmentNamespace, session.LocalEnvironmentEndpoint, user})
		path := filepath.Join(root, fmt.Sprintf("%x.json", sha256.Sum256(key)))
		if err := savePersonalUI(root, path, []byte(`{"activity":{"revision":7,"value":{"pins":["instance:`+pin+`"],"hidden":["private-layout"],"order":[]}}}`)); err != nil {
			t.Fatal(err)
		}
	}
	legacy(localUserPublicID, "installed")
	cloud := session.Meta{ChannelID: "member", UserPublicID: "member", CanRead: true, CanWrite: true, EndpointID: cfg.EnvironmentID, NamespacePublicID: cfg.CloudAssociation.NamespacePublicID, CloudBinding: cfg.CloudAssociation.Binding.BindingFence, CloudSession: &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: cfg.CloudAssociation.PublicKeyB64u, Lifetime: t.Context()}}
	legacy(cloud.PersonalOwner().User, "private")
	perms := config.PermissionSet{Read: true, Write: true, Execute: true}
	open := func() *Server {
		return &Server{configPath: configPath, stateDir: stateDir, localPermissionCap: &perms, resolveSessionMeta: func(string) (*session.Meta, bool) { return &cloud, true }}
	}
	server := open()
	call := func(actor, method, body string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, personalUIPath, strings.NewReader(body))
		if actor == "cloud" {
			req.Header.Set("Origin", envOriginWithChannel(cloud.ChannelID))
		} else {
			req = WithLiveLocalUIEnvRoute(req, actor, func() bool { return true })
			if actor == "desktop" {
				req = WithVerifiedLocalHost(WithPrivateWindowTransport(req), "host")
			}
		}
		out := httptest.NewRecorder()
		server.handlePersonalUI(out, req)
		if out.Code != status {
			t.Fatalf("%s %s: %d want %d: %s", actor, method, out.Code, status, out.Body.String())
		}
		var result struct{ Data map[string]personalUIEntry }
		_ = json.Unmarshal(out.Body.Bytes(), &result)
		return string(result.Data["plugin_pins"].Value)
	}
	if got := call("cloud", "GET", "", 200); got != `{"activity":["instance:installed"],"workbench":[]}` {
		t.Fatalf("first Cloud visit did not inherit Desktop shortcuts: %s", got)
	}
	const update = `{"revision":0,"section":"plugin_pins","value":{"activity":[],"workbench":["instance:new"]}}`
	call("gateway", "PUT", update, 200)
	server = open()
	for _, actor := range []string{"desktop", "cloud", "gateway"} {
		if got := call(actor, "GET", "", 200); got != `{"activity":[],"workbench":["instance:new"]}` {
			t.Fatalf("%s pins after restart: %s", actor, got)
		}
	}
	call("cloud", "PUT", update, 409)
	cloud.CanWrite = false
	call("cloud", "PUT", update, 403)
	cloud.CloudBinding.Generation++
	if got := call("cloud", "GET", "", 200); got != "" {
		t.Fatalf("inactive binding read workspace pins: %s", got)
	}
}
