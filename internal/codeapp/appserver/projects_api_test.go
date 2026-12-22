package appserver

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/managedwebservice"
	"github.com/floegence/redeven/internal/portforward/registry"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
	"github.com/google/uuid"
)

func TestProjectQuestionAccessHTTP(t *testing.T) {
	ctx := t.Context()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	login, logout := context.WithCancel(ctx)
	defer logout()
	cloud := cloudfixture.Association("runtime-one", "remote-env")
	meta := session.Meta{NamespacePublicID: cloud.NamespacePublicID, EndpointID: cloud.Binding.EnvPublicID, UserPublicID: "owner", CanRead: true, CanWrite: true, CanExecute: true,
		FloeApp: "com.floegence.redeven.agent", CloudBinding: cloud.Binding.BindingFence, CloudSession: &session.CloudSessionLease{Lifetime: login, Issuer: cloud.CloudOrigin}}
	owner := meta.PersonalOwner()
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Studio"})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role, request, thread := workspace.Roles[0].ID, uuid.NewString(), uuid.NewString()
	digest := sha256.Sum256([]byte(thread))
	if err = store.PrepareThread(ctx, owner, project, role, 1, request, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err = store.BindThread(ctx, owner, project, role, 1, request, thread); err != nil {
		t.Fatal(err)
	}
	binding, _, err := store.Thread(ctx, owner, thread)
	if err != nil {
		t.Fatal(err)
	}
	q, err := store.PublishQuestion(ctx, owner, binding, "turn", "run", "tool", "effect", projects.Ask{Request: "where", Title: "Directory choice", Fields: []projects.QuestionField{{ID: "dir", Label: "Private destination", Kind: "write"}}})
	if err != nil {
		t.Fatal(err)
	}
	check := func(viewer session.Meta, scope string, status int) {
		t.Helper()
		server, origin := newFSFileTestServer(t, t.TempDir(), viewer, nil)
		defer server.Close()
		server.projects = store
		req := httptest.NewRequest(http.MethodGet, projectPath+"/"+project+"/questions", nil)
		req.Header.Set("Origin", origin)
		req.Header.Set(projectScopeHeader, scope)
		out := httptest.NewRecorder()
		server.serveHTTP(out, req)
		if out.Code != status || bytes.Contains(out.Body.Bytes(), []byte("Private destination")) != (status == 200) || bytes.Contains(out.Body.Bytes(), []byte(q.Key)) {
			t.Errorf("question visibility: got %d want %d", out.Code, status)
		}
	}
	check(meta, project, 200)
	check(meta, uuid.NewString(), 403)
	viewer := meta
	viewer.CanWrite = false
	check(viewer, project, 403)
	viewer = meta
	viewer.CanExecute = false
	check(viewer, project, 403)
	viewer = meta
	viewer.RestoredPersonalOwner = &owner
	check(viewer, project, 403)
	logout()
	check(meta, project, 403)
}

func TestProjectSQLiteAndSharedExtensionsHTTP(t *testing.T) {
	ctx := t.Context()
	home := t.TempDir()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "team", EndpointID: "env", UserPublicID: "owner", CanRead: true, CanWrite: true, CanExecute: true}
	owner := meta.PersonalOwner()
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Studio"})
	if err != nil {
		t.Fatal(err)
	}
	server, origin := newFSFileTestServer(t, home, meta, nil)
	defer server.Close()
	server.projects = store
	server.stateDir = filepath.Join(home, "internal")
	if err := os.Mkdir(server.stateDir, 0700); err != nil {
		t.Fatal(err)
	}
	request := func(route, scope string, revision int64, input map[string]any, status int) {
		t.Helper()
		input["revision"], input["request_id"] = revision, uuid.NewString()
		body, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		method := http.MethodPost
		if route == "extensions" {
			method = http.MethodPatch
		}
		req := httptest.NewRequest(method, projectPath+"/"+project+"/"+route, bytes.NewReader(body))
		req.Header.Set("Origin", origin)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(projectScopeHeader, scope)
		recorder := httptest.NewRecorder()
		server.serveHTTP(recorder, req)
		if recorder.Code != status || status == 422 && !bytes.Contains(recorder.Body.Bytes(), []byte("sqliteFile")) {
			t.Fatalf("%s: got %d want %d: %s", route, recorder.Code, status, recorder.Body.String())
		}
	}
	for _, scope := range []string{"", uuid.NewString()} {
		request("extensions", scope, 1, map[string]any{"skills": []string{}}, 403)
	}
	for _, invalid := range []map[string]any{{"skills": []string{"user:/missing"}}, {"skills": []string{}, "worker_agents": []string{}}, {"mcp_connections": []string{}, "name": "wrong"}, {}} {
		request("extensions", project, 1, invalid, 400)
	}
	request("extensions", project, 1, map[string]any{"skills": []string{}}, 200)
	path := filepath.Join(home, "library #1 ?.sqlite")
	location := url.URL{Scheme: "file", Path: path}
	database, err := sql.Open("sqlite", location.String())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = database.Exec(`CREATE TABLE inventory(id INTEGER); INSERT INTO inventory VALUES(7)`); err != nil {
		t.Fatal(err)
	}
	if err = database.Close(); err != nil {
		t.Fatal(err)
	}
	original, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	connect := func(file string, status int) {
		t.Helper()
		request("connections", project, 2, map[string]any{"action": "connect", "name": "Library", "config": map[string]any{"driver": "sqlite", "database": file}}, status)
	}
	missing := filepath.Join(home, "missing.sqlite")
	connect(missing, 422)
	if _, err = os.Stat(missing); !os.IsNotExist(err) {
		t.Fatal("verification created a database")
	}
	for file, data := range map[string][]byte{filepath.Join(home, "invalid"): bytes.Repeat([]byte("x"), 2048), filepath.Join(t.TempDir(), "outside.sqlite"): original, filepath.Join(server.stateDir, "managed.sqlite"): original} {
		if err = os.WriteFile(file, data, 0600); err != nil {
			t.Fatal(err)
		}
		connect(file, 422)
	}
	request("connections", project, 2, map[string]any{"action": "connect", "name": "Library", "config": map[string]any{"driver": "sqlite", "database": path, "host": "localhost"}}, 400)
	connect(path, 200)
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil || len(workspace.Resources) != 1 || len(workspace.Cloud) != 1 || workspace.Cloud[0].Connection == nil || workspace.Cloud[0].Connection.Driver != "sqlite" {
		t.Fatal(workspace, err)
	}
	id := workspace.Resources[0].ID
	request("connections", project, 3, map[string]any{"action": "check", "id": id}, 200)
	if err := os.Rename(path, path+".moved"); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(path+".moved", path); err != nil {
		t.Fatal(err)
	}
	request("connections", project, 4, map[string]any{"action": "check", "id": id}, 422)
	request("connections", project, 4, map[string]any{"action": "disconnect", "id": id}, 200)
	if current, err := os.ReadFile(path); err != nil || !bytes.Equal(current, original) {
		t.Fatal("source file modified", err)
	}
	for _, suffix := range []string{"-shm", "-wal", "-journal"} {
		if _, err = os.Stat(path + suffix); !os.IsNotExist(err) {
			t.Fatal("sidecar created", suffix)
		}
	}
}

func TestProjectConnectionAPIBoundaries(t *testing.T) {
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "team", EndpointID: "env", UserPublicID: "owner", CanRead: true, CanWrite: true, CanExecute: true}
	project, err := store.Apply(t.Context(), meta.PersonalOwner(), "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Studio"})
	if err != nil {
		t.Fatal(err)
	}
	invalid := `{"action":"connect","name":"sample","request_id":"` + uuid.NewString() + `","revision":1,"config":{"driver":"postgres","secret":"never-return-this","host":"example.com","port":5432,"user":"demo","local_plain":true}}`
	for _, test := range []struct {
		scope, owner, body string
		execute            bool
		status             int
	}{
		{"", "owner", invalid, true, 403}, {project, "owner", invalid, false, 403}, {project, "other", invalid, true, 409}, {project, "owner", invalid, true, 400}, {project, "owner", `{"unexpected":"never-return-this"}`, true, 400},
	} {
		meta.UserPublicID, meta.CanExecute = test.owner, test.execute
		server, origin := newFSFileTestServer(t, t.TempDir(), meta, nil)
		server.projects = store
		request := httptest.NewRequest("POST", projectPath+"/"+project+"/connections", bytes.NewBufferString(test.body))
		request.Header.Set("Origin", origin)
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set(projectScopeHeader, test.scope)
		response := httptest.NewRecorder()
		server.serveHTTP(response, request)
		server.Close()
		if response.Code != test.status || bytes.Contains(response.Body.Bytes(), []byte("never-return-this")) {
			t.Fatalf("connection response status %d, want %d, or sensitive response", response.Code, test.status)
		}
	}
}

func TestProjectRoleModelsHTTP(t *testing.T) {
	ctx := t.Context()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "team", EndpointID: "env", UserPublicID: "owner", CanRead: true, CanWrite: true, CanExecute: true}
	owner := meta.PersonalOwner()
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := ws.Roles[0]
	path := projectPath + "/" + project
	models := projects.RoleModels{Chat: "local/chat", Agent: "redi", Worker: "local/execution"}
	body, err := json.Marshal(projects.Change{Revision: 1, Models: &models, RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		scope   string
		execute bool
		status  int
	}{{"", true, 403}, {uuid.NewString(), true, 403}, {project, false, 403}, {project, true, 200}, {project, true, 200}} {
		meta.CanExecute = tc.execute
		server, origin := newFSFileTestServer(t, t.TempDir(), meta, nil)
		server.projects = store
		request := httptest.NewRequest("PATCH", path+"/roles/"+role.ID, bytes.NewReader(body))
		request.Header.Set("Origin", origin)
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set(projectScopeHeader, tc.scope)
		res := httptest.NewRecorder()
		server.serveHTTP(res, request)
		server.Close()
		if res.Code != tc.status {
			t.Fatalf("role mutation: %v got %d %s", tc, res.Code, res.Body)
		}
	}
	models.Revision = 2
	loaded, err := store.RoleVersion(ctx, owner, project, role.ID, 1)
	if err != nil || loaded.Models != models {
		t.Fatal(loaded.Models, err)
	}
	ws, err = store.Workspace(ctx, owner, project)
	if err != nil || ws.Project.Revision != 2 || ws.Roles[0].Version != 1 || ws.Roles[0].Models != models {
		t.Fatal(ws, err)
	}
	server, origin := newFSFileTestServer(t, t.TempDir(), meta, nil)
	defer server.Close()
	server.projects = store
	provider := &controlledAIServiceProvider{}
	server.aiProvider = provider
	create := fmt.Sprintf(`{"role_id":%q,"role_version":1,"primary":true,"client_request_id":%q,"model_id":"local/stale"}`, role.ID, uuid.NewString())
	res := performFSAPIRequest(server, "POST", path+"/flower/threads", origin, create)
	if res.Code != 409 || provider.acquires != 0 {
		t.Fatal("stale role model reached Redi", res.Code, res.Body)
	}
}

func TestProjectDeliveryRequiresExplicitScopeAndExecution(t *testing.T) {
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "team", EndpointID: "env", UserPublicID: "user", CanRead: true, CanWrite: true, CanExecute: true}
	project, err := store.Apply(t.Context(), meta.PersonalOwner(), "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Delivery"})
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		method, path, scope string
		execute             bool
		want                int
	}{
		{"POST", "workers/codex/models", "", true, 403},
		{"POST", "workers/codex/models", project, false, 403},
		{"POST", "workers/unapproved/models", project, true, 403},
		{"POST", "workers/codex/models", project, true, 403},
		{"POST", "workers/codex/model-options", project, true, 503},
		{"POST", "workers/codex/model-options", project, false, 403},
		{"POST", "workers/codex/model-options", uuid.NewString(), true, 403},
		{"POST", "workers/unapproved/model-options", project, true, 403},
		{"POST", "workers/antigravity/models", "", true, 403},
		{"POST", "workers/claude_code/models", project, false, 403},
		{"POST", "workers/antigravity/model-options", project, true, 503},
		{"POST", "workers/claude_code/model-options", project, true, 503},
		{"GET", "delivery-preview/source", "", true, 403},
		{"GET", "delivery-preview/source", project, false, 403},
		{"GET", "delivery-preview/source", project, true, 503},
		{"DELETE", "delivery-preview/source/" + uuid.NewString(), uuid.NewString(), true, 403},
		{"DELETE", "delivery-preview/source/" + uuid.NewString(), project, true, 503},
		{"GET", "delivery-evidence/" + uuid.NewString(), "", true, 403},
		{"GET", "delivery-evidence/" + uuid.NewString(), project, false, 404},
		{"POST", "handoff/" + uuid.NewString(), "", true, 403},
		{"POST", "handoff/" + uuid.NewString(), project, false, 403},
		{"POST", "handoff/" + uuid.NewString(), project, true, 400},
	} {
		meta.CanExecute = tc.execute
		server, origin := newFSFileTestServer(t, t.TempDir(), meta, nil)
		server.projects = store
		provider := &controlledAIServiceProvider{}
		server.aiProvider = provider
		request := httptest.NewRequest(tc.method, projectPath+"/"+project+"/"+tc.path, nil)
		request.Header.Set("Origin", origin)
		request.Header.Set(projectScopeHeader, tc.scope)
		result := httptest.NewRecorder()
		server.serveHTTP(result, request)
		server.Close()
		if result.Code != tc.want || (provider.acquires != 0) != (tc.want == 503) {
			t.Fatalf("%+v: status=%d, Redi acquisitions=%d", tc, result.Code, provider.acquires)
		}
	}
	for _, tc := range []struct {
		user, scope, payload string
		execute              bool
		want                 int
	}{
		{"user", "", `{}`, true, 403}, {"user", uuid.NewString(), `{}`, true, 403},
		{"user", project, `{}`, false, 403}, {"foreign", project, `{}`, true, 404},
		{"user", project, `{"command":"unsupported"}`, true, 400}, {"user", project, `{}`, true, 400}, {"user", project, `{"source_thread":"source"}`, true, 503},
	} {
		meta.UserPublicID, meta.CanExecute = tc.user, tc.execute
		server, origin := newFSFileTestServer(t, t.TempDir(), meta, nil)
		server.projects = store
		provider := &controlledAIServiceProvider{}
		server.aiProvider = provider
		request := httptest.NewRequest(http.MethodPost, projectPath+"/"+project+"/deliveries", bytes.NewBufferString(tc.payload))
		request.Header.Set("Origin", origin)
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set(projectScopeHeader, tc.scope)
		result := httptest.NewRecorder()
		server.serveHTTP(result, request)
		server.Close()
		if result.Code != tc.want || (provider.acquires != 0) != (tc.want == 503) {
			t.Fatalf("%+v: status=%d, Redi acquisitions=%d", tc, result.Code, provider.acquires)
		}
	}
}

func TestProjectWorkItemThreadHTTPRejectsMismatchedScopeBeforeFlower(t *testing.T) {
	ctx := t.Context()
	home := t.TempDir()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "owner", CanRead: true, CanWrite: true, CanExecute: true}
	owner := meta.PersonalOwner()
	server, origin := newFSFileTestServer(t, home, meta, nil)
	defer server.Close()
	server.projects = store
	provider := &controlledAIServiceProvider{}
	server.aiProvider = provider
	apply := func(project, action string, change projects.Change) string {
		change.RequestID = uuid.NewString()
		id, err := store.Apply(ctx, owner, project, action, "", change)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	project := apply("", "create", projects.Change{Name: "Workspace"})
	apply(project, "roles", projects.Change{Name: "Builder", Soul: "Build", Revision: 1})
	apply(project, "roles", projects.Change{Name: "Reviewer", Soul: "Review", Revision: 2})
	apply(project, "repositories", projects.Change{Name: "Repo", Path: home, Revision: 3})
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := ws.Roles[0]
	repo := ws.Repositories[0]
	request := uuid.NewString()
	digest := sha256.Sum256([]byte(request))
	if err := store.PrepareThread(ctx, owner, project, role.ID, role.Version, request, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err := store.BindThread(projects.WithRoleHome(ctx), owner, project, role.ID, role.Version, request, "source-thread"); err != nil {
		t.Fatal(err)
	}
	item, err := store.OpenWorkItem(ctx, owner, project, role.ID, "source-thread", repo.ID, "Release", "Pass tests")
	if err != nil {
		t.Fatal(err)
	}
	url := projectPath + "/" + project
	resp := performFSAPIRequest(server, "GET", url+"/work-items", origin, "")
	var items []projects.WorkItem
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, resp).Data, &items); err != nil || len(items) != 1 || items[0].ID != item || items[0].ThreadID != "source-thread" {
		t.Fatal(items, err)
	}
	runs := url + "/work-items/" + item + "/runs"
	for _, check := range []struct {
		path, scope string
		status      int
	}{
		{runs, project, http.StatusOK},
		{url + "/worker-handoffs/source-thread", project, http.StatusOK},
		{url + "/worker-handoffs/source-thread", uuid.NewString(), http.StatusForbidden},
		{url + "/worker-handoffs/missing", project, http.StatusNotFound},
		{runs, uuid.NewString(), http.StatusForbidden},
		{url + "/work-items/" + uuid.NewString() + "/runs", project, http.StatusNotFound},
		{runs + "/worker_" + uuid.NewString() + "/-1", project, http.StatusBadRequest},
		{runs + "/worker_bad/0", project, http.StatusBadRequest},
	} {
		req := httptest.NewRequest(http.MethodGet, check.path, nil)
		req.Header.Set("Origin", origin)
		req.Header.Set(projectScopeHeader, check.scope)
		recorder := httptest.NewRecorder()
		server.serveHTTP(recorder, req)
		if recorder.Code != check.status || check.status == http.StatusOK && string(decodeFSAPIEnvelope(t, recorder).Data) != "[]" {
			t.Fatalf("attempts: %d want %d: %s", recorder.Code, check.status, recorder.Body)
		}
	}
	if provider.acquires != 0 {
		t.Fatal("inspecting history started Redi")
	}
	resp = performFSAPIRequest(server, "GET", url+"/flower/threads?primary=true", origin, "")
	var index struct {
		Homes map[string]string `json:"role_homes"`
	}
	if resp.Code != http.StatusOK || json.Unmarshal(decodeFSAPIEnvelope(t, resp).Data, &index) != nil || len(index.Homes) != 1 || index.Homes[role.ID] != "source-thread" {
		t.Fatalf("role homes: %d %s", resp.Code, resp.Body)
	}
	for _, query := range []string{"?limit=50", "?cursor=obsolete", "?primary=false", "?primary=true&primary=false"} {
		if response := performFSAPIRequest(server, "GET", url+"/flower/threads"+query, origin, ""); response.Code != http.StatusBadRequest {
			t.Fatalf("unexpected directory for %s: %d", query, response.Code)
		}
	}
	for _, tc := range []struct {
		primary bool
		item    string
	}{{false, ""}, {false, item}, {true, item}} {
		body, _ := json.Marshal(map[string]any{"role_id": role.ID, "role_version": 1, "primary": tc.primary, "work_item_id": tc.item, "client_request_id": uuid.NewString()})
		resp := performFSAPIRequest(server, "POST", url+"/flower/threads", origin, string(body))
		if resp.Code != http.StatusBadRequest {
			t.Fatalf("non-home creation %d: %s", resp.Code, resp.Body)
		}
	}
	fork := httptest.NewRequest(http.MethodPost, "/_redeven_proxy/api/ai/threads/source-thread/fork", nil)
	fork.Header.Set(projectScopeHeader, project)
	fork.Header.Set("Origin", origin)
	recorder := httptest.NewRecorder()
	server.serveHTTP(recorder, fork)
	if recorder.Code != http.StatusForbidden || provider.acquires != 0 {
		t.Fatalf("legacy navigation reached Redi: %d acquisitions, fork status %d", provider.acquires, recorder.Code)
	}
	for _, test := range []struct {
		requestID, repository string
		status                int
	}{
		{"", "", http.StatusBadRequest},
		{"client_bad\nrequest", repo.ID, http.StatusBadRequest},
		{"client_" + uuid.NewString(), "", http.StatusServiceUnavailable},
		{"client_" + uuid.NewString(), repo.ID, http.StatusServiceUnavailable},
	} {
		body, _ := json.Marshal(map[string]any{"role_id": role.ID, "role_version": role.Version, "primary": true, "repository_id": test.repository, "client_request_id": test.requestID})
		response := performFSAPIRequest(server, "POST", url+"/flower/threads", origin, string(body))
		if response.Code != test.status {
			t.Fatalf("first message %q: got %d want %d: %s", test.requestID, response.Code, test.status, response.Body)
		}
	}
	if provider.acquires != 2 {
		t.Fatalf("expected only valid requests to reach Redi, got %d acquisitions", provider.acquires)
	}
}

func TestProjectsHTTPAccessAndOwnership(t *testing.T) {
	home := t.TempDir()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	meta := session.Meta{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "owner", CanRead: true, CanWrite: true}
	server, origin := newFSFileTestServer(t, home, meta, nil)
	defer server.Close()
	server.projects = store
	post := func(path string, body projects.Change, expected int) string {
		t.Helper()
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		response := performFSAPIRequest(server, "POST", path, origin, string(raw))
		if response.Code != expected {
			t.Fatalf("%s: got %d, want %d: %s", path, response.Code, expected, response.Body)
		}
		if expected != 200 {
			return ""
		}
		var payload struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(decodeFSAPIEnvelope(t, response).Data, &payload); err != nil {
			t.Fatal(err)
		}
		return payload.ID
	}
	create := projects.Change{Name: "Project A", RequestID: uuid.NewString()}
	id := post(projectPath, create, 200)
	if again := post(projectPath, create, 200); again != id {
		t.Fatal("duplicate project created")
	}
	detail := projectPath + "/" + id
	if res := performFSAPIRequest(server, "GET", detail+"/work-items/"+uuid.NewString()+"/runs", origin, ""); res.Code != 403 {
		t.Fatalf("history missing scope: %d", res.Code)
	}
	for _, check := range []struct {
		method, path string
		status       int
	}{{"GET", detail + "/workers", 200}, {"POST", detail + "/workers", 405}, {"GET", projectPath + "/" + uuid.NewString() + "/workers/catalog", 404}, {"POST", detail + "/workers/worker_" + uuid.NewString() + "/stop", 403}} {
		if res := performFSAPIRequest(server, check.method, check.path, origin, ""); res.Code != check.status {
			t.Fatalf("%s %s: %d want %d", check.method, check.path, res.Code, check.status)
		}
	}
	if res := performFSAPIRequest(server, "POST", projectPath, origin, `{"name":"identity override","actor":"other"}`); res.Code != 400 {
		t.Fatalf("unexpected owner accepted: %d", res.Code)
	}
	outside := t.TempDir()
	alias := filepath.Join(home, "outside")
	if err := os.Symlink(outside, alias); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{alias, outside} {
		post(detail+"/repositories", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: "blocked", Path: path}, 403)
	}
	post(detail+"/repositories", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: "local", Path: home}, 200)
	post(detail+"/roles", projects.Change{RequestID: uuid.NewString(), Revision: 2, Name: "Mobile", Soul: "Review the mobile client."}, 200)
	response := performFSAPIRequest(server, "GET", detail, origin, "")
	var workspace projects.Workspace
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, response).Data, &workspace); err != nil {
		t.Fatal(err)
	}
	if len(workspace.Roles) != 2 || !workspace.Roles[0].Manager || workspace.Roles[1].Manager || len(workspace.Repositories) != 1 || workspace.Project.Revision != 3 {
		t.Fatalf("workspace: %+v", workspace)
	}
	if res := performFSAPIRequest(server, "POST", detail+"/roles", origin, `{"request_id":"`+uuid.NewString()+`","revision":3,"name":"Admin","soul":"Admin","manager":true}`); res.Code != 400 {
		t.Fatal("forged manager", res.Code)
	}
	managerPath := detail + "/roles/" + workspace.Roles[0].ID
	if res := performFSAPIRequest(server, "PATCH", managerPath, origin, `{"request_id":"`+uuid.NewString()+`","revision":3,"name":"Manager","soul":"Lead","disabled":true}`); res.Code != 409 {
		t.Fatal("disabled manager", res.Code)
	}
	if res := performFSAPIRequest(server, "DELETE", managerPath, origin, ""); res.Code != 405 {
		t.Fatal("deleted manager", res.Code)
	}
	for _, permission := range []struct {
		meta   session.Meta
		method string
		status int
	}{
		{session.Meta{UserPublicID: "other", EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, CanRead: true}, "GET", 404},
		{session.Meta{UserPublicID: meta.UserPublicID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, CanRead: true}, "PATCH", 403},
		{session.Meta{UserPublicID: meta.UserPublicID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID}, "GET", 403},
	} {
		other, origin := newFSFileTestServer(t, home, permission.meta, nil)
		other.projects = store
		res := performFSAPIRequest(other, permission.method, detail, origin, "")
		other.Close()
		if res.Code != permission.status {
			t.Fatalf("%s: %d want %d", permission.method, res.Code, permission.status)
		}
	}
	post(detail+"/archive", projects.Change{RequestID: uuid.NewString(), Revision: 3}, 200)
	post(detail+"/roles", projects.Change{RequestID: uuid.NewString(), Revision: 4, Name: "blocked", Soul: "blocked"}, 409)

	projectRead := httptest.NewRequest(http.MethodGet, "/_redeven_proxy/api/ai/threads?limit=20", nil)
	projectRead.Header.Set("Origin", origin)
	projectRead.Header.Set(projectScopeHeader, id)
	projectResponse := httptest.NewRecorder()
	scopedRead, ok := server.projectThreadScopeRequest(projectResponse, projectRead)
	if !ok || projectResponse.Body.Len() != 0 {
		t.Fatalf("archived project read rejected: %d %s", projectResponse.Code, projectResponse.Body.String())
	}
	if scopedID, scoped := ai.ProjectScope(scopedRead.Context()); !scoped || scopedID != id {
		t.Fatalf("project read scope = %q, %v", scopedID, scoped)
	}

	for _, action := range []string{"history", "history-page", "history-item", "history-body", "history-release", "reading-page", "reading-details", "reading-children", "activity-value", "subagents/child/detail"} {
		req := httptest.NewRequest(http.MethodPost, "/_redeven_proxy/api/ai/threads/thread/"+action, nil)
		req.Header = projectRead.Header.Clone()
		response := httptest.NewRecorder()
		if _, ok := server.projectThreadScopeRequest(response, req); !ok {
			t.Errorf("archived conversation read %s rejected: %d", action, response.Code)
		}
	}
	for _, action := range []string{"fork", "turns", "resume", "retry", "message-edit", "subagents/child/input", "turns/history", "history/turns"} {
		req := httptest.NewRequest(http.MethodPost, "/_redeven_proxy/api/ai/threads/thread/"+action, nil)
		req.Header = projectRead.Header.Clone()
		response := httptest.NewRecorder()
		if _, ok := server.projectThreadScopeRequest(response, req); ok || response.Code != http.StatusConflict {
			t.Errorf("archived action %s: %d, accepted=%v", action, response.Code, ok)
		}
	}

	projectWrite := httptest.NewRequest(http.MethodPost, "/_redeven_proxy/api/ai/threads", nil)
	projectWrite.Header.Set("Origin", origin)
	projectWrite.Header.Set(projectScopeHeader, id)
	writeResponse := httptest.NewRecorder()
	if _, ok := server.projectThreadScopeRequest(writeResponse, projectWrite); ok || writeResponse.Code != http.StatusConflict {
		t.Fatalf("archived project write = %d, accepted=%v", writeResponse.Code, ok)
	}

	invalidScope := httptest.NewRequest(http.MethodGet, "/_redeven_proxy/api/ai/threads", nil)
	invalidScope.Header.Set("Origin", origin)
	invalidScope.Header.Set(projectScopeHeader, uuid.NewString())
	invalidResponse := httptest.NewRecorder()
	if _, ok := server.projectThreadScopeRequest(invalidResponse, invalidScope); ok || invalidResponse.Code != http.StatusNotFound {
		t.Fatalf("foreign project scope = %d, accepted=%v", invalidResponse.Code, ok)
	}
}

type projectResourceManagedBackend struct {
	managedwebservice.Backend
	services []managedwebservice.ServiceView
}

func (backend *projectResourceManagedBackend) List(context.Context) ([]managedwebservice.ServiceView, error) {
	return append([]managedwebservice.ServiceView(nil), backend.services...), nil
}

func (backend *projectResourceManagedBackend) Inspect(_ context.Context, serviceID string) (*managedwebservice.ServiceView, error) {
	for _, service := range backend.services {
		if service.ServiceID == serviceID {
			copy := service
			return &copy, nil
		}
	}
	return nil, &managedwebservice.Error{Code: "SERVICE_NOT_FOUND", Message: "service unavailable", HTTPStatus: http.StatusNotFound}
}

func TestProjectResourcesCanBeSharedAndQueriedFromEitherSide(t *testing.T) {
	home := t.TempDir()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	meta := session.Meta{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "owner", CanRead: true, CanWrite: true}
	server, origin := newFSFileTestServer(t, home, meta, nil)
	defer server.Close()
	server.projects = store
	resourceID := "mws_service-01"
	server.managed = &projectResourceManagedBackend{services: []managedwebservice.ServiceView{{
		ManagedService: registry.ManagedService{ServiceID: resourceID}, Name: "Production API", Status: "running",
	}}}
	create := func(name string) string {
		t.Helper()
		body, err := json.Marshal(projects.Change{Name: name, RequestID: uuid.NewString()})
		if err != nil {
			t.Fatal(err)
		}
		response := performFSAPIRequest(server, http.MethodPost, projectPath, origin, string(body))
		if response.Code != http.StatusOK {
			t.Fatalf("create project = %d: %s", response.Code, response.Body.String())
		}
		var project struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(decodeFSAPIEnvelope(t, response).Data, &project); err != nil {
			t.Fatal(err)
		}
		return project.ID
	}
	first, second := create("Atlas"), create("Borealis")
	bind := func(projectID string) {
		t.Helper()
		body, err := json.Marshal(projects.Change{RequestID: uuid.NewString(), Revision: 1, ResourceOwner: "managed_web_service", ResourceID: resourceID})
		if err != nil {
			t.Fatal(err)
		}
		response := performFSAPIRequest(server, http.MethodPost, projectPath+"/"+projectID+"/resources", origin, string(body))
		if response.Code != http.StatusOK {
			t.Fatalf("bind resource to %s = %d: %s", projectID, response.Code, response.Body.String())
		}
	}
	catalog := performFSAPIRequest(server, http.MethodGet, projectPath+"/"+first+"/resources/catalog", origin, "")
	var catalogItems []projectResource
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, catalog).Data, &catalogItems); err != nil || len(catalogItems) != 1 || catalogItems[0].ID != resourceID {
		t.Fatalf("resource catalog = %+v, %v (status %d)", catalogItems, err, catalog.Code)
	}
	bind(first)
	bind(second)
	for _, projectID := range []string{first, second} {
		response := performFSAPIRequest(server, http.MethodGet, projectPath+"/"+projectID+"/resources", origin, "")
		var bindings []projects.ResourceBinding
		if err := json.Unmarshal(decodeFSAPIEnvelope(t, response).Data, &bindings); err != nil || len(bindings) != 1 || bindings[0].ID != resourceID {
			t.Fatalf("Project resources = %+v, %v", bindings, err)
		}
	}
	reversePath := projectPath + "/resources/managed_web_service/" + resourceID + "/projects"
	reverse := performFSAPIRequest(server, http.MethodGet, reversePath, origin, "")
	var linked struct {
		Projects []projects.Project `json:"projects"`
	}
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, reverse).Data, &linked); err != nil || len(linked.Projects) != 2 {
		t.Fatalf("reverse resource lookup = %+v, %v", linked, err)
	}
	removeBody, err := json.Marshal(projects.Change{RequestID: uuid.NewString(), Revision: 2, ResourceOwner: "managed_web_service", ResourceID: resourceID})
	if err != nil {
		t.Fatal(err)
	}
	removed := performFSAPIRequest(server, http.MethodDelete, projectPath+"/"+first+"/resources", origin, string(removeBody))
	if removed.Code != http.StatusOK {
		t.Fatalf("remove resource binding = %d: %s", removed.Code, removed.Body.String())
	}
	reverse = performFSAPIRequest(server, http.MethodGet, reversePath, origin, "")
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, reverse).Data, &linked); err != nil || len(linked.Projects) != 1 || linked.Projects[0].ID != second {
		t.Fatalf("reverse lookup after unlink = %+v, %v", linked, err)
	}
	unknownBody, _ := json.Marshal(projects.Change{RequestID: uuid.NewString(), Revision: 3, ResourceOwner: "managed_web_service", ResourceID: "missing-service"})
	unknown := performFSAPIRequest(server, http.MethodPost, projectPath+"/"+first+"/resources", origin, string(unknownBody))
	if unknown.Code != http.StatusNotFound {
		t.Fatalf("unknown resource was bound: %d %s", unknown.Code, unknown.Body.String())
	}
}

func TestProjectChunkUploadAndDownload(t *testing.T) {
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "team", EndpointID: "dev", UserPublicID: "owner", CanRead: true, CanWrite: true}
	server, origin := newFSFileTestServer(t, t.TempDir(), meta, nil)
	defer server.Close()
	server.projects = store
	project, err := store.Apply(t.Context(), meta.PersonalOwner(), "", "create", "", projects.Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	request := uuid.NewString()
	base := projectPath + "/" + project
	send := func(method, scope string, offset int, data []byte, status int) {
		t.Helper()
		path := base + "/uploads/" + request
		if method == http.MethodPut {
			path += fmt.Sprintf("/%d", offset)
		}
		req := httptest.NewRequest(method, path, bytes.NewReader(data))
		req.Header.Set("Origin", origin)
		req.Header.Set(projectScopeHeader, scope)
		req.Header.Set("Content-Type", "application/json")
		if method == http.MethodPut {
			req.Header.Set("Content-Type", "application/octet-stream")
		}
		response := httptest.NewRecorder()
		server.serveHTTP(response, req)
		if response.Code != status {
			t.Fatalf("%s at %d: %d %s", method, offset, response.Code, response.Body)
		}
	}
	data := bytes.Repeat([]byte{0, 0xff, 0x5a}, 3<<20)
	send("PUT", uuid.NewString(), 0, data[:1], 403)
	send("PUT", project, -1, data[:1], 400)
	send("PUT", project, 0, data[:projects.MaterialChunkBytes+1], 413)
	send("PUT", project, 1, data[:1], 404)
	send("PUT", project, 0, data[:1], 200)
	send("PUT", project, 0, data[:1], 409)
	send("DELETE", project, 0, nil, 200)
	send("PUT", project, 1, data[:1], 404)
	for offset := 0; offset < len(data); offset += projects.MaterialChunkBytes {
		send("PUT", project, offset, data[offset:min(offset+projects.MaterialChunkBytes, len(data))], 200)
	}
	manifest, _ := json.Marshal(projects.UploadManifest{Name: "video.bin", Revision: 1, Size: int64(len(data)), Digest: fmt.Sprintf("%x", sha256.Sum256(data))})
	send("POST", project, 0, manifest, 200)
	send("POST", project, 0, manifest, 200)
	workspace, err := store.Workspace(t.Context(), meta.PersonalOwner(), project)
	if err != nil || len(workspace.Materials) != 1 || workspace.Project.Revision != 2 {
		t.Fatalf("unexpected publication: %+v %v", workspace.Materials, err)
	}
	url := base + "/materials/" + workspace.Materials[0].ID
	response := performFSAPIRequest(server, "GET", url, origin, "")
	if response.Code != 200 || !bytes.Equal(response.Body.Bytes(), data) {
		t.Fatalf("download: %d, %d bytes", response.Code, response.Body.Len())
	}
	req := httptest.NewRequest("GET", url, nil)
	req.Header.Set("Origin", origin)
	req.Header.Set("Range", "bytes=8388608-")
	response = httptest.NewRecorder()
	server.serveHTTP(response, req)
	if response.Code != 206 || !bytes.Equal(response.Body.Bytes(), data[8<<20:]) {
		t.Fatalf("range: %d, %d bytes", response.Code, response.Body.Len())
	}
}

func TestProjectMaterialsHTTPRoundTripAndScope(t *testing.T) {
	home := t.TempDir()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	meta := session.Meta{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "owner", CanRead: true, CanWrite: true}
	server, origin := newFSFileTestServer(t, home, meta, nil)
	defer server.Close()
	server.projects = store
	post := func(path string, body projects.Change) *httptest.ResponseRecorder {
		t.Helper()
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		return performFSAPIRequest(server, http.MethodPost, path, origin, string(raw))
	}
	created := post(projectPath, projects.Change{Name: "Materials", RequestID: uuid.NewString()})
	if created.Code != http.StatusOK {
		t.Fatalf("create Project = %d: %s", created.Code, created.Body)
	}
	var projectResponse struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, created).Data, &projectResponse); err != nil {
		t.Fatal(err)
	}
	projectURL := projectPath + "/" + projectResponse.ID
	for index, material := range []*projects.MaterialInput{
		{Kind: "document", Text: "Architecture notes."},
		{Kind: "upload", Bytes: []byte{0, 1, 2, 255}},
		{Kind: "link", URL: "https://example.com/design"},
	} {
		response := post(projectURL+"/materials", projects.Change{
			RequestID: uuid.NewString(), Revision: int64(index + 1), Name: []string{"Brief", "diagram.bin", "Design link"}[index], Material: material,
		})
		if response.Code != http.StatusOK {
			t.Fatalf("create material %d = %d: %s", index, response.Code, response.Body)
		}
	}
	workspaceResponse := performFSAPIRequest(server, http.MethodGet, projectURL, origin, "")
	var workspace projects.Workspace
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, workspaceResponse).Data, &workspace); err != nil {
		t.Fatal(err)
	}
	if len(workspace.Materials) != 3 || workspace.Project.Revision != 4 {
		t.Fatalf("workspace materials = %+v, project = %+v", workspace.Materials, workspace.Project)
	}
	for _, item := range workspace.Materials {
		response := performFSAPIRequest(server, http.MethodGet, projectURL+"/materials/"+item.ID, origin, "")
		switch item.Kind {
		case "document":
			if response.Code != http.StatusOK || response.Body.String() != "Architecture notes." {
				t.Fatalf("read document = %d %q", response.Code, response.Body.String())
			}
		case "upload":
			if response.Code != http.StatusOK || !bytes.Equal(response.Body.Bytes(), []byte{0, 1, 2, 255}) {
				t.Fatalf("read upload = %d %v", response.Code, response.Body.Bytes())
			}
		case "link":
			if response.Code != http.StatusBadRequest {
				t.Fatalf("link content read = %d, want no file content", response.Code)
			}
		}
		otherMeta := meta
		otherMeta.UserPublicID = "other"
		otherServer, otherOrigin := newFSFileTestServer(t, home, otherMeta, nil)
		otherServer.projects = store
		foreign := performFSAPIRequest(otherServer, http.MethodGet, projectURL+"/materials/"+item.ID, otherOrigin, "")
		otherServer.Close()
		if foreign.Code != http.StatusNotFound {
			t.Fatalf("foreign material read = %d, want 404", foreign.Code)
		}
	}
}

func TestProjectAppReferenceCanBeReusedAndQueriedInBothDirections(t *testing.T) {
	home := t.TempDir()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	meta := session.Meta{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "owner", CanRead: true, CanWrite: true}
	server, origin := newFSFileTestServer(t, home, meta, nil)
	defer server.Close()
	server.projects = store
	create := func(name string) string {
		t.Helper()
		body, err := json.Marshal(projects.Change{Name: name, RequestID: uuid.NewString()})
		if err != nil {
			t.Fatal(err)
		}
		response := performFSAPIRequest(server, http.MethodPost, projectPath, origin, string(body))
		if response.Code != http.StatusOK {
			t.Fatalf("create project = %d: %s", response.Code, response.Body.String())
		}
		var project struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(decodeFSAPIEnvelope(t, response).Data, &project); err != nil {
			t.Fatal(err)
		}
		return project.ID
	}
	first, second := create("Atlas"), create("Borealis")
	instanceID := "installed-app_01"
	add := func(projectID string) {
		t.Helper()
		body, err := json.Marshal(projects.Change{RequestID: uuid.NewString(), Revision: 1, PluginInstanceID: instanceID})
		if err != nil {
			t.Fatal(err)
		}
		response := performFSAPIRequest(server, http.MethodPost, projectPath+"/"+projectID+"/apps", origin, string(body))
		if response.Code != http.StatusOK {
			t.Fatalf("bind app to %s = %d: %s", projectID, response.Code, response.Body.String())
		}
	}
	add(first)
	add(second)
	for _, projectID := range []string{first, second} {
		response := performFSAPIRequest(server, http.MethodGet, projectPath+"/"+projectID+"/apps", origin, "")
		var bindings []projects.AppBinding
		if err := json.Unmarshal(decodeFSAPIEnvelope(t, response).Data, &bindings); err != nil || len(bindings) != 1 || bindings[0].PluginInstanceID != instanceID {
			t.Fatalf("Project App list = %+v, %v", bindings, err)
		}
	}
	reverse := performFSAPIRequest(server, http.MethodGet, projectPath+"/apps/"+instanceID+"/projects", origin, "")
	var linked []projects.Project
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, reverse).Data, &linked); err != nil || len(linked) != 2 {
		t.Fatalf("reverse App lookup = %+v, %v", linked, err)
	}
	removeBody, err := json.Marshal(projects.Change{RequestID: uuid.NewString(), Revision: 2})
	if err != nil {
		t.Fatal(err)
	}
	removed := performFSAPIRequest(server, http.MethodDelete, projectPath+"/"+first+"/apps/"+instanceID, origin, string(removeBody))
	if removed.Code != http.StatusOK {
		t.Fatalf("remove app reference = %d: %s", removed.Code, removed.Body.String())
	}
	reverse = performFSAPIRequest(server, http.MethodGet, projectPath+"/apps/"+instanceID+"/projects", origin, "")
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, reverse).Data, &linked); err != nil || len(linked) != 1 || linked[0].ID != second {
		t.Fatalf("reverse lookup after unlink = %+v, %v", linked, err)
	}
	otherMeta := meta
	otherMeta.UserPublicID = "other"
	otherServer, otherOrigin := newFSFileTestServer(t, home, otherMeta, nil)
	defer otherServer.Close()
	otherServer.projects = store
	foreign := performFSAPIRequest(otherServer, http.MethodGet, projectPath+"/apps/"+instanceID+"/projects", otherOrigin, "")
	if foreign.Code != http.StatusOK {
		t.Fatalf("foreign reverse lookup status = %d: %s", foreign.Code, foreign.Body.String())
	}
	if err := json.Unmarshal(decodeFSAPIEnvelope(t, foreign).Data, &linked); err != nil || len(linked) != 0 {
		t.Fatalf("foreign reverse lookup leaked projects = %+v, %v", linked, err)
	}
}
