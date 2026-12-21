package projects

import (
	"path/filepath"
	"slices"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestHistoricalRoleExtensionsOnlyNarrow(t *testing.T) {
	ctx := t.Context()
	owner := session.PersonalDataOwner{Namespace: "team", Environment: "env", User: "owner"}
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	project, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Studio"})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := workspace.Roles[0].ID
	for revision, skill := range []string{"first", "second"} {
		version := int64(revision + 1)
		if _, err := store.Apply(ctx, owner, project, "roles", role, Change{RequestID: uuid.NewString(), Revision: version, Name: "Manager", Soul: "Coordinate", Skills: []string{"user:/keep", "user:/" + skill}, MCPConnections: []MCPConnectionRef{{ID: "docs", Revision: version}}, AgentPlugins: []AgentPluginRef{{ID: "notes", Revision: version}}}); err != nil {
			t.Fatal(err)
		}
		bindTestThread(t, ctx, store, owner, project, role, version+1, skill)
	}
	binding, found, err := store.Thread(ctx, owner, "first")
	if err != nil || !found || !slices.Equal(binding.RoleSkills, []string{"user:/keep"}) || len(binding.RoleMCP)+len(binding.RolePlugins) != 0 {
		t.Fatalf("stale grants: %+v %v", binding, err)
	}
	original, err := store.RoleVersion(ctx, owner, project, role, 2)
	if err != nil || len(original.Skills) != 2 || len(original.MCPConnections) != 1 || len(original.AgentPlugins) != 1 {
		t.Fatal(original, err)
	}
}

func TestProjectExtensionsAndGuides(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	owner := session.PersonalDataOwner{Namespace: "team", Environment: "env", User: "user"}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	apply := func(id, action string, change Change) string {
		t.Helper()
		change.RequestID = uuid.NewString()
		result, err := store.Apply(ctx, owner, id, action, "", change)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	first := apply("", "create", Change{Name: "Studio"})
	second := apply("", "create", Change{Name: "Other"})
	apply(first, "roles", Change{Revision: 1, Name: "Editor", Soul: "Review", Skills: []string{"user:/review"}, MCPConnections: []MCPConnectionRef{{ID: "docs", Revision: 2}}})
	workspace, err := store.Workspace(ctx, owner, first)
	if err != nil {
		t.Fatal(err)
	}
	bindTestThread(t, ctx, store, owner, first, workspace.Roles[0].ID, 1, "manager")
	bindTestThread(t, ctx, store, owner, first, workspace.Roles[1].ID, 1, "editor")
	if _, err = store.db.Exec(dropChannelLinks + `DROP TABLE project_extensions; DROP TABLE project_resource_guides; PRAGMA user_version=11`); err != nil {
		t.Fatal(err)
	}
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	apply(first, "extensions", Change{Revision: 2, Skills: []string{"user:/review", "user:/plan"}, MCPConnections: []MCPConnectionRef{{ID: "docs", Revision: 3}}, AgentPlugins: []AgentPluginRef{{ID: "notes", Revision: 1}}})
	for _, thread := range []string{"manager", "editor"} {
		binding, found, err := store.Thread(ctx, owner, thread)
		if err != nil || !found || len(binding.RoleSkills) != 2 || len(binding.RolePlugins) != 1 || len(binding.RoleMCP) != 1 || binding.RoleVersion != 1 || (binding.RoleMCP[0].Revision == 3) != binding.Manager {
			t.Fatal(binding, err)
		}
	}
	for _, invalid := range []Change{{WorkerAgents: []string{"codex"}}, {Skills: []string{"bad"}}, {MCPConnections: []MCPConnectionRef{{ID: "docs"}}}, {}} {
		invalid.RequestID, invalid.Revision = uuid.NewString(), 3
		if _, err := store.Apply(ctx, owner, first, "extensions", "", invalid); err != ErrInvalid {
			t.Fatal(err)
		}
	}
	clear := Change{RequestID: uuid.NewString(), Revision: 3, Skills: []string{}}
	for range 2 {
		if _, err := store.Apply(ctx, owner, first, "extensions", "", clear); err != nil {
			t.Fatal(err)
		}
	}
	clear.Skills, clear.AgentPlugins = nil, []AgentPluginRef{}
	if _, err := store.Apply(ctx, owner, first, "extensions", "", clear); err != ErrConflict {
		t.Fatal(err)
	}
	binding, _, err := store.Thread(ctx, owner, "editor")
	if err != nil || !slices.Equal(binding.RoleSkills, []string{"user:/review"}) || len(binding.RolePlugins) != 1 {
		t.Fatal(binding, err)
	}
	apply(first, "cloud", Change{Name: "Build queue", Revision: 4, Cloud: &CloudInput{Kind: "other", Guide: "Use the release dashboard."}})
	guides, err := store.ResourceGuides(ctx, owner, first, 0)
	if err != nil || len(guides) != 1 || guides[0].Guide != "Use the release dashboard." {
		t.Fatal(guides, err)
	}
	other, err := store.Workspace(ctx, owner, second)
	if err != nil || len(other.Extensions.AgentPlugins) != 0 {
		t.Fatal(err)
	}
	verifyEmpty := func(id string) {
		if items, err := store.ResourceGuides(ctx, owner, id, 0); err != nil || len(items) != 0 {
			t.Fatal(items, err)
		}
	}
	verifyEmpty(second)
	apply(first, "resource-remove", Change{Revision: 5, ResourceOwner: "cloud", ResourceID: guides[0].ID})
	verifyEmpty(first)
}
