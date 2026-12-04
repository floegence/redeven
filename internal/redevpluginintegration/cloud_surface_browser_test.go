package redevpluginintegration

import (
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/sessionhop"
)

type surfaceBrowserCase struct {
	ID       string `json:"plugin_instance_id"`
	Revision uint64 `json:"expected_management_revision"`
	Name     string `json:"name"`
}

type surfaceBrowserFixture struct {
	parent      string
	dir         string
	roots       *x509.CertPool
	server      *httptest.Server
	certificate tls.Certificate
	token       string
}

func prepareSurfaceBrowser(t *testing.T) *surfaceBrowserFixture {
	t.Helper()
	server := httptest.NewUnstartedServer(nil)
	t.Cleanup(server.Close)
	const hostname = "env-fixture.dev.redeven-sandbox.test"
	_, port, err := net.SplitHostPort(server.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	parent := "https://" + net.JoinHostPort(hostname, port)
	state := t.TempDir()
	if err := os.Mkdir(filepath.Join(state, "local-environment"), 0700); err != nil {
		t.Fatal(err)
	}
	configuration, _ := json.Marshal(map[string]any{"cloud_association": map[string]any{"enabled": true, "region_origin": "https://dev.redeven.test:" + port, "binding": map[string]string{"state": "active", "env_public_id": "env_fixture"}}})
	writeSurfaceFile(t, filepath.Join(state, "local-environment", "config.json"), configuration)
	cmd := exec.CommandContext(t.Context(), "node", "../../scripts/dev_desktop_cloud_plugin_ingress.mjs", state)
	cmd.Stderr = os.Stderr
	output, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	issuer := exec.CommandContext(t.Context(), "mkcert", "-cert-file", filepath.Join(state, "parent.pem"), "-key-file", filepath.Join(state, "parent-key.pem"), hostname)
	if output, err := issuer.CombinedOutput(); err != nil {
		t.Fatalf("fixture certificate: %v: %s", err, output)
	}
	certificate, err := tls.LoadX509KeyPair(filepath.Join(state, "parent.pem"), filepath.Join(state, "parent-key.pem"))
	if err != nil {
		t.Fatal(err)
	}
	roots, err := x509.SystemCertPool()
	if err != nil {
		t.Fatal(err)
	}
	var token [32]byte
	if _, err := rand.Read(token[:]); err != nil {
		t.Fatal(err)
	}
	return &surfaceBrowserFixture{parent: parent, dir: string(output), roots: roots, server: server, certificate: certificate, token: hex.EncodeToString(token[:])}
}

func (fixture *surfaceBrowserFixture) verify(t *testing.T, integration *Integration, cases []surfaceBrowserCase) {
	t.Helper()
	parent, _ := url.Parse(fixture.parent)
	fixture.server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != parent.Host {
			http.NotFound(w, r)
			return
		}
		if r.Method == "GET" && r.URL.Path == "/" {
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte("<!doctype html><title>Cloud Env fixture</title><main></main>"))
			return
		}
		if r.Header.Get("X-Test-Session") != fixture.token || r.Header.Get("Origin") != fixture.parent || !strings.HasPrefix(r.URL.Path, "/_redevplugin/api/plugins/") {
			http.NotFound(w, r)
			return
		}
		next, err := WithTrustedOrigin(r, fixture.parent)
		if err != nil {
			http.Error(w, "Invalid origin", 403)
			return
		}
		next.Header.Set(sessionhop.HeaderChannelID, "cloud")
		integration.Handler().ServeHTTP(w, WithRouteRole(next, RouteRoleEnvTrusted))
	})
	fixture.server.TLS = &tls.Config{Certificates: []tls.Certificate{fixture.certificate}, MinVersion: tls.VersionTLS13}
	fixture.server.StartTLS()
	input, err := json.Marshal(map[string]any{"parent": fixture.parent, "session": fixture.token, "cases": cases})
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(t.Context(), "node", "../../scripts/check_cloud_plugin_browser.mjs")
	cmd.Stdin = strings.NewReader(string(input))
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
}
