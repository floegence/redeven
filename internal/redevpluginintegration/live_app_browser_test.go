//go:build live_release_e2e

package redevpluginintegration

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/pluginorigin"
	"github.com/floegence/redeven/internal/sessionhop"
	"github.com/floegence/redevplugin/v3/pkg/host"
)

func qualifyLiveAppBrowser(t *testing.T, integration *Integration, channel string, record liveAppRecord, inspection host.ExternalPackageInspection, reports string) {
	t.Helper()
	dist := t.TempDir()
	if err := os.MkdirAll(reports, 0o700); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()
	build := exec.CommandContext(ctx, "node", "scripts/check_app_author_browser.mjs", "--build", dist)
	build.Dir = "../.."
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build product surface: %v\n%s", err, out)
	}
	var surfaceID string
	for _, surface := range inspection.SecuritySummary.Surfaces {
		if surface.Kind == "view" {
			surfaceID = surface.SurfaceID
			break
		}
	}
	if surfaceID == "" {
		t.Fatal("official App does not publish a view")
	}
	credential := rand.Text()
	assets := http.FileServer(http.Dir(dist))
	var parent string
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := "http://" + r.Host
		bound, err := WithTrustedOrigin(r, origin)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if pluginorigin.IsChild(parent, origin) {
			integration.WebSurfaceHandler().ServeHTTP(w, bound)
			return
		}
		cookie, err := r.Cookie("live-app-qualification")
		if origin != parent || err != nil || cookie.Value != credential {
			http.NotFound(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/_redevplugin/") {
			bound.Header.Set(sessionhop.HeaderChannelID, channel)
			integration.Handler().ServeHTTP(w, WithRouteRole(bound, RouteRoleEnvTrusted))
			return
		}
		if r.URL.Path == "/qualification.json" {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"formal": true, "target": map[string]any{
				"appID": record.AppID, "appInstanceID": record.Instance, "surfaceID": surfaceID, "displayName": record.AppID, "expectedManagementRevision": record.ManagementRevision,
			}})
			return
		}
		assets.ServeHTTP(w, r)
	}))
	parent = "http://" + server.Listener.Addr().String()
	server.Start()
	defer server.Close()
	run := exec.CommandContext(ctx, "node", "scripts/check_live_official_app_browser.mjs", parent, record.AppID, filepath.Join(reports, record.AppID+"-"+record.Version))
	run.Dir = "../.."
	run.Env = append(os.Environ(), "REDEVEN_LIVE_APP_BROWSER_SESSION="+credential)
	if out, err := run.CombinedOutput(); err != nil {
		t.Fatalf("open official App in product surface: %v\n%s", err, out)
	}
}
