package projects

import (
	"bytes"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectManagerSurvivesReplayAndRename(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = store.Close() }()
	owner := session.PersonalDataOwner{User: "person", Environment: "local", Namespace: "account"}
	create := Change{Name: "Atlas", RequestID: uuid.NewString()}
	id, err := store.Apply(ctx, owner, "", "create", "", create)
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, id)
	if err != nil || len(workspace.Roles) != 1 || workspace.Project.Revision != 1 {
		t.Fatalf("missing built-in manager: %+v %v", workspace, err)
	}
	manager := workspace.Roles[0]
	if !manager.Manager || manager.Disabled || manager.Soul == "" {
		t.Fatal(manager)
	}
	if _, err = store.Apply(ctx, owner, id, "roles", manager.ID, Change{RequestID: uuid.NewString(), Revision: 1, Name: "Manager", Soul: "Keep", Disabled: new(true)}); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, id, "roles", "", Change{RequestID: uuid.NewString(), Revision: 1, Name: manager.Name, Soul: manager.Soul}); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, id, "roles", manager.ID, Change{RequestID: uuid.NewString(), Revision: 2, Name: "Coordinator", Soul: "Track milestones."}); err != nil {
		t.Fatal(err)
	}
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if replay, err := store.Apply(ctx, owner, "", "create", "", create); err != nil || replay != id {
		t.Fatal(replay, err)
	}
	workspace, err = store.Workspace(ctx, owner, id)
	if err != nil || len(workspace.Roles) != 2 || workspace.Roles[0].ID != manager.ID || workspace.Roles[0].Version != 2 || !workspace.Roles[0].Manager || workspace.Roles[1].Manager {
		t.Fatal(workspace, err)
	}
}

func TestProjectTemplateRolesStartWithOnlyRediWorker(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "templates.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = store.Close() }()
	owner := session.PersonalDataOwner{User: "person", Environment: "local", Namespace: "account"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	avatars := RoleIcons()
	for number := 1; number <= 100; number++ {
		avatars = append(avatars, fmt.Sprintf("portrait-%03d", number))
	}
	for number := 1; number <= 20; number++ {
		avatars = append(avatars, fmt.Sprintf("animal-%02d", number), fmt.Sprintf("object-%02d", number))
	}
	for _, avatar := range avatars {
		avatars = append(avatars, "pixel-"+avatar)
	}
	avatars = append(avatars, "pixel-default", "iris", "bloom", "aster", "poppy", "daisy", "cosmos", "lotus")
	for index, avatar := range avatars {
		change := Change{RequestID: uuid.NewString(), Revision: int64(index + 1), Name: avatar, Avatar: &avatar, Soul: "Review evidence for " + avatar}
		for range 2 {
			if _, err := store.Apply(ctx, owner, project, "roles", "", change); err != nil {
				t.Fatal(avatar, err)
			}
		}
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil || len(workspace.Roles) != len(avatars)+1 || !workspace.Roles[0].Manager {
		t.Fatal(workspace, err)
	}
	for _, role := range workspace.Roles[1:] {
		if role.Manager || role.Disabled || role.Version != 1 || role.Avatar != role.Name || role.Soul != "Review evidence for "+role.Name || len(role.WorkerAgents) != 1 || role.WorkerAgents[0] != NativeWorker || len(role.Skills)+len(role.MCPConnections)+len(role.AgentPlugins) != 0 {
			t.Fatal(role)
		}
	}
}

func TestRoleGreetingMigratesWithoutChangingPinnedInstructions(t *testing.T) {
	ctx := t.Context()
	file := filepath.Join(t.TempDir(), "greeting.sqlite")
	store, err := Open(file)
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{User: "person", Environment: "local", Namespace: "account"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Design", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	change := Change{Name: "Designer", Soul: "Private instructions", Revision: 1, RequestID: uuid.NewString()}
	role := CreatedRoleID(project, change.RequestID)
	if _, err := store.Apply(ctx, owner, project, "roles", "", change); err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec("DROP TABLE project_questions; DROP TABLE project_role_models; DROP TABLE project_role_greetings; PRAGMA user_version=27"); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(file)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	check := func(want string) {
		t.Helper()
		workspace, err := store.Workspace(ctx, owner, project)
		if err != nil || len(workspace.Roles) != 2 || workspace.Roles[1].ID != role || workspace.Roles[1].Greeting != want || workspace.Roles[0].Greeting != "" {
			t.Fatalf("workspace: %+v, %v", workspace, err)
		}
		pinned, err := store.RoleVersion(ctx, owner, project, role, 1)
		if err != nil || pinned.Soul != change.Soul || pinned.Greeting != "" || workspace.Roles[1].Version != 1 {
			t.Fatalf("role: %+v, %v", pinned, err)
		}
	}
	check("")
	change.Revision = 2
	for _, text := range []string{"first\nsecond", strings.Repeat("a", 241)} {
		change.RequestID, change.Greeting = uuid.NewString(), &text
		if _, err := store.Apply(ctx, owner, project, "roles", role, change); !errors.Is(err, ErrInvalid) {
			t.Fatal(err)
		}
	}
	for _, text := range []string{"  What should we design?  ", ""} {
		change.RequestID, change.Greeting = uuid.NewString(), &text
		for range 2 {
			if _, err := store.Apply(ctx, owner, project, "roles", role, change); err != nil {
				t.Fatal(err)
			}
		}
		check(strings.TrimSpace(text))
		change.Revision++
	}
}

func TestProjectAvatarOnlyKeepsThePinnedRole(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "avatars.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{User: "person", Environment: "local", Namespace: "account"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	manager := workspace.Roles[0]
	change := Change{Name: manager.Name, Soul: manager.Soul, Revision: 1, RequestID: uuid.NewString()}
	for _, invalid := range []string{"manager", "portrait-000", "portrait-101", "portrait-1", "portrait-001x", "https://example.org/a.svg", "../portrait-001", "animal-00", "animal-21", "object-1", "pixel-", "pixel-object-21", "pixel-pixel-mobile", "pixel-iris", "pixel-manager", "default"} {
		change.Avatar = &invalid
		if _, err := store.Apply(ctx, owner, project, "roles", manager.ID, change); !errors.Is(err, ErrInvalid) {
			t.Fatalf("%q: %v", invalid, err)
		}
	}
	for _, avatar := range []string{"portrait-100", "portrait-001", "animal-02", "pixel-animal-02", "pixel-object-20", "pixel-default", "clay-default", ""} {
		change.Avatar = &avatar
		change.RequestID = uuid.NewString()
		for range 2 {
			if _, err := store.Apply(ctx, owner, project, "roles", manager.ID, change); err != nil {
				t.Fatal(err)
			}
		}
		change.Revision++
		workspace, err := store.Workspace(ctx, owner, project)
		if err != nil || workspace.Project.Revision != change.Revision || workspace.Roles[0].Version != manager.Version || workspace.Roles[0].Avatar != avatar {
			t.Fatalf("avatar update: %+v, %v", workspace, err)
		}
		pinned, err := store.RoleVersion(ctx, owner, project, manager.ID, manager.Version)
		if err != nil || pinned.Avatar != avatar || !pinned.Manager || pinned.Soul != manager.Soul || len(pinned.WorkerAgents) != len(manager.WorkerAgents) {
			t.Fatalf("pinned role: %+v, %v", pinned, err)
		}
	}
}

func TestWorkspaceLifecycle(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	owner := session.PersonalDataOwner{User: "person", Environment: "local", Namespace: "account"}
	create := Change{Name: "Atlas", RequestID: uuid.NewString()}
	id, err := store.Apply(ctx, owner, "", "create", "", create)
	if err != nil {
		t.Fatal(err)
	}
	if replay, err := store.Apply(ctx, owner, "", "create", "", create); replay != id || err != nil {
		t.Fatalf("replay: %q %v", replay, err)
	}
	create.Name = "Other"
	if _, err = store.Apply(ctx, owner, "", "create", "", create); !errors.Is(err, ErrConflict) {
		t.Fatalf("reused request: %v", err)
	}
	apply := func(action, object string, change Change) {
		t.Helper()
		change.RequestID = uuid.NewString()
		if _, err := store.Apply(ctx, owner, id, action, object, change); err != nil {
			t.Fatal(err)
		}
	}
	read := func() Workspace {
		t.Helper()
		ws, err := store.Workspace(ctx, owner, id)
		if err != nil {
			t.Fatal(err)
		}
		return ws
	}
	apply("roles", "", Change{Revision: 1, Name: "Architect", Soul: "Review interfaces.", Skills: []string{"user:/skills/architecture"}, MCPConnections: []MCPConnectionRef{{ID: "docs", Revision: 2}}, AgentPlugins: []AgentPluginRef{{ID: "review-plugin", Revision: 3}}, WorkerAgents: []string{"codex"}})
	roleID := read().Roles[1].ID
	apply("roles", roleID, Change{Revision: 2, Name: "Architect", Soul: "Review protocols."})
	apply("repositories", "", Change{Revision: 3, Name: "Mobile", Path: "/code/mobile"})
	apply("repositories", "", Change{Revision: 4, Name: "Server", Path: "/code/server"})
	ws := read()
	if len(ws.Roles) != 2 || ws.Roles[1].Version != 2 || len(ws.Roles[1].Skills) != 1 || len(ws.Roles[1].MCPConnections) != 1 || ws.Roles[1].MCPConnections[0].Revision != 2 || len(ws.Roles[1].AgentPlugins) != 1 || len(ws.Roles[1].WorkerAgents) != 1 || ws.Roles[1].WorkerAgents[0] != "codex" || len(ws.Repositories) != 2 || ws.Project.Revision != 5 {
		t.Fatalf("workspace: %+v", ws)
	}
	var oldSoul string
	if err := store.db.QueryRow(`SELECT soul FROM project_role_versions WHERE project_id=? AND id=? AND version=1`, id, roleID).Scan(&oldSoul); err != nil || oldSoul != "Review interfaces." {
		t.Fatalf("role history: %s %v", oldSoul, err)
	}
	var oldSkills, oldConnections, oldPlugins, oldWorkers string
	if err := store.db.QueryRow(`SELECT skills,mcp_connections,agent_plugins,worker_agents FROM project_role_extensions WHERE project_id=? AND role_id=? AND version=1`, id, roleID).Scan(&oldSkills, &oldConnections, &oldPlugins, &oldWorkers); err != nil || oldSkills != `["user:/skills/architecture"]` || oldConnections != `[{"id":"docs","revision":2}]` || oldPlugins != `[{"id":"review-plugin","revision":3}]` || oldWorkers != `["codex"]` {
		t.Fatalf("role extension history: skills=%s mcp=%s plugins=%s workers=%s err=%v", oldSkills, oldConnections, oldPlugins, oldWorkers, err)
	}
	for _, other := range []session.PersonalDataOwner{{User: "other", Environment: owner.Environment, Namespace: owner.Namespace}, {User: owner.User, Environment: "other", Namespace: owner.Namespace}, {User: owner.User, Environment: owner.Environment, Namespace: "other"}} {
		if list, err := store.List(ctx, other); err != nil || len(list) != 0 {
			t.Fatalf("foreign list: %+v %v", list, err)
		}
		if _, err := store.Workspace(ctx, other, id); !errors.Is(err, ErrMissing) {
			t.Fatalf("foreign read: %v", err)
		}
		if _, err := store.Apply(ctx, other, id, "archive", "", Change{RequestID: uuid.NewString(), Revision: 5}); !errors.Is(err, ErrMissing) {
			t.Fatalf("foreign archive: %v", err)
		}
	}
	second, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Other"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, second, "roles", roleID, Change{RequestID: uuid.NewString(), Revision: 1, Name: "X", Soul: "X"}); !errors.Is(err, ErrMissing) {
		t.Fatalf("cross-project role: %v", err)
	}
	var group sync.WaitGroup
	outcomes := make(chan error, 2)
	for range 2 {
		group.Go(func() {
			_, err := store.Apply(ctx, owner, id, "edit", "", Change{RequestID: uuid.NewString(), Revision: 5, Name: "Renamed"})
			outcomes <- err
		})
	}
	group.Wait()
	close(outcomes)
	conflicts := 0
	for err := range outcomes {
		if errors.Is(err, ErrConflict) {
			conflicts++
		} else if err != nil {
			t.Fatal(err)
		}
	}
	if conflicts != 1 {
		t.Fatalf("concurrent conflicts: %d", conflicts)
	}
	apply("archive", "", Change{Revision: 6})
	if _, err := store.Apply(ctx, owner, id, "repositories", "", Change{RequestID: uuid.NewString(), Revision: 7, Name: "deny", Path: "/tmp"}); !errors.Is(err, ErrArchived) {
		t.Fatalf("archived write: %v", err)
	}
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if !read().Project.Archived {
		t.Fatal("archive lost on reopen")
	}
	apply("restore", "", Change{Revision: 7})
	if read().Project.Archived {
		t.Fatal("restore failed")
	}
}

func TestProjectAppBindingsAreSharedReferencesAndQueryableFromEitherSide(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "owner"}
	create := func(name string) string {
		t.Helper()
		id, err := store.Apply(ctx, owner, "", "create", "", Change{Name: name, RequestID: uuid.NewString()})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	first, second := create("Atlas"), create("Borealis")
	instanceID := "installed.plugin-instance_01"
	bind := func(projectID string) {
		t.Helper()
		if _, err := store.Apply(ctx, owner, projectID, "apps", "", Change{RequestID: uuid.NewString(), Revision: 1, PluginInstanceID: instanceID}); err != nil {
			t.Fatal(err)
		}
	}
	bind(first)
	bind(second)
	for _, projectID := range []string{first, second} {
		apps, err := store.ProjectApps(ctx, owner, projectID)
		if err != nil || len(apps) != 1 || apps[0].PluginInstanceID != instanceID {
			t.Fatalf("Project Apps for %s = %+v, %v", projectID, apps, err)
		}
		workspace, err := store.Workspace(ctx, owner, projectID)
		if err != nil || len(workspace.Apps) != 1 || workspace.Apps[0].PluginInstanceID != instanceID {
			t.Fatalf("workspace Apps for %s = %+v, %v", projectID, workspace.Apps, err)
		}
	}
	projectsForApp, err := store.ProjectsForApp(ctx, owner, instanceID)
	if err != nil || len(projectsForApp) != 2 || projectsForApp[0].ID == projectsForApp[1].ID {
		t.Fatalf("reverse app lookup = %+v, %v", projectsForApp, err)
	}
	foreign := session.PersonalDataOwner{Namespace: owner.Namespace, Environment: owner.Environment, User: "other"}
	if projectsForApp, err = store.ProjectsForApp(ctx, foreign, instanceID); err != nil || len(projectsForApp) != 0 {
		t.Fatalf("foreign reverse app lookup = %+v, %v", projectsForApp, err)
	}
	if _, err := store.Apply(ctx, owner, first, "apps", "", Change{RequestID: uuid.NewString(), Revision: 2, PluginInstanceID: instanceID}); !errors.Is(err, ErrConflict) {
		t.Fatalf("duplicate binding = %v", err)
	}
	if _, err := store.Apply(ctx, owner, first, "app-remove", instanceID, Change{RequestID: uuid.NewString(), Revision: 2}); err != nil {
		t.Fatalf("remove binding = %v", err)
	}
	projectsForApp, err = store.ProjectsForApp(ctx, owner, instanceID)
	if err != nil || len(projectsForApp) != 1 || projectsForApp[0].ID != second {
		t.Fatalf("reverse lookup after one removal = %+v, %v", projectsForApp, err)
	}
	if _, err := store.Apply(ctx, owner, second, "app-remove", instanceID, Change{RequestID: uuid.NewString(), Revision: 2}); err != nil {
		t.Fatalf("remove final binding = %v", err)
	}
	projectsForApp, err = store.ProjectsForApp(ctx, owner, instanceID)
	if err != nil || len(projectsForApp) != 0 {
		t.Fatalf("app instance was not unbound everywhere: %+v, %v", projectsForApp, err)
	}
	if _, err := store.Apply(ctx, owner, first, "apps", "", Change{RequestID: uuid.NewString(), Revision: 3, PluginInstanceID: "../outside"}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("unsafe app instance ID = %v", err)
	}
}

func TestProjectResourceBindingsAreSharedAndQueryableFromEitherSide(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "owner"}
	create := func(name string) string {
		t.Helper()
		id, err := store.Apply(ctx, owner, "", "create", "", Change{Name: name, RequestID: uuid.NewString()})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	first, second := create("Atlas"), create("Borealis")
	bind := func(projectID string) {
		t.Helper()
		if _, err := store.Apply(ctx, owner, projectID, "resources", "", Change{RequestID: uuid.NewString(), Revision: 1, ResourceOwner: "managed_web_service", ResourceID: "mws_service-01"}); err != nil {
			t.Fatal(err)
		}
	}
	bind(first)
	bind(second)
	for _, projectID := range []string{first, second} {
		workspace, err := store.Workspace(ctx, owner, projectID)
		if err != nil || len(workspace.Resources) != 1 || workspace.Resources[0].ID != "mws_service-01" || workspace.Project.Revision != 2 {
			t.Fatalf("Project resources for %s = %+v, %v", projectID, workspace.Resources, err)
		}
	}
	linked, err := store.ProjectsForResource(ctx, owner, "managed_web_service", "mws_service-01")
	if err != nil || len(linked) != 2 {
		t.Fatalf("reverse resource lookup = %+v, %v", linked, err)
	}
	foreign := session.PersonalDataOwner{Namespace: owner.Namespace, Environment: owner.Environment, User: "other"}
	if linked, err = store.ProjectsForResource(ctx, foreign, "managed_web_service", "mws_service-01"); err != nil || len(linked) != 0 {
		t.Fatalf("foreign resource lookup = %+v, %v", linked, err)
	}
	if _, err := store.Apply(ctx, owner, first, "resource-remove", "", Change{RequestID: uuid.NewString(), Revision: 2, ResourceOwner: "managed_web_service", ResourceID: "mws_service-01"}); err != nil {
		t.Fatalf("remove resource relation = %v", err)
	}
	linked, err = store.ProjectsForResource(ctx, owner, "managed_web_service", "mws_service-01")
	if err != nil || len(linked) != 1 || linked[0].ID != second {
		t.Fatalf("reverse lookup after unlink = %+v, %v", linked, err)
	}
	if _, err := store.Apply(ctx, owner, second, "resource-remove", "", Change{RequestID: uuid.NewString(), Revision: 2, ResourceOwner: "managed_web_service", ResourceID: "mws_service-01"}); err != nil {
		t.Fatalf("remove final resource relation = %v", err)
	}
	if linked, err = store.ProjectsForResource(ctx, owner, "managed_web_service", "mws_service-01"); err != nil || len(linked) != 0 {
		t.Fatalf("resource remained bound = %+v, %v", linked, err)
	}
	if _, err := store.Apply(ctx, owner, second, "resources", "", Change{RequestID: uuid.NewString(), Revision: 3, ResourceOwner: "../outside", ResourceID: "x"}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("invalid resource owner = %v", err)
	}
}

func TestProjectStoreMigratesV1WithoutChangingExistingRecords(t *testing.T) {
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	legacy, err := sqliteutil.Open(path, sqliteutil.Spec{
		Kind: "projects", MinimumVersion: 1, CurrentVersion: 1,
		Pragmas: []string{"PRAGMA foreign_keys=ON", "PRAGMA journal_mode=WAL", "PRAGMA busy_timeout=3000"},
		Initialize: func(tx *sql.Tx) error {
			for _, table := range []string{"projects", "project_role_versions", "project_repositories", "project_threads", "project_thread_intents", "project_receipts", "project_materials"} {
				if _, err := tx.Exec(schemaV1[table]); err != nil {
					return err
				}
			}
			return nil
		}, Verify: func(tx *sql.Tx) error { return verifyVersion(tx, 1) },
	})
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "owner"}
	id := uuid.NewString()
	if _, err := legacy.Exec(`INSERT INTO projects VALUES (?,?,?,?,'Retained','',0,1,1)`, id, owner.Namespace, owner.Environment, owner.User); err != nil {
		t.Fatal(err)
	}
	if _, err := legacy.Exec(`INSERT INTO project_role_versions(project_id,id,version,name,soul) VALUES(?,?,1,'Architect','Old role')`, id, uuid.NewString()); err != nil {
		t.Fatal(err)
	}
	if _, err := legacy.Exec(`UPDATE projects SET revision=2 WHERE id=?`, id); err != nil {
		t.Fatal(err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	workspace, err := store.Workspace(t.Context(), owner, id)
	if err != nil || workspace.Project.Name != "Retained" || workspace.Project.Revision != 2 || workspace.Apps == nil || len(workspace.Roles) != 2 || !workspace.Roles[0].Manager || workspace.Roles[1].Manager || workspace.Roles[1].Skills == nil || workspace.Roles[1].MCPConnections == nil || workspace.Roles[1].AgentPlugins == nil || len(workspace.Roles[1].WorkerAgents) != 1 || workspace.Roles[1].WorkerAgents[0] != NativeWorker {
		t.Fatalf("migrated workspace = %+v, %v", workspace, err)
	}
	var version int
	if err := store.db.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil || version != 30 {
		t.Fatalf("database version = %d, %v", version, err)
	}
}

func TestProjectSourcesMigrationPreservesExistingProjectAndReceipts(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "owner"}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	create := Change{RequestID: uuid.NewString(), Name: "Studio"}
	id, err := store.Apply(ctx, owner, "", "create", "", create)
	if err != nil {
		t.Fatal(err)
	}
	note := Change{RequestID: uuid.NewString(), Revision: 1, Name: "Notes", Material: &MaterialInput{Kind: "document", Text: "First request"}}
	if _, err := store.Apply(ctx, owner, id, "materials", "", note); err != nil {
		t.Fatal(err)
	}
	before, err := store.Workspace(ctx, owner, id)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec(dropChannelLinks + `DROP TABLE project_extensions; DROP TABLE project_resource_guides; DROP TABLE project_connections; DROP TABLE project_sources; DROP TABLE project_cloud_resources; PRAGMA user_version=9`); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if existing, err := store.Apply(ctx, owner, "", "create", "", create); err != nil || existing != id {
		t.Fatal("creation receipt not preserved", err)
	}
	if _, err := store.Apply(ctx, owner, id, "materials", "", note); err != nil {
		t.Fatal(err)
	}
	after, err := store.Workspace(ctx, owner, id)
	if err != nil || after.Project != before.Project || len(after.Roles) != 1 || after.Roles[0].ID != before.Roles[0].ID || len(after.Materials) != 1 || after.Materials[0] != before.Materials[0] || len(after.Remotes)+len(after.Cloud) != 0 {
		t.Fatal("migration changed a project or duplicated a write", err)
	}
	remote := Change{RequestID: uuid.NewString(), Revision: after.Project.Revision, Name: "Remote", RemoteURL: "https://example.org/studio/app"}
	for range 2 {
		if _, err := store.Apply(ctx, owner, id, "remotes", "", remote); err != nil {
			t.Fatal(err)
		}
	}
	after, err = store.Workspace(ctx, owner, id)
	if err != nil || len(after.Remotes) != 1 || after.Project.Revision != before.Project.Revision+1 {
		t.Fatal("remote write did not converge", err)
	}
}

func TestRejectUnknownSchemaUnchanged(t *testing.T) {
	for _, alter := range []string{"PRAGMA user_version=900", "CREATE TRIGGER unexpected AFTER UPDATE ON projects BEGIN SELECT 1; END", "DROP TABLE project_repositories"} {
		t.Run(alter, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "projects.sqlite")
			store, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = store.db.Exec(alter); err != nil {
				t.Fatal(err)
			}
			if err = store.Close(); err != nil {
				t.Fatal(err)
			}
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if reopened, err := Open(path); err == nil {
				reopened.Close()
				t.Fatal("unexpected schema accepted")
			}
			after, err := os.ReadFile(path)
			if err != nil || !bytes.Equal(before, after) {
				t.Fatal("unsupported database modified")
			}
		})
	}
}

func TestThreadAssignmentsSupportsGlobalSidebarLookahead(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{User: "person", Environment: "local", Namespace: "account"}
	projectID, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Atlas"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, projectID, "roles", "", Change{RequestID: uuid.NewString(), Revision: 1, Name: "Architect", Soul: "Review interfaces."}); err != nil {
		t.Fatal(err)
	}
	var roleID string
	if err := store.db.QueryRowContext(ctx, `SELECT id FROM project_role_versions WHERE project_id=?`, projectID).Scan(&roleID); err != nil {
		t.Fatal(err)
	}
	bindTestThread(t, ctx, store, owner, projectID, roleID, 1, "project-thread")
	threadIDs := make([]string, 201)
	for index := range threadIDs {
		threadIDs[index] = fmt.Sprintf("environment-thread-%d", index)
	}
	threadIDs[len(threadIDs)-1] = "project-thread"
	assignments, err := store.ThreadAssignments(ctx, threadIDs)
	if err != nil || len(assignments) != 1 || assignments["project-thread"].ProjectID != projectID {
		t.Fatalf("lookahead assignments = %+v, %v", assignments, err)
	}
	threadIDs = make([]string, maxThreadAssignmentBatch+1)
	if _, err := store.ThreadAssignments(ctx, threadIDs); !errors.Is(err, ErrInvalid) {
		t.Fatalf("oversized assignment batch = %v", err)
	}
}
