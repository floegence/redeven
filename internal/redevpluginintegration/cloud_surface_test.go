package redevpluginintegration

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
	"github.com/floegence/redevplugin/v3/pkg/bridge"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/pluginpkg"
	"github.com/floegence/redevplugin/v3/pkg/sessionctx"
)

func writeSurfaceFile(t *testing.T, name string, data []byte) {
	t.Helper()
	if err := os.WriteFile(name, data, 0600); err != nil {
		t.Fatal(err)
	}
}

func cloudSurfaceTestDeployment(t *testing.T, parent, wildcard string) (string, *x509.CertPool) {
	t.Helper()
	directory := t.TempDir()
	privateKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	certificate := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: []string{wildcard}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, KeyUsage: x509.KeyUsageDigitalSignature}
	der, err := x509.CreateCertificate(rand.Reader, certificate, certificate, &privateKey.PublicKey, privateKey)
	if err != nil {
		t.Fatal(err)
	}
	key, err := x509.MarshalECPrivateKey(privateKey)
	if err != nil {
		t.Fatal(err)
	}
	cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	writeSurfaceFile(t, filepath.Join(directory, "identity.pem"), append(bytes.Clone(cert), pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: key})...))
	config, err := json.Marshal(cloudSurfaceDeployment{ParentOrigin: parent, Listen: "127.0.0.1:0"})
	if err != nil {
		t.Fatal(err)
	}
	writeSurfaceFile(t, filepath.Join(directory, "ingress.json"), config)
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM(cert)
	return directory, roots
}

func TestCloudSurfaceIngressRejectsSharedCertificate(t *testing.T) {
	directory, _ := cloudSurfaceTestDeployment(t, "https://env-fixture.region.example", "*.region.example")
	if ingress, err := openCloudSurfaceIngress(directory); err == nil {
		_ = ingress.close()
		t.Fatal("accepted a certificate for other Cloud launchers")
	}
}

func TestCloudSurfaceIngressInstalledApplication(t *testing.T) {
	parent := "https://env-fixture.region.example"
	directory, roots := cloudSurfaceTestDeployment(t, parent, "*.rdp-fixture.region.example")
	var browser *surfaceBrowserFixture
	var cases []surfaceBrowserCase
	if os.Getenv("REDEVEN_TEST_CLOUD_PLUGIN_BROWSER") == "1" {
		browser = prepareSurfaceBrowser(t)
		parent, directory, roots = browser.parent, browser.dir, browser.roots
	}
	t.Setenv("REDEVEN_CLOUD_PLUGIN_INGRESS_DIR", directory)
	state := t.TempDir()
	options := ownerScopeTestOptions(t, state)
	meta := &session.Meta{ChannelID: "cloud", EndpointID: "env_fixture", UserPublicID: "reader", FloeApp: "com.floegence.redeven.agent", CodeSpaceID: "env-ui", CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true}
	association := cloudfixture.Association("runtime-fixture", meta.EndpointID)
	meta.NamespacePublicID = association.NamespacePublicID
	meta.CloudBinding = association.Binding.BindingFence
	meta.CloudSession = &session.CloudSessionLease{Lifetime: t.Context(), Issuer: association.CloudOrigin, BindingPublicKey: association.PublicKeyB64u}
	options.PermissionPolicy = testPermissionPolicy(t, "execute_read_write")
	options.ResolveSessionMeta = func(channel string) (*session.Meta, bool) { return meta, channel == meta.ChannelID }
	configPath := filepath.Join(state, "config.json")
	if err := config.Save(configPath, &config.Config{LocalEnvironmentPublicID: "runtime-fixture", PermissionPolicy: options.PermissionPolicy, CloudAssociation: association, EnvironmentID: meta.EndpointID, CloudOrigin: association.CloudOrigin, CloudID: association.CloudID, AccessPointOrigin: association.RegionOrigin, BindingGeneration: 1}); err != nil {
		t.Fatal(err)
	}
	integration, err := OpenRuntime(t.Context(), options, configPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := integration.Close(); err != nil {
			t.Error(err)
		}
	})
	ctx := context.WithValue(t.Context(), trustedOriginContextKey{}, parent)
	identity, err := integration.sessions.ResolveSession(ctx, meta.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	ctx = sessionctx.WithContext(ctx, identity)
	transport := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS13}, DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
		_, port, err := net.SplitHostPort(address)
		if err != nil {
			return nil, err
		}
		return (&net.Dialer{}).DialContext(ctx, network, net.JoinHostPort("127.0.0.1", port))
	}}
	t.Cleanup(transport.CloseIdleConnections)
	client := &http.Client{Transport: transport, Timeout: 5 * time.Second}
	var previousOrigin string
	for _, slug := range []string{"notes", "counter"} {
		source := t.TempDir()
		if err := os.Mkdir(filepath.Join(source, "ui"), 0700); err != nil {
			t.Fatal(err)
		}
		manifest := `{"schema_version":"redevplugin.manifest.v9","publisher":{"publisher_id":"dev.redeven.acceptance","display_name":"Acceptance"},"plugin":{"plugin_id":"dev.redeven.acceptance.` + slug + `","display_name":"` + slug + `","version":"1.0.0"},"api":{"major":1,"required_features":[],"optional_features":[]},"permissions":[],"presentation":{"locales":{"default":"en-US"}},"surfaces":[{"surface_id":"panel","kind":"view","label":"Panel","entry":"ui/index.html","web":{"root":"ui","spa":false}}],"workers":[],"methods":[]}`
		writeSurfaceFile(t, filepath.Join(source, "manifest.json"), []byte(manifest))
		page := "<!doctype html><button>" + slug + "</button><script src='/app.js'></script>"
		writeSurfaceFile(t, filepath.Join(source, "ui", "index.html"), []byte(page))
		writeSurfaceFile(t, filepath.Join(source, "ui", "app.js"), []byte("document.querySelector('button').onclick = event => event.target.textContent = 'clicked'"))
		var archive bytes.Buffer
		if _, err := pluginpkg.BuildFromDir(ctx, source, &archive, pluginpkg.DefaultReadLimits()); err != nil {
			t.Fatal(err)
		}
		inspection, err := integration.host.InspectUploadedExternalPackage(ctx, host.InspectUploadedExternalPackageRequest{Intent: host.ExternalPackageIntent{Action: "install"}, Package: bytes.NewReader(archive.Bytes()), DeclaredSize: int64(archive.Len())})
		if err != nil {
			t.Fatal(err)
		}
		installed := installInspectedTestPackage(t, ctx, integration.host, inspection.InspectionID, inspection.InspectedHashes.PackageSHA256)
		cases = append(cases, surfaceBrowserCase{ID: installed.PluginInstanceID, Revision: installed.ManagementRevision, Name: slug})
		opened, err := integration.host.OpenSurface(ctx, host.OpenSurfaceRequest{PluginInstanceID: installed.PluginInstanceID, SurfaceID: "panel", SurfaceInstanceID: slug, ExpectedManagementRevision: installed.ManagementRevision})
		if err != nil {
			t.Fatal(err)
		}
		prepared, err := integration.host.PrepareSurface(ctx, host.PrepareSurfaceRequest{SurfaceInstanceID: opened.SurfaceInstanceID, AssetTicket: opened.AssetTicket})
		if err != nil {
			t.Fatal(err)
		}
		entry, err := url.Parse(prepared.Document.BootstrapURL)
		if err != nil {
			t.Fatal(err)
		}
		origin := prepared.Document.Origin
		parentURL, _ := url.Parse(parent)
		if !strings.HasSuffix(entry.Hostname(), ".rdp-"+strings.TrimPrefix(parentURL.Hostname(), "env-")) || prepared.Document.ParentOrigin != parent || origin == previousOrigin {
			t.Fatal("wrong application origin")
		}
		previousOrigin = origin
		var cookie *http.Cookie
		fetch := func(method, path, body string, want int) (string, http.Header) {
			t.Helper()
			req, err := http.NewRequestWithContext(ctx, method, origin+path, strings.NewReader(body))
			if err != nil {
				t.Fatal(err)
			}
			req.Header.Set("Origin", origin)
			req.Header.Set("Content-Type", "application/json")
			if cookie != nil {
				req.AddCookie(cookie)
			}
			res, err := client.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			data, err := io.ReadAll(res.Body)
			if err != nil || res.StatusCode != want {
				t.Fatalf("%s status %d (want %d), err %v", path, res.StatusCode, want, err)
			}
			if cookies := res.Cookies(); len(cookies) > 0 {
				cookie = cookies[0]
				if !cookie.HttpOnly || !cookie.Secure || !cookie.Partitioned {
					t.Fatal("cookie lost isolation")
				}
			}
			return string(data), res.Header
		}
		fetch("GET", entry.Path, "", 200)
		fetch("GET", "/_redevplugin_web/document", "", 403)
		input, _ := json.Marshal(map[string]string{"token": entry.Fragment})
		fetch("POST", "/_redevplugin_web/enter", string(input), 200)
		fetch("POST", "/_redevplugin_web/enter", string(input), 403)
		fetch("GET", "/_redevplugin_web/document", "", 403)
		handshake := bridge.Handshake{PluginID: opened.PluginID, SurfaceID: opened.SurfaceID, SurfaceInstanceID: opened.SurfaceInstanceID, ActiveFingerprint: opened.ActiveFingerprint, BridgeNonce: opened.BridgeNonce, AssetSessionNonce: opened.AssetSessionNonce, ManagementRevision: opened.ManagementRevision, RevokeEpoch: opened.RevokeEpoch}
		channel := "bridge-" + slug
		if _, err := integration.host.MintBridgeToken(ctx, host.MintBridgeTokenRequest{Handshake: handshake, BridgeChannelID: channel, HandshakeTranscriptSHA256: bridge.HandshakeTranscriptSHA256(handshake, channel)}); err != nil {
			t.Fatal(err)
		}
		got, headers := fetch("GET", "/_redevplugin_web/document", "", 200)
		if got != page || headers.Get("Connection-Allowlist") != "(response-origin)" || !strings.Contains(headers.Get("Content-Security-Policy"), "frame-ancestors "+parent) {
			t.Fatal("application document or isolation headers missing")
		}
		fetch("GET", "/app.js", "", 200)
		fetch("GET", "/_redevplugin_web/resume", "", 200)
		fetch("GET", "/_redevplugin/api/plugins/catalog/query", "", 404)
		if err := integration.host.DisposeSurface(ctx, host.DisposeSurfaceRequest{SurfaceInstanceID: opened.SurfaceInstanceID, BridgeNonce: opened.BridgeNonce}); err != nil {
			t.Fatal(err)
		}
		fetch("GET", "/app.js", "", 410)
	}
	if browser != nil {
		browser.verify(t, integration, cases)
	}
}
