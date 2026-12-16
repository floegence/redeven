package appserver

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectSourcesRoundTrip(t *testing.T) {
	home := t.TempDir()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "owner", CanRead: true, CanWrite: true}
	server, origin := newFSFileTestServer(t, home, meta, nil)
	defer server.Close()
	server.projects = store
	owner := meta.PersonalOwner()
	create := func(name string) string {
		id, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: name})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	first, second := create("First"), create("Second")
	read := func(id string) projects.Workspace {
		var workspace projects.Workspace
		response := performFSAPIRequest(server, http.MethodGet, projectPath+"/"+id, origin, "")
		if err := json.Unmarshal(decodeFSAPIEnvelope(t, response).Data, &workspace); err != nil {
			t.Fatal(err)
		}
		return workspace
	}
	change := func(id, route, method string, fields projects.Change, status int) {
		t.Helper()
		fields.RequestID, fields.Revision = uuid.NewString(), read(id).Project.Revision
		body, err := json.Marshal(fields)
		if err != nil {
			t.Fatal(err)
		}
		response := performFSAPIRequest(server, method, projectPath+"/"+id+"/"+route, origin, string(body))
		if response.Code != status {
			t.Fatalf("%s %s: %d, want %d: %s", method, route, response.Code, status, response.Body)
		}
	}
	for _, invalid := range []string{"file:///tmp/repo", "https://user@example.org/org/repo", "https://example.org/org/repo?key=example", "javascript:alert(1)"} {
		change(first, "remotes", "POST", projects.Change{Name: "Demo", RemoteURL: invalid}, 400)
	}
	change(first, "remotes", "POST", projects.Change{Name: "Demo", RemoteURL: "https://example.org/org/repo.git"}, 200)
	file := filepath.Join(home, "design.md")
	if err := os.WriteFile(file, []byte("Design"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, item := range []struct {
		kind, path string
		status     int
	}{{"file", home, 403}, {"directory", file, 403}, {"directory", t.TempDir(), 403}, {"file", file, 200}, {"directory", home, 200}} {
		change(first, "materials", "POST", projects.Change{Name: "Design", Material: &projects.MaterialInput{Kind: item.kind, Path: item.path}}, item.status)
	}
	workspace := read(first)
	if len(workspace.Repositories) != 0 || len(workspace.Remotes) != 1 || len(workspace.Materials) != 2 || len(read(second).Materials) != 0 {
		t.Fatal("sources crossed scope or became working directories")
	}
	change(first, "remotes/"+workspace.Remotes[0].ID, "DELETE", projects.Change{}, 200)
	for _, item := range workspace.Materials {
		change(first, "materials/"+item.ID, "DELETE", projects.Change{}, 200)
	}
	if data, err := os.ReadFile(file); err != nil || string(data) != "Design" {
		t.Fatal("link removal changed source file")
	}
	cloud := projects.Change{Name: "Production", Cloud: &projects.CloudInput{Kind: "database", Provider: "Example", Region: "west", Console: "https://example.org/console"}}
	change(first, "cloud", "POST", cloud, 200)
	resource := read(second).Cloud[0]
	link := projects.Change{ResourceOwner: "cloud", ResourceID: resource.ID}
	change(second, "resources", "POST", link, 200)
	cloud.Name, cloud.Cloud.Revision = "Primary", resource.Revision
	change(second, "cloud/"+resource.ID, "PATCH", cloud, 200)
	change(first, "cloud/"+resource.ID, "PATCH", cloud, 409)
	if read(first).Cloud[0].Name != "Primary" {
		t.Fatal("shared resource not updated")
	}
	refs, err := store.ProjectsForResource(t.Context(), owner, "cloud", resource.ID)
	if err != nil || len(refs) != 2 {
		t.Fatal("missing resource links", err)
	}
	other := owner
	other.User = "other"
	foreign, err := store.Apply(t.Context(), other, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Private"})
	if err != nil {
		t.Fatal(err)
	}
	link.RequestID, link.Revision = uuid.NewString(), 1
	if _, err := store.Apply(t.Context(), other, foreign, "resources", "", link); err != projects.ErrMissing {
		t.Fatal("foreign resource linked", err)
	}
	change(second, "resources", "DELETE", link, 200)
	if len(read(second).Resources) != 0 || len(read(first).Resources) != 1 {
		t.Fatal("unlink affected another project")
	}
}
