package appserver

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	nativeapps "github.com/floegence/floe-native-apps"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/hostapps"
	"github.com/floegence/redeven/internal/session"
)

func TestHostApplicationViewerPreparationFailureIsRetryable(t *testing.T) {
	w := httptest.NewRecorder()
	writeHostAppError(w, fmt.Errorf("%w: invalid current viewer", hostapps.ErrViewerPreparation))
	if w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), `"error_code":"HOST_APP_VIEWER_PREPARATION_FAILED"`) {
		t.Fatalf("viewer preparation error lost its recovery boundary: %d %s", w.Code, w.Body.String())
	}
}

func TestHostApplicationLaunchFailurePreservesRecoveryAndSafeDiagnostic(t *testing.T) {
	for code, want := range map[string]string{"PACKAGE_RUNTIME_UNAVAILABLE": "PACKAGE_UNAVAILABLE", "HOST_SERVICE_UNAVAILABLE": "HOST_SERVICE_UNAVAILABLE", "APPLICATION_PLAN_STALE": "PLAN_STALE", "GRAPHICAL_BACKEND_UNAVAILABLE": "GRAPHICS_UNAVAILABLE", "PACKAGE_METADATA_REQUIRED": "PACKAGE_UNSUPPORTED", "FUTURE_ERROR": "LAUNCH_FAILED"} {
		w := httptest.NewRecorder()
		writeHostAppError(w, fmt.Errorf("plan: %w", &nativeapps.LaunchUnavailable{Code: code, Stage: "planning"}))
		var response struct {
			ErrorCode  string                    `json:"error_code"`
			Diagnostic hostapps.LaunchDiagnostic `json:"launch_diagnostic"`
		}
		if json.Unmarshal(w.Body.Bytes(), &response) != nil || w.Code != http.StatusServiceUnavailable || response.ErrorCode != "HOST_APP_"+want || response.Diagnostic.Code != code || response.Diagnostic.Stage != "planning" {
			t.Fatal("launch error lost its recovery contract", w.Code, w.Body.String())
		}
	}
}

type hostAppsStub struct {
	assets      *nativeapps.ClientAssets
	owner       string
	calls       int
	state       string
	setupDigest string
	launch      hostapps.LaunchRequest
	grace       time.Duration
}

func (s *hostAppsStub) Catalog(context.Context, string, string) (hostapps.Catalog, error) {
	s.calls++
	return hostapps.Catalog{}, nil
}

func (s *hostAppsStub) PrepareBrowser(context.Context, string, string, string) (hostapps.Application, error) {
	s.calls++
	return hostapps.Application{}, nil
}
func (s *hostAppsStub) Sessions(string) []hostapps.Session { s.calls++; return nil }
func (s *hostAppsStub) SessionsForClient(owner, clientID string) []hostapps.Session {
	s.calls++
	s.owner = owner
	return []hostapps.Session{{ID: clientID, Application: hostapps.Application{ID: "editor.desktop"}, State: "running"}}
}
func (s *hostAppsStub) CatalogForClient(_ context.Context, owner, _ string, clientID string) (hostapps.Catalog, error) {
	s.calls++
	s.owner = owner
	return hostapps.Catalog{Sessions: []hostapps.Session{{ID: clientID, Application: hostapps.Application{ID: "editor.desktop"}, State: "running"}}}, nil
}
func (s *hostAppsStub) Launch(_ context.Context, owner string, req hostapps.LaunchRequest) (hostapps.Session, error) {
	s.calls++
	s.owner = owner
	s.launch = req
	return hostapps.Session{}, nil
}

func TestHostApplicationProjectsPublishedThemeFeatures(t *testing.T) {
	for _, mode := range []string{"light", "dark"} {
		name := "hc-" + mode
		response := httptest.NewRecorder()
		new(Server).serveHostApplicationBoot(response, httptest.NewRequest(http.MethodGet, "/", nil), hostapps.Session{
			Backend: "macos", Presentation: hostapps.Presentation{ShellTheme: name},
		}, "")
		if !strings.Contains(response.Body.String(), `class="`+mode+`" data-floe-shell-theme="`+name+`" data-floe-theme-features="high-contrast"`) {
			t.Errorf("missing high contrast on first paint for %q", name)
		}
	}
}

func TestHostApplicationLaunchAcceptsEveryPublishedPresentationField(t *testing.T) {
	// The generated catalog uses the same key mapping as the real Env App launch.
	// Handwritten request fixtures missed new fields rejected by the strict decoder.
	_, encoded, ok := strings.Cut(hostApplicationCatalogJS, "const hostApplicationCatalog = ")
	if !ok {
		t.Fatal("missing generated presentation catalog")
	}
	var catalog struct {
		Locales map[string]map[string]string `json:"locales"`
	}
	if err := json.Unmarshal([]byte(strings.TrimSuffix(strings.TrimSpace(encoded), ";")), &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog.Locales) == 0 {
		t.Fatal("empty presentation catalog")
	}
	for locale, copy := range catalog.Locales {
		t.Run(locale, func(t *testing.T) {
			// These standalone viewer variants replace existing launch fields on Linux.
			for alias, field := range map[string]string{"sessionQuit": "quit", "sessionQuitTitle": "quitTitle", "sessionWaitingHint": "waitingHint", "sessionQuitDescription": "quitDescription", "sessionPictureHint": "pictureHint"} {
				copy[field] = copy[alias]
				delete(copy, alias)
			}
			copy["locale"] = locale
			copy["shellTheme"] = "porcelain-light"
			body, err := json.Marshal(map[string]any{"application_id": "editor.desktop", "locale": locale, "mode": "stream", "presentation": copy})
			if err != nil {
				t.Fatal(err)
			}
			backend := &hostAppsStub{}
			server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true})}
			r := httptest.NewRequest(http.MethodPost, hostApplicationsAPI+"/sessions", strings.NewReader(string(body)))
			r.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
			w := httptest.NewRecorder()
			server.handleHostApplicationsAPI(w, r)
			if w.Code != http.StatusAccepted || backend.calls != 1 {
				t.Fatalf("real presentation rejected: %d %s", w.Code, w.Body.String())
			}
			preserved, err := json.Marshal(backend.launch.Presentation)
			if err != nil {
				t.Fatal(err)
			}
			var actual map[string]string
			if err := json.Unmarshal(preserved, &actual); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(actual, copy) {
				t.Fatal("launch did not preserve the complete viewer presentation")
			}
		})
	}
}

func TestHostApplicationClientQueriesStayScoped(t *testing.T) {
	backend := &hostAppsStub{}
	server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true})}
	for _, path := range []string{hostApplicationsAPI + "/sessions?client_id=browser-a", hostApplicationsAPI + "?locale=en-US&client_id=browser-a"} {
		r := httptest.NewRequest(http.MethodGet, path, nil)
		r.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
		w := httptest.NewRecorder()
		server.handleHostApplicationsAPI(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("client query failed: %d %s", w.Code, w.Body.String())
		}
		var response struct {
			Data json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		var sessions []hostapps.Session
		if strings.HasSuffix(path, "/sessions?client_id=browser-a") {
			if err := json.Unmarshal(response.Data, &sessions); err != nil {
				t.Fatal(err)
			}
		} else {
			var catalog hostapps.Catalog
			if err := json.Unmarshal(response.Data, &catalog); err != nil {
				t.Fatal(err)
			}
			sessions = catalog.Sessions
		}
		if len(sessions) != 1 || sessions[0].ID != "browser-a" {
			t.Fatalf("client session leaked or was omitted: %s", w.Body.String())
		}
	}
	if backend.calls != 3 || backend.owner != "alice" {
		t.Fatalf("client scope did not reach the authorized backend: calls=%d owner=%q", backend.calls, backend.owner)
	}
}
func (s *hostAppsStub) Running(_ context.Context, owner string) ([]hostapps.RunningApplication, error) {
	s.calls++
	s.owner = owner
	return []hostapps.RunningApplication{}, nil
}
func (s *hostAppsStub) Quit(_ context.Context, owner string, _ hostapps.QuitRequest) error {
	s.calls++
	s.owner = owner
	return nil
}
func (s *hostAppsStub) Terminate(ctx context.Context, owner string, req hostapps.QuitRequest) error {
	return s.Quit(ctx, owner, req)
}
func (s *hostAppsStub) Detach(_ context.Context, owner, _ string) error {
	s.calls++
	s.owner = owner
	return nil
}
func (s *hostAppsStub) DetachWithGrace(_ context.Context, owner, _ string, grace time.Duration) error {
	s.calls++
	s.owner = owner
	s.grace = grace
	return nil
}

func TestHostApplicationDetachGraceIsBoundedAndForwarded(t *testing.T) {
	backend := &hostAppsStub{}
	server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true})}
	for _, test := range []struct {
		path  string
		code  int
		grace time.Duration
	}{{hostApplicationsAPI + "/sessions/one/detach?grace_ms=30000", http.StatusOK, 30 * time.Second}, {hostApplicationsAPI + "/sessions/one/detach?grace_ms=60001", http.StatusBadRequest, 0}} {
		r := httptest.NewRequest(http.MethodPost, test.path, nil)
		r.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
		w := httptest.NewRecorder()
		server.handleHostApplicationsAPI(w, r)
		if w.Code != test.code || (test.grace != 0 && backend.grace != test.grace) {
			t.Fatalf("detach grace contract: status=%d body=%s calls=%d grace=%s", w.Code, w.Body.String(), backend.calls, backend.grace)
		}
	}
}

func TestHostApplicationQuitRequestsRemainAcceptedUntilLifecycleReconciliation(t *testing.T) {
	for _, path := range []string{hostApplicationsAPI + "/quit", hostApplicationsAPI + "/terminate"} {
		backend := &hostAppsStub{}
		server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true})}
		r := httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{"application_id":"editor.desktop","instances":["exact-instance"]}`))
		r.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
		w := httptest.NewRecorder()
		server.handleHostApplicationsAPI(w, r)
		if w.Code != http.StatusAccepted || backend.calls != 1 || backend.owner != "alice" {
			t.Fatalf("%s did not preserve accepted asynchronous semantics: %d %s calls=%d owner=%q", path, w.Code, w.Body.String(), backend.calls, backend.owner)
		}
	}
}

func (s *hostAppsStub) Add(context.Context, hostapps.AddRequest) error { s.calls++; return nil }
func (s *hostAppsStub) ForTarget(target string) (hostapps.Session, string, bool) {
	return hostapps.Session{ID: "one", Backend: "linux", State: "running"}, "alice", target == "http://127.0.0.1:40000"
}
func (s *hostAppsStub) ForForward(id string) (hostapps.Session, string, bool) {
	owner := s.owner
	if owner == "" {
		owner = "alice"
	}
	return hostapps.Session{ID: "one", Backend: "linux", State: s.state, EndReason: "application_exited", ErrorCode: "window_unavailable"}, owner, id == "owned"
}

func TestHostApplicationStatusSurvivesReleasedForward(t *testing.T) {
	for _, state := range []string{"failed", "ended"} {
		for _, owner := range []string{"alice", "bob"} {
			for _, full := range []bool{false, true} {
				server := &Server{configPath: writeTestConfig(t), pf: &stubPortForwardBackend{}, hostApps: &hostAppsStub{state: state}, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: owner, CanRead: true, CanWrite: full, CanExecute: full})}
				for _, path := range []string{"", "state", "stream"} {
					r := httptest.NewRequest(http.MethodGet, "http://localhost/_redeven_host_app/"+path, nil)
					r.Header.Set("Origin", strings.Replace(envOriginWithChannel("ch_hostapps"), "env-123.", "pf-owned.", 1))
					w := httptest.NewRecorder()
					server.handlePortForwardProxy(w, r)
					if owner != "alice" || !full {
						if w.Code != http.StatusForbidden || strings.Contains(w.Body.String(), "window_unavailable") {
							t.Fatalf("terminal session leaked: %d %s", w.Code, w.Body.String())
						}
					} else if path == "stream" {
						if w.Code != http.StatusGone {
							t.Fatalf("terminal stream: %d", w.Code)
						}
					} else {
						if w.Code != http.StatusOK {
							t.Fatalf("retained session %s: %d %s", path, w.Code, w.Body.String())
						}
						if path == "state" {
							var result map[string]string
							if json.Unmarshal(w.Body.Bytes(), &result) != nil || result["state"] != state || result["end_reason"] != "application_exited" || result["password"] != "" || result["error_code"] != "window_unavailable" {
								t.Fatalf("incorrect authoritative status: %s", w.Body.String())
							}
						}
					}
				}
			}
		}
	}
}

func TestHostApplicationTerminalLocalRouteRetainsItsPrefix(t *testing.T) {
	server := &Server{configPath: writeTestConfig(t), localPermissionCap: &config.PermissionSet{Read: true, Write: true, Execute: true}, pf: &stubPortForwardBackend{}, hostApps: &hostAppsStub{state: "failed", owner: localUserPublicID}}
	r := WithLocalUIPortForwardRoute(httptest.NewRequest(http.MethodGet, "http://localhost/pf/owned/_redeven_host_app/", nil), "owned")
	w := httptest.NewRecorder()
	server.handlePortForwardProxy(w, r)
	if !strings.Contains(w.Body.String(), `"initial":{"end_reason":"application_exited","error_code":"window_unavailable","state":"failed"}`) || !strings.Contains(w.Body.String(), `/detach?grace_ms=30000`) {
		t.Fatal("terminal document omitted the authoritative snapshot")
	}
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"base":"/pf/owned"`) {
		t.Fatalf("local terminal route: %d %s", w.Code, w.Body.String())
	}
}

func (s *hostAppsStub) Permissions(context.Context, string) error { s.calls++; return nil }
func (s *hostAppsStub) Password(string) string                    { return "private-password" }

func TestHostApplicationPermissionsAndAuthoritativeOwner(t *testing.T) {
	for _, full := range []bool{false, true} {
		backend := &hostAppsStub{}
		server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: full, CanExecute: full})}
		if _, err := config.Update(server.configPath, func(cfg *config.Config) error {
			cfg.HostAccess = &config.HostAccessConfig{Applications: "enabled", Desktop: "unconfigured"}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		for _, path := range []string{hostApplicationsAPI, hostApplicationsAPI + "/sessions", hostApplicationsAPI + "/running"} {
			r := httptest.NewRequest(http.MethodGet, path, nil)
			r.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
			w := httptest.NewRecorder()
			server.handleHostApplicationsAPI(w, r)
			if w.Code != 200 {
				t.Fatalf("read catalog: %d", w.Code)
			}
		}
		backend.calls = 0
		for _, test := range []struct{ method, path string }{{"POST", hostApplicationsAPI}, {"POST", hostApplicationsAPI + "/sessions"}, {"POST", hostApplicationsAPI + "/permissions"}, {"POST", hostApplicationsAPI + "/quit"}, {"POST", hostApplicationsAPI + "/terminate"}, {"POST", hostApplicationsAPI + "/sessions/one/detach"}} {
			r := httptest.NewRequest(test.method, test.path, strings.NewReader(`{}`))
			r.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
			w := httptest.NewRecorder()
			server.handleHostApplicationsAPI(w, r)
			if !full && w.Code != http.StatusForbidden {
				t.Fatalf("read-only mutation allowed: %s %d", test.method, w.Code)
			}
			if full && w.Code >= 300 {
				t.Fatalf("authorized mutation: %s %d %s", test.method, w.Code, w.Body.String())
			}
		}
		if !full && backend.calls != 0 {
			t.Fatal("unauthorized request reached backend")
		}
		if full && backend.owner != "alice" {
			t.Fatal("session owner did not come from authorized metadata")
		}
	}
}

func TestHostApplicationLegacyStopRouteIsRemoved(t *testing.T) {
	backend := &hostAppsStub{}
	server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true})}
	r := httptest.NewRequest(http.MethodDelete, hostApplicationsAPI+"/sessions/one", nil)
	r.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
	w := httptest.NewRecorder()
	server.handleHostApplicationsAPI(w, r)
	if w.Code != http.StatusNotFound || backend.calls != 0 {
		t.Fatalf("legacy stop route remained active: status=%d calls=%d body=%s", w.Code, backend.calls, w.Body.String())
	}
}

func TestHostApplicationForwardProtectsBootstrapAndWebSocket(t *testing.T) {
	for _, test := range []struct {
		owner   string
		full    bool
		allowed bool
	}{{"alice", true, true}, {"alice", false, false}, {"bob", true, false}} {
		server := &Server{configPath: writeTestConfig(t), hostApps: &hostAppsStub{}, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: test.owner, CanRead: true, CanWrite: test.full, CanExecute: test.full})}
		for _, path := range []string{"/_redeven_host_app/state", "/index.html", "/"} {
			r := httptest.NewRequest(http.MethodGet, path, nil)
			r.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
			r.Header.Set("Upgrade", "websocket")
			w := httptest.NewRecorder()
			handled := server.guardHostApplicationForward(w, r, "http://127.0.0.1:40000", "")
			if !test.allowed && (!handled || w.Code != http.StatusForbidden || strings.Contains(w.Body.String(), "private-password")) {
				t.Fatalf("forward permission bypass: %+v %s %d", test, path, w.Code)
			}
			if test.allowed && path == "/_redeven_host_app/state" && (!handled || !strings.Contains(w.Body.String(), "private-password") || w.Header().Get("Cache-Control") != "no-store") {
				t.Fatal("authorized bootstrap did not receive private credentials")
			}
		}
	}
}

func TestHostApplicationBootstrapEscapesUntrustedNamesAndCopy(t *testing.T) {
	server := &Server{}
	w := httptest.NewRecorder()
	payload := `</script><script>alert(1)</script>`
	server.serveHostApplicationBoot(w, httptest.NewRequest("GET", "/", nil), hostapps.Session{Backend: "linux", Application: hostapps.Application{Name: payload}, Presentation: hostapps.Presentation{Starting: payload, ShellTheme: payload}}, "/pf/example")
	if strings.Contains(w.Body.String(), payload) {
		t.Fatal("bootstrap allows script injection")
	}
	if !strings.Contains(w.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("bootstrap lacks security headers")
	}
	if !strings.Contains(w.Body.String(), `"base":"/pf/example"`) {
		t.Fatal("path-prefixed forward lost its base")
	}
}

func (s *hostAppsStub) SetupStatus(owner string) (hostapps.SetupStatus, error) {
	s.calls++
	s.owner = owner
	return hostapps.SetupStatus{}, nil
}
func (s *hostAppsStub) WatchSetup() (<-chan struct{}, func(), error) {
	ch := make(chan struct{}, 1)
	ch <- struct{}{}
	return ch, func() {}, nil
}
func (s *hostAppsStub) SetupPlan(_ context.Context, owner string) (hostapps.SetupTransferPlan, error) {
	s.calls++
	s.owner = owner
	return hostapps.SetupTransferPlan{}, nil
}
func (s *hostAppsStub) StartSetup(owner, request, source string, size int64, digest string) (hostapps.SetupStatus, error) {
	s.setupDigest = digest
	return s.SetupStatus(owner)
}
func (s *hostAppsStub) CancelSetup(owner, id string) (hostapps.SetupStatus, error) {
	return s.SetupStatus(owner)
}
func (s *hostAppsStub) WriteSetup(owner, id string, offset int64, data []byte) (hostapps.SetupStatus, error) {
	return s.SetupStatus(owner)
}
func (s *hostAppsStub) CompleteSetup(owner, id string) (hostapps.SetupStatus, error) {
	return s.SetupStatus(owner)
}

func TestHostApplicationSetupPermissionAndOwner(t *testing.T) {
	for _, full := range []bool{false, true} {
		backend := &hostAppsStub{}
		server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: full, CanExecute: full})}
		for _, test := range []struct{ method, path, body string }{{"GET", "/setup", ""}, {"GET", "/setup/plan", ""}, {"POST", "/setup", `{"request_id":"request","source":"download","owner":"bob"}`}, {"DELETE", "/setup/id", ""}, {"PUT", "/setup/id/content?offset=0", "data"}, {"POST", "/setup/id/complete", ""}} {
			backend.calls = 0
			backend.owner = ""
			request := httptest.NewRequest(test.method, hostApplicationsAPI+test.path, strings.NewReader(test.body))
			request.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
			response := httptest.NewRecorder()
			server.handleHostApplicationsAPI(response, request)
			if !full && test.method != "GET" {
				if response.Code != http.StatusForbidden || backend.calls != 0 {
					t.Fatalf("mutation bypassed permissions: %s %d", test.path, response.Code)
				}
				continue
			}
			// Unknown request fields are rejected before adapter admission.
			if test.method == "POST" && test.path == "/setup" && response.Code == http.StatusBadRequest {
				continue
			}
			if response.Code != 200 || backend.owner != "alice" {
				t.Fatalf("setup owner mapping: %s %d %q", test.path, response.Code, backend.owner)
			}
		}
	}
}

func TestHostApplicationSetupCarriesReceiverIdentity(t *testing.T) {
	backend := &hostAppsStub{}
	server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true})}
	digest := strings.Repeat("a", 64)
	request := httptest.NewRequest("POST", hostApplicationsAPI+"/setup", strings.NewReader(`{"request_id":"update","source":"cache","package_digest":"`+digest+`"}`))
	request.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
	response := httptest.NewRecorder()
	server.handleHostApplicationsAPI(response, request)
	if response.Code != 200 || backend.setupDigest != digest || backend.owner != "alice" {
		t.Fatalf("receiver identity lost: %d %#v", response.Code, backend)
	}
}

func TestHostApplicationSetupRejectsUnboundedTransferBeforeAdmission(t *testing.T) {
	backend := &hostAppsStub{}
	server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true})}
	for _, test := range []struct{ query, body string }{
		{"offset=-1", "x"}, {"offset=invalid", "x"}, {"offset=0", strings.Repeat("x", (256<<10)+1)},
	} {
		request := httptest.NewRequest(http.MethodPut, hostApplicationsAPI+"/setup/id/content?"+test.query, strings.NewReader(test.body))
		request.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
		response := httptest.NewRecorder()
		server.handleHostApplicationsAPI(response, request)
		if response.Code != http.StatusBadRequest || backend.calls != 0 {
			t.Fatalf("invalid transfer admitted: status=%d calls=%d", response.Code, backend.calls)
		}
	}
}

func (s *hostAppsStub) ClientAssets(owner, digest string) *nativeapps.ClientAssets {
	if owner == s.owner && s.assets != nil && s.assets.Digest() == digest {
		return s.assets
	}
	return nil
}

func TestDesktopAccessRecoveryRequiresFullSessionAuthority(t *testing.T) {
	for _, action := range []string{"reveal_application", "restart_application", "check_permissions"} {
		for _, full := range []bool{false, true} {
			backend := &hostAppsStub{}
			server := &Server{configPath: writeTestConfig(t), hostApps: backend, resolveSessionMeta: resolveMetaForTest("ch_hostapps", session.Meta{UserPublicID: "alice", CanRead: true, CanWrite: full, CanExecute: full})}
			request := httptest.NewRequest(http.MethodPost, hostApplicationsAPI+"/permissions", strings.NewReader(`{"permission":"`+action+`"}`))
			request.Header.Set("Origin", envOriginWithChannel("ch_hostapps"))
			response := httptest.NewRecorder()
			server.handleHostApplicationsAPI(response, request)
			if full && (response.Code != http.StatusOK || backend.calls != 1) {
				t.Fatalf("authorized %s: %d %d", action, response.Code, backend.calls)
			}
			if !full && (response.Code != http.StatusForbidden || backend.calls != 0) {
				t.Fatalf("unauthorized %s: %d %d", action, response.Code, backend.calls)
			}
		}
	}
}
