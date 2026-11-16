package appserver

import (
	"context"
	"encoding/json"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/session"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/tessiven"
)

func TestTessivenWorksWithoutAIAndEnforcesPermissions(t *testing.T) {
	svc, err := tessiven.Open(filepath.Join(t.TempDir(), "canvas.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	cap := config.PermissionSet{Read: true, Write: true, Execute: true}
	srv := &Server{tessiven: svc, localPermissionCap: &cap}
	payload, _ := json.Marshal(map[string]string{"request_id": "create-1", "title": "Test business"})
	created := performWorkbenchLayoutRequest(t, srv, http.MethodPost, tessivenAPIBase+"/canvases", string(payload))
	if created.Code != 200 {
		t.Fatalf("create: %s", created.Body.String())
	}
	value := decodeWorkbenchLayoutResponse[tessiven.SaveResult](t, created)
	retried := performWorkbenchLayoutRequest(t, srv, http.MethodPost, tessivenAPIBase+"/canvases", string(payload))
	retry := decodeWorkbenchLayoutResponse[tessiven.SaveResult](t, retried)
	if retry.Canvas.ID != value.Canvas.ID || retry.Version.Number != 1 {
		t.Fatal("creation retry must return the original empty canvas")
	}
	if len(value.Version.Document.Nodes) != 0 || value.Version.Source != "created" {
		t.Fatal("new canvas must start empty")
	}
	manual := performWorkbenchLayoutRequest(t, srv, http.MethodPost, tessivenAPIBase+"/canvases", `{"request_id":"manual","title":"Manual","document_yaml":"invalid"}`)
	if manual.Code != 400 {
		t.Fatalf("manual content rejected: %s", manual.Body.String())
	}
	for _, route := range []string{"versions", "rename", "duplicate", "restore"} {
		response := performWorkbenchLayoutRequest(t, srv, http.MethodPost, tessivenAPIBase+"/canvases/"+value.Canvas.ID+"/"+route, `{}`)
		if response.Code != 404 {
			t.Fatalf("manual %s must be unavailable: %d", route, response.Code)
		}
	}
	cap.Write = false
	denied := performWorkbenchLayoutRequest(t, srv, http.MethodPost, tessivenAPIBase+"/canvases", string(payload))
	if denied.Code != 403 {
		t.Fatalf("write permission: %d", denied.Code)
	}
	historical := performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/canvases/"+value.Canvas.ID+"/versions/1", "")
	if historical.Code != 200 || !strings.Contains(historical.Body.String(), "Test business") {
		t.Fatalf("historical read: %s", historical.Body.String())
	}
	contract := performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/presentation-contract", "")
	if contract.Code != 200 {
		t.Fatal(contract.Body.String())
	}
	presentationPath := tessivenAPIBase + "/canvases/" + value.Canvas.ID + "/versions/1/presentation?format=" + tessiven.PresentationFormat + "&capabilities=group_layouts"
	response := performWorkbenchLayoutRequest(t, srv, http.MethodGet, presentationPath, "")
	if response.Code != 200 {
		t.Fatal(response.Body.String())
	}
	presentation := decodeWorkbenchLayoutResponse[tessiven.PresentationSnapshot](t, response)
	if presentation.Canvas.ID != value.Canvas.ID || presentation.Version.Number != 1 || presentation.Version.View.Format != tessiven.PresentationFormat || presentation.Version.DocumentYAML != value.Version.DocumentYAML || presentation.Version.Digest != value.Version.Digest {
		t.Fatal("presentation/source identity drift")
	}
	for _, query := range []string{"format=future", "format=" + tessiven.PresentationFormat + "&capabilities=group_layouts,group_layouts", "format=" + tessiven.PresentationFormat + "&target=remote"} {
		response := performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/canvases/"+value.Canvas.ID+"/versions/1/presentation?"+query, "")
		if response.Code != 400 && response.Code != 409 {
			t.Fatal("invalid presentation negotiation was accepted")
		}
	}
	cap.Read = false
	for _, path := range []string{tessivenAPIBase + "/presentation-contract", presentationPath} {
		if result := performWorkbenchLayoutRequest(t, srv, http.MethodGet, path, ""); result.Code != 403 {
			t.Fatal("presentation bypassed read permission")
		}
	}
	denied = performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/canvases", "")
	if denied.Code != 403 {
		t.Fatalf("read permission: %d", denied.Code)
	}
	cap.Read = true
	cap.Write = true
	bad := performWorkbenchLayoutRequest(t, srv, http.MethodPost, tessivenAPIBase+"/canvases/"+value.Canvas.ID+"/versions", `{"request_id":"bad","expected_version":1,"document_yaml":"invalid"}`)
	if bad.Code != 404 {
		t.Fatalf("validation: %s", bad.Body.String())
	}
	current, err := svc.Canvas(context.Background(), value.Canvas.ID)
	if err != nil || current.LatestVersion != 1 {
		t.Fatal("failed request modified canvas")
	}
}

func TestTessivenSchemaUsesExactDSLVersion(t *testing.T) {
	svc, err := tessiven.Open(filepath.Join(t.TempDir(), "canvas.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	cap := config.PermissionSet{Read: true}
	srv := &Server{tessiven: svc, localPermissionCap: &cap}
	for query, version := range map[string]string{"": "v1.1.0", "?version=v1": "v1", "?version=v1.0.0": "v1.0.0", "?version=v1.1.0": "v1.1.0"} {
		response := performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/schema"+query, "")
		if response.Code != 200 {
			t.Fatal(response.Body.String())
		}
		schema := decodeWorkbenchLayoutResponse[map[string]any](t, response)
		if schema["properties"].(map[string]any)["apiVersion"].(map[string]any)["const"] != "redeven.io/tessiven/"+version {
			t.Fatal("schema version mismatch")
		}
	}
	for _, query := range []string{"?version=v1.2.3", "?version=v1&version=v1.0.0", "?version=", "?future=true"} {
		response := performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/schema"+query, "")
		if response.Code != 400 {
			t.Fatalf("unsupported schema selector: %s %d", query, response.Code)
		}
	}
	cap.Read = false
	response := performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/schema?version=v1", "")
	if response.Code != 403 {
		t.Fatal("version selector bypassed read permission")
	}
}

func TestTessivenBusinessRejectsSelfDeclaredAuthorityAndRemoteTarget(t *testing.T) {
	svc, err := tessiven.Open(filepath.Join(t.TempDir(), "canvas.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	cap := config.PermissionSet{Read: true, Write: true, Execute: true}
	srv := &Server{tessiven: svc, localPermissionCap: &cap, tessivenResources: &tessiven.ResourceBackend{RuntimeIdentity: func() string { return "actual" }}}
	for _, body := range []string{
		`{"identity":"actual","permissions":{"read":true,"write":true,"execute":true},"request":{"runtime_ref":"local:local","action":"list"}}`,
		`{"identity":"actual","request":{"runtime_ref":"ssh:other","action":"list"}}`,
		`{"identity":"actual","request":{"runtime_ref":"local:local","action":"update"}}`,
	} {
		response := performWorkbenchLayoutRequest(t, srv, http.MethodPost, tessivenAPIBase+"/business", body)
		if response.Code != 400 {
			t.Fatalf("untrusted business payload accepted: %d %s", response.Code, response.Body.String())
		}
	}
	response := performWorkbenchLayoutRequest(t, srv, http.MethodPost, tessivenAPIBase+"/business", `{"identity":"actual","request":{"runtime_ref":"local:local","action":"list"}}`)
	if response.Code != 200 {
		t.Fatal(response.Body.String())
	}
}

func TestTessivenConversationRoutesAuthorizeAndActivateOneThread(t *testing.T) {
	library, err := tessiven.Open(filepath.Join(t.TempDir(), "canvases.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer library.Close()
	svc, err := ai.NewService(ai.Options{StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", Tessiven: library, Config: appserverTestAIConfig()})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	const channel = "ch_tessiven_scope"
	meta := session.Meta{NamespacePublicID: "ns", EndpointID: "env", UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true}
	srv, err := New(Options{ConfigPath: writeTestConfigWithAI(t), Backend: &stubBackend{}, DistFS: fstest.MapFS{"env/index.html": {Data: []byte("env")}, "inject.js": {Data: []byte("inject")}}, ListenAddr: "127.0.0.1:0", Tessiven: library, AIServiceProvider: newStaticAIServiceProvider(svc), ResolveSessionMeta: func(id string) (*session.Meta, bool) { copy := meta; copy.ChannelID = id; return &copy, id == channel }})
	if err != nil {
		t.Fatal(err)
	}
	canvas, err := library.Create(t.Context(), "canvas", "Business")
	if err != nil {
		t.Fatal(err)
	}
	dedicated, err := svc.CreateThreadWithOptions(t.Context(), &meta, ai.CreateThreadRequest{ClientRequestID: "canvas-thread", TessivenCanvasID: canvas.Canvas.ID})
	if err != nil {
		t.Fatal(err)
	}
	ordinary, err := svc.CreateThreadWithOptions(t.Context(), &meta, ai.CreateThreadRequest{ClientRequestID: "ordinary"})
	if err != nil {
		t.Fatal(err)
	}
	request := func(method, path, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, tessivenAPIBase+"/canvases/"+canvas.Canvas.ID+path, strings.NewReader(body))
		req.Header.Set("Origin", envOriginWithChannel(channel))
		rr := httptest.NewRecorder()
		srv.serveHTTP(rr, req)
		if rr.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, rr.Code, rr.Body.String())
		}
		return rr
	}
	response := request(http.MethodGet, "/flower-threads", "", 200)
	if !strings.Contains(response.Body.String(), dedicated.ThreadID) || strings.Contains(response.Body.String(), ordinary.ThreadID) {
		t.Fatal("incorrect canvas history")
	}
	request(http.MethodPost, "/flower-thread", `{"thread_id":"`+dedicated.ThreadID+`"}`, 200)
	request(http.MethodPost, "/flower-thread", `{"thread_id":"`+ordinary.ThreadID+`"}`, 409)
	for _, action := range []struct{ path, body string }{
		{"/_redeven_proxy/api/ai/threads", `{"client_request_id":"replacement","tessiven_canvas_id":"` + canvas.Canvas.ID + `"}`},
		{"/_redeven_proxy/api/ai/threads/" + dedicated.ThreadID + "/fork", `{"client_request_id":"fork"}`},
	} {
		req := httptest.NewRequest(http.MethodPost, action.path, strings.NewReader(action.body))
		req.Header.Set("Origin", envOriginWithChannel(channel))
		rr := httptest.NewRecorder()
		srv.serveHTTP(rr, req)
		if rr.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", action.path, rr.Code, rr.Body.String())
		}
	}
	bound, err := library.Canvas(t.Context(), canvas.Canvas.ID)
	if err != nil || bound.FlowerThreadID == dedicated.ThreadID || bound.FlowerThreadID == "" {
		t.Fatalf("activation missing: %+v %v", bound, err)
	}
	request(http.MethodPost, "/flower-thread", `{"thread_id":"`+dedicated.ThreadID+`"}`, 200)
	bound, _ = library.Canvas(t.Context(), canvas.Canvas.ID)
	if bound.FlowerThreadID != dedicated.ThreadID {
		t.Fatal("selection did not activate thread")
	}
	meta.EndpointID = "foreign"
	response = request(http.MethodGet, "/flower-threads", "", 200)
	if strings.Contains(response.Body.String(), dedicated.ThreadID) {
		t.Fatal("foreign history exposed")
	}
	meta.CanRead = false
	request(http.MethodGet, "/flower-threads", "", 403)
}

func TestTessivenDeleteEmptyCanvasRequiresWriteAndRemovesHistory(t *testing.T) {
	library, err := tessiven.Open(filepath.Join(t.TempDir(), "canvases.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer library.Close()
	canvas, err := library.Create(t.Context(), "delete-empty", "Temporary canvas")
	if err != nil {
		t.Fatal(err)
	}
	cap := config.PermissionSet{Read: true, Write: false, Execute: true}
	srv := &Server{tessiven: library, localPermissionCap: &cap}
	path := tessivenAPIBase + "/canvases/" + canvas.Canvas.ID + "/delete"
	body := `{"expected_version":1}`
	if r := performWorkbenchLayoutRequest(t, srv, http.MethodPost, path, body); r.Code != 403 {
		t.Fatalf("permission: %d %s", r.Code, r.Body.String())
	}
	cap.Write = true
	for _, invalid := range []string{`{}`, `{"expected_version":0}`, `{"expected_version":1,"force":true}`} {
		if r := performWorkbenchLayoutRequest(t, srv, http.MethodPost, path, invalid); r.Code != 400 {
			t.Fatalf("invalid delete: %d %s", r.Code, r.Body.String())
		}
	}
	if r := performWorkbenchLayoutRequest(t, srv, http.MethodPost, path, `{"expected_version":2}`); r.Code != 409 {
		t.Fatalf("stale delete: %d", r.Code)
	}
	if err := library.Archive(t.Context(), canvas.Canvas.ID, 1, true); err != nil {
		t.Fatal(err)
	}
	if r := performWorkbenchLayoutRequest(t, srv, http.MethodPost, path, body); r.Code != 200 {
		t.Fatalf("delete: %d %s", r.Code, r.Body.String())
	}
	if r := performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/canvases/"+canvas.Canvas.ID+"/versions/1", ""); r.Code != 404 {
		t.Fatalf("deleted history: %d", r.Code)
	}
	if r := performWorkbenchLayoutRequest(t, srv, http.MethodPost, path, body); r.Code != 200 {
		t.Fatalf("retry: %d %s", r.Code, r.Body.String())
	}
}

func TestTessivenLibraryOrganizationPermissionsAndFilters(t *testing.T) {
	svc, err := tessiven.Open(filepath.Join(t.TempDir(), "library.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	saved, err := svc.Create(t.Context(), "organization-http", "Business")
	if err != nil {
		t.Fatal(err)
	}
	cap := config.PermissionSet{Read: true, Write: true}
	srv := &Server{tessiven: svc, localPermissionCap: &cap}
	route := tessivenAPIBase + "/canvases/" + saved.Canvas.ID + "/organization"
	call := func(body string) int { return performWorkbenchLayoutRequest(t, srv, http.MethodPost, route, body).Code }
	cap.Write = false
	if code := call(`{"expected_revision":0,"pinned":true}`); code != 403 {
		t.Fatalf("write protection: %d", code)
	}
	cap.Write = true
	for _, body := range []string{`{}`, `{"expected_revision":0,"tags":[""]}`, `{"expected_revision":0,"pinned":true,"unknown":1}`} {
		if code := call(body); code != 400 {
			t.Fatalf("invalid metadata: %d %s", code, body)
		}
	}
	if code := call(`{"expected_revision":0,"pinned":true,"tags":["architecture"]}`); code != 200 {
		t.Fatalf("organize: %d", code)
	}
	if code := call(`{"expected_revision":0,"pinned":false}`); code != 409 {
		t.Fatalf("concurrent metadata: %d", code)
	}
	response := performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/canvases?tag=architecture", "")
	result := decodeWorkbenchLayoutResponse[tessiven.Library](t, response)
	if len(result.Canvases) != 1 || result.Canvases[0].ID != saved.Canvas.ID || !result.Canvases[0].Organization.Pinned {
		t.Fatalf("filter: %+v", result)
	}
	for _, query := range []string{"tag=a&tag=b", "cursor=invalid", "tag=" + strings.Repeat("a", 49)} {
		response := performWorkbenchLayoutRequest(t, srv, http.MethodGet, tessivenAPIBase+"/canvases?"+query, "")
		if response.Code != 400 {
			t.Fatalf("query %s: %d", query, response.Code)
		}
	}
}
