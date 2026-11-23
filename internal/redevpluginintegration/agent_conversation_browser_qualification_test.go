package redevpluginintegration

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/pluginorigin"
	"github.com/floegence/redeven/internal/sessionhop"
)

func buildPluginFlowerBrowser(t *testing.T, ctx context.Context, directory string) string {
	return buildFlowerConsumer(t, ctx, directory, "--build-plugin")
}

func buildFlowerConsumer(t *testing.T, ctx context.Context, directory, buildMode string) string {
	t.Helper()
	repo, err := filepath.Abs("../..")
	if err != nil {
		t.Fatal(err)
	}
	for _, task := range [][]string{
		{"scripts/check_plugin_flower_browser.mjs", buildMode, filepath.Join(directory, "plugin-ui")},
		{"scripts/check_plugin_author_browser.mjs", "--build", filepath.Join(directory, "host-ui")},
	} {
		command := exec.CommandContext(ctx, "node", task...)
		command.Dir = repo
		if out, err := command.CombinedOutput(); err != nil {
			t.Fatalf("build plugin browser: %v\n%s", err, out)
		}
	}
	return filepath.Join(directory, "plugin-ui")
}

// The loopback authenticated transport is a fixture; the actual installed Host,
// dedicated-origin sandbox, public SDK and official Flower view are unchanged.
func qualifyPluginFlowerBrowser(t *testing.T, ctx context.Context, f *installedConversationFixture, directory, report string) {
	runInstalledFlowerConsumer(t, ctx, f, directory, "--run", report)
}

func runInstalledFlowerConsumer(t *testing.T, ctx context.Context, f *installedConversationFixture, directory, mode, report string) {
	t.Helper()
	records, err := f.integration.host.ListPlugins(f.ctx)
	if err != nil {
		t.Fatal(err)
	}
	var target map[string]any
	for _, record := range records {
		if record.PluginInstanceID == f.installed {
			target = map[string]any{"pluginID": record.PluginID, "pluginInstanceID": record.PluginInstanceID, "surfaceID": "document.view", "displayName": record.Manifest.Plugin.DisplayName, "expectedManagementRevision": record.ManagementRevision}
		}
	}
	if target == nil {
		t.Fatal("installed browser target missing")
	}
	assets := http.FileServer(http.Dir(filepath.Join(directory, "host-ui")))
	var parent string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := "http://" + r.Host
		bound, err := WithTrustedOrigin(r, origin)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if origin != parent {
			if !pluginorigin.IsChild(parent, origin) {
				http.NotFound(w, r)
				return
			}
			f.integration.WebSurfaceHandler().ServeHTTP(w, bound)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/_redevplugin/") {
			cookie, err := r.Cookie("flower-qualification")
			if err != nil || cookie.Value != "authenticated" {
				http.Error(w, "session required", 401)
				return
			}
			bound.Header.Set(sessionhop.HeaderChannelID, f.meta.ChannelID)
			f.integration.Handler().ServeHTTP(w, WithRouteRole(bound, RouteRoleEnvTrusted))
			return
		}
		if r.URL.Path == "/_redeven_proxy/api/plugins/flower/approval" || r.URL.Path == "/_redeven_proxy/api/plugins/flower/selection" {
			cookie, cookieErr := r.Cookie("flower-qualification")
			if cookieErr != nil || cookie.Value != "authenticated" {
				http.Error(w, "session required", 401)
				return
			}
			var result any
			if r.URL.Path == "/_redeven_proxy/api/plugins/flower/selection" {
				switch r.Method {
				case http.MethodGet:
					q := r.URL.Query()
					result, err = f.service.PluginSelectionCandidates(r.Context(), f.meta, ai.PluginFlowerConfigurationScope{Installation: q.Get("installation"), BindingID: q.Get("binding_id")}, q.Get("query"), q.Get("cursor"))
				case http.MethodPut:
					var review ai.PluginSelectionReview
					if err = json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&review); err == nil {
						err = f.service.ReviewPluginSelection(r.Context(), f.meta, review, false)
					}
					result = map[string]bool{"reviewed": err == nil}
				default:
					http.Error(w, "method not allowed", 405)
					return
				}
			} else if r.Method == http.MethodPost {
				var input ai.PluginFlowerApprovalRequest
				err = json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&input)
				if err == nil {
					result, err = f.service.PreparePluginFlowerApproval(r.Context(), f.meta, input)
				}
			} else if r.Method == http.MethodPut {
				var input ai.PluginFlowerApprovalDecision
				err = json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&input)
				if err == nil {
					err = f.service.AuthorizePluginFlowerApproval(r.Context(), f.meta, input)
					result = map[string]bool{"reviewed": err == nil}
				}
			} else {
				http.Error(w, "method not allowed", 405)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			if err != nil {
				w.WriteHeader(400)
				_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": err.Error()})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "data": result})
			return
		}
		if r.URL.Path == "/_redeven_proxy/api/fs/directory_favorites" && r.Method == http.MethodGet {
			// The carrier's shared favorites observer has no fixture workspace.
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"paths": []string{}, "revision": 0}})
			return
		}
		if r.URL.Path == "/qualification.json" {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"formal": true, "target": target})
			return
		}
		if r.URL.Path == "/" {
			http.SetCookie(w, &http.Cookie{Name: "flower-qualification", Value: "authenticated", Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		}
		assets.ServeHTTP(w, r)
	}))
	defer server.Close()
	parent = server.URL
	repo, err := filepath.Abs("../..")
	if err != nil {
		t.Fatal(err)
	}
	command := exec.CommandContext(ctx, "node", "scripts/check_plugin_flower_browser.mjs", mode, parent, report)
	command.Dir = repo
	if out, err := command.CombinedOutput(); err != nil {
		t.Fatalf("installed Flower browser: %v\n%s", err, out)
	}
}
