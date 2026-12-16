package appserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestAutomationHTTPKeepsEnvironmentAndProjectWorkflowsIsolated(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	projectStore, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer projectStore.Close()
	configPath, meta := automationPublishingSession(t)
	owner := meta.PersonalOwner()
	if owner.User == "" || owner.Environment == "" || owner.Namespace == "" {
		t.Fatalf("expected a complete personal owner: %+v", owner)
	}
	createProject := func(name string) string {
		t.Helper()
		id, err := projectStore.Apply(t.Context(), owner, "", "create", "", projects.Change{Name: name, RequestID: uuid.NewString()})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	firstProject, secondProject := createProject("First"), createProject("Second")
	server := &Server{
		configPath: configPath,
		automation: store,
		projects:   projectStore,
		resolveSessionMeta: func(channel string) (*session.Meta, bool) {
			value := meta
			value.ChannelID = channel
			return &value, true
		},
	}
	call := func(method, path, body string, scopes ...string) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(method, automationAPI+path, strings.NewReader(body))
		request.Header.Set("Origin", envOriginWithChannel("project-automation"))
		for _, scope := range scopes {
			request.Header.Add(projectScopeHeader, scope)
		}
		response := httptest.NewRecorder()
		if !server.handleAutomationAPI(response, request) {
			t.Fatal("Automation route was not handled")
		}
		return response
	}
	definition := `{"format":2,"title":"Scoped","goal":"Check isolation","model":"openai/test","nodes":[{"id":"task","kind":"task","title":"Task","instruction":"Check scoped automation."}],"max_concurrent":1,"timeout_seconds":60}`
	create := func(scope string) string {
		t.Helper()
		body, _ := json.Marshal(map[string]any{"request_id": "same-request", "definition": json.RawMessage(definition)})
		var response *httptest.ResponseRecorder
		if scope == "" {
			response = call(http.MethodPost, "/workflows", string(body))
		} else {
			response = call(http.MethodPost, "/workflows", string(body), scope)
		}
		if response.Code != http.StatusOK {
			t.Fatalf("create in %q: %d %s", scope, response.Code, response.Body.String())
		}
		var envelope struct {
			Data automation.Workflow `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil || envelope.Data.ID == "" {
			t.Fatalf("create response: %s (%v)", response.Body.String(), err)
		}
		return envelope.Data.ID
	}
	globalID := create("")
	firstID := create(firstProject)
	secondID := create(secondProject)
	if globalID == firstID || firstID == secondID || globalID == secondID {
		t.Fatal("request identity was reused across Automation scopes")
	}
	for scope, want := range map[string]int{"": 1, firstProject: 1, secondProject: 1} {
		var response *httptest.ResponseRecorder
		if scope == "" {
			response = call(http.MethodGet, "/workflows", "")
		} else {
			response = call(http.MethodGet, "/workflows", "", scope)
		}
		if response.Code != http.StatusOK {
			t.Fatalf("list in %q: %d %s", scope, response.Code, response.Body.String())
		}
		var envelope struct {
			Data []automation.Workflow `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil || len(envelope.Data) != want {
			t.Fatalf("list in %q returned %d workflows: %s (%v)", scope, len(envelope.Data), response.Body.String(), err)
		}
	}
	for _, tc := range []struct {
		scope string
		id    string
	}{
		{"", firstID},
		{"", secondID},
		{firstProject, globalID},
		{firstProject, secondID},
		{secondProject, firstID},
		{secondProject, globalID},
	} {
		var response *httptest.ResponseRecorder
		if tc.scope == "" {
			response = call(http.MethodGet, "/workflows/"+tc.id, "")
		} else {
			response = call(http.MethodGet, "/workflows/"+tc.id, "", tc.scope)
		}
		if response.Code != http.StatusNotFound {
			t.Fatalf("cross-scope read %q in %q: %d %s", tc.id, tc.scope, response.Code, response.Body.String())
		}
	}
	if response := call(http.MethodPost, "/workflows", `{"request_id":"fake","role_origin":{"role_id":"spoof"},"definition":`+definition+`}`, firstProject); response.Code != http.StatusBadRequest {
		t.Fatalf("forged role origin accepted: %s", response.Body.String())
	}
	var draft automation.Definition
	if err := json.Unmarshal([]byte(definition), &draft); err != nil {
		t.Fatal(err)
	}
	roleOwner := automation.Owner{User: owner.User, Environment: owner.Environment, Namespace: owner.Namespace, ProjectID: firstProject}
	origin := automation.RoleOrigin{RoleID: uuid.NewString(), RoleVersion: 2, ThreadID: "thread", WorkItemID: "item"}
	created, err := store.CreateRoleWorkflow(t.Context(), roleOwner, "same-request", draft, origin)
	if err != nil || created.ID == firstID {
		t.Fatal(created, err)
	}
	replayed, err := store.CreateRoleWorkflow(t.Context(), roleOwner, "same-request", draft, origin)
	if err != nil || replayed.ID != created.ID || *replayed.RoleOrigin != origin {
		t.Fatal(replayed, err)
	}
	draft.Title = "Renamed"
	if _, err := store.CreateRoleWorkflow(t.Context(), roleOwner, "same-request", draft, origin); err != automation.ErrConflict {
		t.Fatal("changed request must conflict", err)
	}
	if saved, err := store.Save(t.Context(), roleOwner, created.ID, created.Revision, draft); err != nil || *saved.RoleOrigin != origin {
		t.Fatal(saved, err)
	}
	for scope, want := range map[string]int{firstProject: 1, secondProject: 0} {
		response := call(http.MethodGet, "/role-workflows", "", scope)
		var envelope struct {
			Data []automation.RoleWorkflowSummary `json:"data"`
		}
		if response.Code != http.StatusOK || json.Unmarshal(response.Body.Bytes(), &envelope) != nil || len(envelope.Data) != want || want == 1 && envelope.Data[0] != (automation.RoleWorkflowSummary{ID: created.ID, RoleID: origin.RoleID, Title: draft.Title}) {
			t.Fatalf("unexpected role listing: %s", response.Body.String())
		}
	}
	if response := call(http.MethodGet, "/role-workflows", ""); response.Code != http.StatusNotFound {
		t.Fatal(response.Body.String())
	}
	if response := call(http.MethodPost, "/workflows/"+created.ID+"/archive", `{"revision":2}`, firstProject); response.Code != http.StatusOK {
		t.Fatal(response.Body.String())
	}
	if rows, err := store.ListRoleWorkflows(t.Context(), roleOwner); err != nil || len(rows) != 0 {
		t.Fatal("archived role workflow remains visible", rows, err)
	}
	wrongExtensionScope := httptest.NewRequest(http.MethodGet, automationAPI+"/workflows/"+firstID+"/extensions/tools", nil)
	wrongExtensionScope.Header.Set("Origin", envOriginWithChannel("project-automation"))
	wrongExtensionScope.Header.Set(projectScopeHeader, secondProject)
	wrongExtensionResponse := httptest.NewRecorder()
	if !server.handleExtensionAPI(wrongExtensionResponse, wrongExtensionScope) || wrongExtensionResponse.Code != http.StatusNotFound {
		t.Fatalf("cross-scope workflow extensions: %d %s", wrongExtensionResponse.Code, wrongExtensionResponse.Body.String())
	}
	duplicateScope := call(http.MethodGet, "/workflows", "", firstProject, secondProject)
	if duplicateScope.Code != http.StatusBadRequest {
		t.Fatalf("duplicate Project scope: %d %s", duplicateScope.Code, duplicateScope.Body.String())
	}
	if _, err := projectStore.Apply(t.Context(), owner, firstProject, "archive", "", projects.Change{RequestID: uuid.NewString(), Revision: 1}); err != nil {
		t.Fatal(err)
	}
	firstWorkflow, err := store.Get(t.Context(), automation.Owner{User: owner.User, Environment: owner.Environment, Namespace: owner.Namespace, ProjectID: firstProject}, firstID)
	if err != nil {
		t.Fatal(err)
	}
	publication, err := store.Publish(t.Context(), automation.Owner{User: owner.User, Environment: owner.Environment, Namespace: owner.Namespace, ProjectID: firstProject}, firstID, firstWorkflow.Revision,
		automation.Grant{Model: "openai/test", Enabled: true, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: "namespace", App: "app", Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	archivedRun, err := store.CreateRun(t.Context(), automation.Owner{User: owner.User, Environment: owner.Environment, Namespace: owner.Namespace, ProjectID: firstProject}, firstID, "existing-run", publication.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	stopExisting := call(http.MethodPost, "/runs/"+archivedRun.ID+"/cancel", `{}`, firstProject)
	if stopExisting.Code != http.StatusOK {
		t.Fatalf("archived Project could not stop existing Automation: %d %s", stopExisting.Code, stopExisting.Body.String())
	}
	archivedRead := call(http.MethodGet, "/workflows/"+firstID, "", firstProject)
	if archivedRead.Code != http.StatusOK {
		t.Fatalf("archived workflow read: %d %s", archivedRead.Code, archivedRead.Body.String())
	}
	archivedCreate := call(http.MethodPost, "/workflows", `{"request_id":"after-archive","definition":{"format":2,"title":"Blocked","goal":"Block admission","nodes":[],"max_concurrent":1,"timeout_seconds":60}}`, firstProject)
	if archivedCreate.Code != http.StatusConflict {
		t.Fatalf("archived Project admitted a workflow: %d %s", archivedCreate.Code, archivedCreate.Body.String())
	}
}
