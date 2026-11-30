package redevpluginintegration

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionhop"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/pluginpkg"
	"github.com/floegence/redevplugin/v3/pkg/sessionctx"
)

func TestOrdinaryPluginSettingsPersistThroughProductRestart(t *testing.T) {
	const channel = "settings_product_channel"
	const origin = "https://env.example.test"
	stateDir := t.TempDir()
	meta := &session.Meta{ChannelID: channel, LocalAppSession: true, LocalHostAccess: "verified", EndpointID: session.LocalEnvironmentEndpoint, NamespacePublicID: session.LocalEnvironmentNamespace, UserPublicID: "settings_user",
		CodeSpaceID: "env-ui", FloeApp: "com.floegence.redeven.agent", CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true}
	options := ownerScopeTestOptions(t, stateDir)
	options.PermissionPolicy = testPermissionPolicy(t, "execute_read_write")
	options.ResolveSessionMeta = func(id string) (*session.Meta, bool) { return meta, id == channel }
	integration, err := New(context.Background(), options)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if integration != nil {
			_ = integration.Close()
		}
	})
	perform := func(caller, method, path string, body any) *httptest.ResponseRecorder {
		t.Helper()
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, "/_redevplugin/api/plugins"+path, bytes.NewReader(raw))
		req.Host = "env.example.test"
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", origin)
		req.Header.Set(csrfHeader, csrfProof)
		req.Header.Set(sessionhop.HeaderChannelID, caller)
		req = WithRouteRole(req, RouteRoleEnvTrusted)
		req, err = WithTrustedOrigin(req, origin)
		if err != nil {
			t.Fatal(err)
		}
		response := httptest.NewRecorder()
		integration.Handler().ServeHTTP(response, req)
		return response
	}
	requestAs := func(caller, method, path string, body any) map[string]any {
		t.Helper()
		response := perform(caller, method, path, body)
		if response.Code != http.StatusOK {
			t.Fatalf("%s %s: %d %s", method, path, response.Code, response.Body.String())
		}
		var envelope struct {
			OK   bool           `json:"ok"`
			Data map[string]any `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
			t.Fatal(err)
		}
		if !envelope.OK {
			t.Fatalf("request failed: %s", response.Body.String())
		}
		return envelope.Data
	}
	request := func(method, path string, body any) map[string]any {
		t.Helper()
		return requestAs(channel, method, path, body)
	}
	request(http.MethodPost, "/catalog/query", map[string]any{})
	resolved, err := canonicalPluginSessionContextFromMeta(channel, meta)
	if err != nil {
		t.Fatal(err)
	}
	permissionCap := options.PermissionPolicy.ResolveCap(meta.UserPublicID, meta.FloeApp)
	resolved.CanRead = meta.CanRead && permissionCap.Read
	resolved.CanWrite = meta.CanWrite && permissionCap.Write
	ctx := sessionctx.WithContext(context.Background(), resolved)
	ctx = context.WithValue(ctx, trustedOriginContextKey{}, origin)
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "ui"), 0700); err != nil {
		t.Fatal(err)
	}
	manifest := []byte(`{
  "schema_version":"redevplugin.manifest.v9",
  "publisher":{"publisher_id":"dev.redeven.acceptance","display_name":"Redeven Acceptance"},
  "plugin":{"plugin_id":"dev.redeven.acceptance.settings","display_name":"Settings acceptance","version":"1.0.0"},
  "api":{"major":1,"required_features":[],"optional_features":[]},
  "permissions":[],"presentation":{"locales":{"default":"en-US"}},
  "surfaces":[{"surface_id":"settings.view","kind":"view","label":"Settings acceptance","entry":"ui/index.html","web":{"root":"ui","spa":false}}],
  "workers":[],"methods":[],"storage":{"stores":[]},
  "settings":{"schema_version":1,"fields":[{"key":"show_stopped","type":"boolean","scope":"user","label":"Show stopped","default":true}]}
 }`)
	if err := os.WriteFile(filepath.Join(dir, "manifest.json"), manifest, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "ui", "index.html"), []byte("<!doctype html><html><body>Settings acceptance</body></html>"), 0600); err != nil {
		t.Fatal(err)
	}
	var archive bytes.Buffer
	if _, err := pluginpkg.BuildFromDir(ctx, dir, &archive, pluginpkg.DefaultReadLimits()); err != nil {
		t.Fatal(err)
	}
	inspected, err := integration.host.InspectUploadedExternalPackage(ctx, host.InspectUploadedExternalPackageRequest{
		Intent: host.ExternalPackageIntent{Action: "install"}, Package: bytes.NewReader(archive.Bytes()), DeclaredSize: int64(archive.Len()),
	})
	if err != nil {
		t.Fatal(err)
	}
	installed := installInspectedTestPackage(t, ctx, integration.host, inspected.InspectionID, inspected.InspectedHashes.PackageSHA256)
	path := "/" + installed.PluginInstanceID + "/settings"
	before := request(http.MethodPost, path+"/query", map[string]any{"scope": "user"})
	assertValue := func(snapshot map[string]any, value bool) {
		t.Helper()
		values, ok := snapshot["values"].(map[string]any)
		secrets, array := snapshot["secret_metadata"].([]any)
		if !ok || values["show_stopped"] != value || !array || len(secrets) != 0 {
			t.Fatalf("settings snapshot = %#v", snapshot)
		}
	}
	assertValue(before, true)
	after := request(http.MethodPatch, path, map[string]any{"scope": "user", "expected_values_revision": before["values_revision"], "set": map[string]any{"show_stopped": false}})
	assertValue(after, false)
	if after["values_revision"].(float64) <= before["values_revision"].(float64) {
		t.Fatal("settings revision did not advance")
	}
	if err := integration.Close(); err != nil {
		t.Fatal(err)
	}
	integration = nil
	association := cloudfixture.Association("runtime-a", "cloud-a")
	cfg := &config.Config{LocalEnvironmentPublicID: "runtime-a", CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: "cloud-a", BindingGeneration: 1}
	if err := cfg.SetPluginAudience(association.Binding.PublicID, association.Binding.Generation); err != nil {
		t.Fatal(err)
	}
	cloud := *meta
	cloud.LocalAppSession, cloud.ChannelID, cloud.EndpointID, cloud.NamespacePublicID = false, "cloud", cfg.EnvironmentID, association.NamespacePublicID
	cloud.LocalHostAccess = ""
	cloud.CloudBinding = association.Binding.BindingFence
	cloud.CloudSession = &session.CloudSessionLease{Lifetime: t.Context(), Issuer: cfg.CloudOrigin}
	gateway := *meta
	gateway.ChannelID = "gateway"
	gateway.LocalHostAccess, gateway.LocalLoginID = "", "gateway-login"
	sessions := map[string]*session.Meta{channel: meta, cloud.ChannelID: &cloud, gateway.ChannelID: &gateway}
	options.ResolveSessionMeta = func(id string) (*session.Meta, bool) {
		caller, ok := sessions[id]
		return caller, ok
	}
	cfg.PermissionPolicy = options.PermissionPolicy
	configPath := filepath.Join(stateDir, "config.json")
	if err := config.Save(configPath, cfg); err != nil {
		t.Fatal(err)
	}
	integration, err = OpenRuntime(context.Background(), options, configPath)
	if err != nil {
		t.Fatal(err)
	}
	request(http.MethodPost, "/catalog/query", map[string]any{})
	reopened := request(http.MethodPost, path+"/query", map[string]any{"scope": "user"})
	assertValue(reopened, false)
	if reopened["values_revision"] != after["values_revision"] {
		t.Fatal("restart changed persisted settings revision")
	}
	for _, caller := range []string{channel, gateway.ChannelID, cloud.ChannelID} {
		catalog := requestAs(caller, http.MethodPost, "/catalog/query", map[string]any{})
		plugins, ok := catalog["plugins"].([]any)
		if !ok || len(plugins) != 1 {
			t.Fatalf("%s installation count: %#v", caller, plugins)
		}
		record, ok := plugins[0].(map[string]any)
		if !ok || record["plugin_instance_id"] != installed.PluginInstanceID || record["version"] != "1.0.0" || record["active_fingerprint"] != installed.ActiveFingerprint {
			t.Fatalf("%s catalog does not match the original installation: %#v", caller, record)
		}
	}
	assertValue(requestAs(cloud.ChannelID, http.MethodPost, path+"/query", map[string]any{"scope": "user"}), true)
	assertValue(requestAs(gateway.ChannelID, http.MethodPost, path+"/query", map[string]any{"scope": "user"}), true)
	management := func(revision any) map[string]any {
		return map[string]any{"plugin_instance_id": installed.PluginInstanceID, "expected_management_revision": revision}
	}
	reader := cloud
	reader.ChannelID = "cloud-reader"
	reader.CanAdmin, reader.CanWrite, reader.CanExecute = false, false, false
	sessions[reader.ChannelID] = &reader
	catalog := requestAs(reader.ChannelID, http.MethodPost, "/catalog/query", map[string]any{})
	revision := catalog["plugins"].([]any)[0].(map[string]any)["management_revision"]
	if response := perform(reader.ChannelID, http.MethodPost, "/disable", management(revision)); response.Code != http.StatusForbidden {
		t.Fatalf("read-only member received HTTP %d for disable", response.Code)
	}
	disabled := requestAs(cloud.ChannelID, http.MethodPost, "/disable", management(revision))
	if disabled["enable_state"] != "disabled_by_user" {
		t.Fatalf("Cloud disable returned %#v", disabled)
	}
	enabled := requestAs(gateway.ChannelID, http.MethodPost, "/enable", management(disabled["management_revision"]))
	if enabled["enable_state"] != "enabled" {
		t.Fatalf("Gateway enable returned %#v", enabled)
	}
	cfg.ClearPluginAudience()
	if err := config.Save(configPath, cfg); err != nil {
		t.Fatal(err)
	}
	denied := perform(cloud.ChannelID, http.MethodPost, "/catalog/query", map[string]any{})
	if denied.Code != http.StatusForbidden && denied.Code != http.StatusUnauthorized {
		t.Fatalf("revoked Cloud catalog returned %d", denied.Code)
	}
	for _, caller := range []string{channel, gateway.ChannelID} {
		catalog := requestAs(caller, http.MethodPost, "/catalog/query", map[string]any{})
		if len(catalog["plugins"].([]any)) != 1 {
			t.Fatalf("%s lost its installation after Cloud revocation", caller)
		}
	}
	uninstall := management(enabled["management_revision"])
	uninstall["delete_data"] = false
	request(http.MethodPost, "/uninstall", uninstall)
	remaining := requestAs(gateway.ChannelID, http.MethodPost, "/catalog/query", map[string]any{})
	if len(remaining["plugins"].([]any)) != 0 {
		t.Fatal("Gateway still lists the uninstalled instance")
	}
}
