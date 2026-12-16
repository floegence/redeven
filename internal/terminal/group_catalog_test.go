package terminal

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
	_ "modernc.org/sqlite"
)

func TestTerminalGroupNamingRPCCompatibility(t *testing.T) {
	installTestGroupAgents(t, "pi", "opencode")
	home := t.TempDir()
	manager := NewManager("/bin/sh", home, home, nil)
	router := sessionrpc.NewRouter()
	registerTerminalGroupRPCs(manager, router, &session.Meta{CanWrite: true, CanExecute: true}, nil)
	call := func(method uint32, request, response any) {
		t.Helper()
		if err := router.Call(t.Context(), method, request, response); err != nil {
			t.Fatal(err)
		}
	}
	var mutation terminalGroupMutationResp
	for _, launcher := range []string{"pi", "opencode"} {
		call(TypeID_TERMINAL_GROUP_CREATE, map[string]any{"scoped_names": true, "launcher": launcher, "name": "project", "default_working_dir": home}, &mutation)
		if mutation.Group.Name != "project" {
			t.Fatal(mutation)
		}
	}
	var legacy, scoped terminalGroupListResp
	call(TypeID_TERMINAL_GROUP_LIST, map[string]any{}, &legacy)
	call(TypeID_TERMINAL_GROUP_LIST, map[string]any{"scoped_names": true}, &scoped)
	if len(legacy.Groups) != 3 || len(scoped.Groups) != 3 {
		t.Fatal(legacy, scoped)
	}
	if legacy.Groups[1].Name != "project" || legacy.Groups[2].Name != "project 2" || scoped.Groups[2].Name != "project" || legacy.Groups[2].ID != scoped.Groups[2].ID {
		t.Fatal(legacy, scoped)
	}
	call(TypeID_TERMINAL_GROUP_UPDATE, map[string]any{"group_id": legacy.Groups[2].ID, "name": "project 2", "default_working_dir": home}, &mutation)
	if mutation.Group.Name != "project 2" {
		t.Fatal(mutation)
	}
	call(TypeID_TERMINAL_GROUP_REORDER, map[string]any{"group_id": legacy.Groups[2].ID, "before_group_id": legacy.Groups[1].ID}, &legacy)
	if legacy.Groups[1].Name != "project 2" {
		t.Fatal(legacy)
	}
	call(TypeID_TERMINAL_GROUP_LIST, map[string]any{"scoped_names": true}, &scoped)
	if scoped.Groups[1].Name != "project" || scoped.Groups[1].ID != mutation.Group.ID {
		t.Fatal(scoped)
	}
}

func TestTerminalGroupShellChoiceCompatibility(t *testing.T) {
	dir := t.TempDir()
	manager := NewManager("/bin/sh", dir, dir, nil)
	if err := manager.EnablePersistentGroups(filepath.Join(dir, "groups.sqlite")); err != nil {
		t.Fatal(err)
	}
	router := sessionrpc.NewRouter()
	registerTerminalGroupRPCs(manager, router, &session.Meta{CanWrite: true, CanExecute: true}, nil)
	call := func(method uint32, req, resp any) {
		t.Helper()
		if err := router.Call(t.Context(), method, req, resp); err != nil {
			t.Fatal(err)
		}
	}
	var mutation terminalGroupMutationResp
	for _, shell := range []string{"", "sh"} {
		call(TypeID_TERMINAL_GROUP_CREATE, map[string]any{"scoped_names": true, "shell_choices": true, "shell": shell, "name": "project", "default_working_dir": dir}, &mutation)
	}
	id := mutation.Group.ID
	var legacy terminalGroupListResp
	call(TypeID_TERMINAL_GROUP_LIST, map[string]any{"scoped_names": true}, &legacy)
	if legacy.Groups[1].Name == legacy.Groups[2].Name {
		t.Fatal("ambiguous old catalog")
	}
	call(TypeID_TERMINAL_GROUP_UPDATE, map[string]any{"scoped_names": true, "group_id": id, "name": legacy.Groups[2].Name, "launcher": "", "default_working_dir": dir}, &mutation)
	if err := manager.groupCatalog.Close(); err != nil {
		t.Fatal(err)
	}
	if err := manager.EnablePersistentGroups(filepath.Join(dir, "groups.sqlite")); err != nil {
		t.Fatal(err)
	}
	defer manager.groupCatalog.Close()
	var snapshot map[string]any
	call(TypeID_TERMINAL_GROUP_LIST, map[string]any{"scoped_names": true, "shell_choices": true}, &snapshot)
	group := snapshot["groups"].([]any)[2].(map[string]any)
	if group["shell"] != "sh" || group["id"] != id || group["name"] != "project" || snapshot["shell_inventory"] == nil {
		t.Fatal(snapshot)
	}
}

func TestProjectTerminalGroupsRequireOwnedProjectScope(t *testing.T) {
	home := t.TempDir()
	manager := newQuietTestManager(t, home)
	t.Cleanup(manager.Cleanup)
	ownerID := "owner-one"
	projectID := "123e4567-e89b-12d3-a456-426614174000"
	archivedProjectID := "123e4567-e89b-12d3-a456-426614174001"
	foreignProjectID := "123e4567-e89b-12d3-a456-426614174002"
	manager.SetProjectScopeValidator(func(_ context.Context, meta *session.Meta, id string, allowArchived bool) bool {
		if meta == nil || meta.UserPublicID != ownerID {
			return false
		}
		if id == projectID {
			return true
		}
		return id == archivedProjectID && allowArchived
	})
	manager.SetProjectWorkingDirectoryValidator(func(_ context.Context, meta *session.Meta, id, _ string) bool {
		return meta != nil && meta.UserPublicID == ownerID && id == projectID
	})
	_, projectGroup, err := manager.groupCatalog.createForProject(projectID, "Project shell", home, "", false, false, true)
	if err != nil {
		t.Fatal(err)
	}
	_, archivedGroup, err := manager.groupCatalog.createForProject(archivedProjectID, "Archived shell", home, "", false, false, true)
	if err != nil {
		t.Fatal(err)
	}
	router := sessionrpc.NewRouter()
	registerTerminalGroupRPCs(manager, router, &session.Meta{UserPublicID: ownerID, CanWrite: true, CanExecute: true}, nil)

	var projectGroups terminalGroupListResp
	if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_LIST, map[string]string{"project_id": projectID}, &projectGroups); err != nil {
		t.Fatalf("list project groups: %v", err)
	}
	if projectGroups.ProjectID != projectID || len(projectGroups.Groups) != 1 || projectGroups.Groups[0].ID != projectGroup.ID {
		t.Fatalf("project group list = %#v", projectGroups)
	}
	var environmentGroups terminalGroupListResp
	if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_LIST, map[string]any{}, &environmentGroups); err != nil {
		t.Fatalf("list environment groups: %v", err)
	}
	if len(environmentGroups.Groups) != 1 || environmentGroups.Groups[0].ID != DefaultTerminalGroupID {
		t.Fatalf("environment group list leaked project groups: %#v", environmentGroups.Groups)
	}
	if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_LIST, map[string]string{"project_id": foreignProjectID}, &terminalGroupListResp{}); err == nil {
		t.Fatal("foreign project group list was accepted")
	}
	if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_LIST, map[string]string{"project_id": projectID}, &terminalGroupListResp{}); err != nil {
		t.Fatalf("owned project group list was rejected: %v", err)
	}
	if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_DELETE, map[string]string{"project_id": foreignProjectID, "group_id": projectGroup.ID}, &terminalGroupDeleteResp{}); err == nil {
		t.Fatal("cross-project group deletion was accepted")
	}
	if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_DELETE, map[string]string{"project_id": projectID, "group_id": projectGroup.ID}, &terminalGroupDeleteResp{}); err != nil {
		t.Fatalf("owned project group deletion was rejected: %v", err)
	}
	if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_DELETE, map[string]string{"project_id": archivedProjectID, "group_id": archivedGroup.ID}, &terminalGroupDeleteResp{}); err != nil {
		t.Fatalf("safe group deletion for archived project was rejected: %v", err)
	}
	var mutation terminalGroupMutationResp
	if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_CREATE, map[string]string{"project_id": archivedProjectID, "name": "blocked", "default_working_dir": home}, &mutation); err == nil {
		t.Fatal("archived project accepted a new terminal group")
	}
}

func TestMissingGroupShellDoesNotSubstituteOrPreventDirectoryEdits(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(home, "task-shell")
	if err := os.Symlink("/bin/sh", path); err != nil {
		t.Fatal(err)
	}
	manager := NewManager(path, home, filepath.Join(home, "integration"), nil)
	t.Cleanup(manager.Cleanup)
	_, group, err := manager.createGroup("project", home, "shell:task-shell", false, false, true)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.createGroupTerminal(group.ID, "", "", true); err == nil || len(manager.term.ListSessions()) != 0 {
		t.Fatal("missing shell created or substituted a session", err)
	}
	if _, edited, err := manager.UpdateGroup(group.ID, nil, &home); err != nil || edited.Shell != "task-shell" {
		t.Fatal(edited, err)
	}
	if _, err := manager.createGroupTerminal(group.ID, "ordinary", "", false); err != nil {
		t.Fatal(err)
	}
	if _, err := groupChoice("pi", "bash", true); err == nil {
		t.Fatal("accepted an agent-specific shell")
	}
	if _, err := groupChoice("", "/bin/sh", true); err == nil {
		t.Fatal("accepted a client-provided executable path")
	}
}

func TestGroupNamesMigrateV5WithoutRenamingExistingGroups(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "groups.sqlite")
	spec := terminalGroupCatalogSchemaSpec(dir)
	spec.CurrentVersion = 5
	spec.Migrations = spec.Migrations[:5]
	spec.Initialize = func(tx *sql.Tx) error {
		for _, migration := range spec.Migrations {
			if err := migration.Apply(tx); err != nil {
				return err
			}
		}
		return nil
	}
	spec.Verify = func(tx *sql.Tx) error { return verifyTerminalGroupCatalogSchema(tx, 5) }
	database, err := sqliteutil.Open(path, spec)
	if err != nil {
		t.Fatal(err)
	}
	for index, name := range []string{"\u0130", "i\u0307", "i\u0307 2"} {
		if _, err := database.Exec(`INSERT INTO terminal_groups(group_id,name,default_working_dir,sort_order,created_at_unix_ms,updated_at_unix_ms,launcher,agent_labels,agent_preview) VALUES(?,?,?,?,10,20,'pi',1,1)`, fmt.Sprint(index), name, dir, index+1); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := database.Exec(`UPDATE terminal_group_catalog SET revision=12`); err != nil {
		t.Fatal(err)
	}
	if err := database.Close(); err != nil {
		t.Fatal(err)
	}
	catalog, err := openPersistentGroupCatalog(path, dir)
	if err != nil {
		t.Fatal(err)
	}
	defer catalog.Close()
	snapshot := catalog.Snapshot()
	group := snapshot.Groups[2]
	if snapshot.Revision != 12 || group.ID != "1" || group.Name != "i\u0307" || group.clientName(false) != "i\u0307 3" || group.SortOrder != 2 || !group.AgentPreview || !group.AgentLabels || group.Launcher != "pi" || group.CreatedAtMs != 10 || group.UpdatedAtMs != 20 {
		t.Fatal(snapshot)
	}
}

func TestGroupNamesScopedToLauncher(t *testing.T) {
	home := t.TempDir()
	catalog, err := openPersistentGroupCatalog(filepath.Join(home, "groups.sqlite"), home)
	if err != nil {
		t.Fatal(err)
	}
	defer catalog.Close()
	_, first, err := catalog.create("Project", home, "pi", true, true, true)
	if err != nil {
		t.Fatal(err)
	}
	before, second, err := catalog.create("project", home, "opencode", true, false, true)
	if err != nil {
		t.Fatal(err)
	}
	if second.ID == first.ID || second.Name != "project" {
		t.Fatal(second)
	}
	if _, _, err = catalog.update(second.ID, nil, nil, &first.Launcher, nil, nil, true); !errors.Is(err, ErrTerminalGroupNameConflict) {
		t.Fatal(err)
	}
	if _, _, err = catalog.create("DEFAULT", home, "claude", true, false, true); !errors.Is(err, ErrTerminalGroupNameConflict) {
		t.Fatal(err)
	}
	if catalog.Snapshot().Revision != before.Revision {
		t.Fatal("conflicts changed revision")
	}
	legacy := catalog.Snapshot().Groups
	for index := range legacy {
		legacy[index] = legacy[index].forClient(false, false)
	}
	if legacy[1].Name != "Project" || legacy[2].Name != "project 2" || legacy[2].ID != second.ID {
		t.Fatal(legacy)
	}
	if _, _, err = catalog.create("Project", home, "codex", true, false, false); !errors.Is(err, ErrTerminalGroupNameConflict) {
		t.Fatal(err)
	}
	_, edited, err := catalog.update(second.ID, &legacy[2].Name, &home, nil, nil, nil, false)
	second.UpdatedAtMs = edited.UpdatedAtMs
	if err != nil || edited != second {
		t.Fatal(edited, err)
	}
	if err := catalog.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := openPersistentGroupCatalog(filepath.Join(home, "groups.sqlite"), home)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	if actual, ok := reopened.Group(second.ID); !ok || actual != edited || actual.clientName(false) != "project 2" {
		t.Fatal(actual)
	}
}

func TestPersistentGroupCatalogCreatesAndRetainsDefault(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(t.TempDir(), "apps", "terminal", "groups.sqlite")
	catalog, err := openPersistentGroupCatalog(path, home)
	if err != nil {
		t.Fatalf("openPersistentGroupCatalog() error = %v", err)
	}
	snapshot := catalog.Snapshot()
	if snapshot.Revision != 1 || len(snapshot.Groups) != 1 {
		t.Fatalf("initial snapshot = %#v, want revision 1 with Default", snapshot)
	}
	if group := snapshot.Groups[0]; group.ID != DefaultTerminalGroupID || group.Name != "Default" || group.DefaultWorkingDir != home || !group.IsDefault {
		t.Fatalf("default group = %#v", group)
	}
	createdSnapshot, created, err := catalog.Create("Services", home)
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	if createdSnapshot.Revision != 2 || created.ID == "" {
		t.Fatalf("created snapshot = %#v, group = %#v", createdSnapshot, created)
	}
	if err := catalog.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}

	reopened, err := openPersistentGroupCatalog(path, filepath.Join(home, "ignored"))
	if err != nil {
		t.Fatalf("reopen catalog error = %v", err)
	}
	t.Cleanup(func() { _ = reopened.Close() })
	restarted := reopened.Snapshot()
	if restarted.Revision != 2 || len(restarted.Groups) != 2 {
		t.Fatalf("restarted snapshot = %#v", restarted)
	}
	defaultGroup, ok := reopened.Group(DefaultTerminalGroupID)
	if !ok || defaultGroup.DefaultWorkingDir != home {
		t.Fatalf("persisted Default = %#v, %v", defaultGroup, ok)
	}
}

func TestAgentGroupMigratesReleasedCatalogWithoutChangingMembers(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(t.TempDir(), "groups.sqlite")
	spec := terminalGroupCatalogSchemaSpec(home)
	spec.CurrentVersion = 1
	spec.Migrations = spec.Migrations[:1]
	spec.Initialize = spec.Migrations[0].Apply
	spec.Verify = nil
	legacy, err := sqliteutil.Open(path, spec)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := legacy.Exec(`INSERT INTO terminal_groups VALUES ('existing','Existing',?,1,10,20); UPDATE terminal_group_catalog SET revision=9`, home); err != nil {
		t.Fatal(err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	catalog, err := openPersistentGroupCatalog(path, home)
	if err != nil {
		t.Fatal(err)
	}
	defer catalog.Close()
	group, ok := catalog.Group("existing")
	if !ok || group.Launcher != "" || group.DefaultWorkingDir != home || group.CreatedAtMs != 10 || group.UpdatedAtMs != 20 || catalog.Snapshot().Revision != 9 {
		t.Fatalf("migrated group: %+v", group)
	}
}

func TestAgentGroupIntentHonorsDirectoryAndPreservesShellLaunch(t *testing.T) {
	installTestGroupAgents(t, "pi")
	home := t.TempDir()
	dir := filepath.Join(home, "space ; literal")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	manager := newQuietTestManager(t, home)
	defer manager.Cleanup()
	manager.agentCacheDir = t.TempDir()
	if _, _, err := manager.createGroup("Invalid", dir, "pi --help", false, false, true); !errors.Is(err, errUnknownLauncher) {
		t.Fatal(err)
	}
	_, group, err := manager.createGroup("Chats", dir, "pi", false, false, true)
	if err != nil {
		t.Fatal(err)
	}
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	if _, err := manager.CreateGroupTerminal(group.ID, "missing", home, true); err == nil {
		t.Fatal("missing CLI created a terminal")
	}
	if len(manager.term.ListSessions()) != 0 {
		t.Fatal("failed launch left a session")
	}
	if err := os.Symlink("/bin/sh", filepath.Join(bin, "pi")); err != nil {
		t.Fatal(err)
	}
	chat, err := manager.CreateGroupTerminal(group.ID, "chat", home, true)
	if err != nil {
		t.Fatal(err)
	}
	if chat.Conversation == nil || chat.Conversation.Agent != "pi" || chat.Conversation.Phase != "unknown" || mustEvalPath(t, chat.WorkingDir) != mustEvalPath(t, dir) {
		t.Fatalf("agent launch: %+v", chat)
	}
	shell, err := manager.CreateSessionInGroup(group.ID, "shell", home)
	if err != nil || shell.Conversation != nil || mustEvalPath(t, shell.WorkingDir) != mustEvalPath(t, home) {
		t.Fatalf("legacy launch: %+v %v", shell, err)
	}
	observer := manager.agentSessions[chat.ID]
	label := " \x1bAPI\u202ereview "
	manager.applyAgentUpdate(chat.ID, observer, agentUpdate{Title: &label, Phase: "working"})
	manager.applyAgentUpdate(chat.ID, observer, agentUpdate{Phase: "working"})
	if got := manager.agentConversation(chat.ID); got.Title != "APIreview" || got.Revision != 2 {
		t.Fatalf("projection: %+v", got)
	}
	if err := manager.DeleteSession(chat.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(observer.dir); !os.IsNotExist(err) || manager.agentConversation(chat.ID) != nil {
		t.Fatal("observer survived session close")
	}
}

func TestOpenCodeGroupLaunch(t *testing.T) {
	installTestGroupAgents(t, "opencode")
	dir := t.TempDir()
	manager := newQuietTestManager(t, dir)
	t.Cleanup(manager.Cleanup)
	_, group, err := manager.createGroup("OpenCode", dir, "opencode", true, false, true)
	if err != nil || !group.AgentLabels || len(manager.term.ListSessions()) != 0 {
		t.Fatalf("create group: %+v, %v", group, err)
	}
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	if _, err := manager.CreateGroupTerminal(group.ID, "missing", "", true); err == nil || len(manager.term.ListSessions()) != 0 {
		t.Fatalf("missing OpenCode: %v", err)
	}
	if err := os.Symlink("/bin/sh", filepath.Join(bin, "opencode")); err != nil {
		t.Fatal(err)
	}
	chat, err := manager.CreateGroupTerminal(group.ID, "chat", "", true)
	if err != nil || chat.Conversation == nil || chat.Conversation.Agent != "opencode" || chat.Conversation.Phase != "unknown" || chat.GroupID != group.ID || mustEvalPath(t, chat.WorkingDir) != mustEvalPath(t, dir) {
		t.Fatalf("OpenCode launch: %+v, %v", chat, err)
	}
}

func TestOpenCodeMigratesV3GroupBindings(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "groups.sqlite")
	spec := terminalGroupCatalogSchemaSpec(dir)
	spec.CurrentVersion = 3
	spec.Migrations = spec.Migrations[:3]
	spec.Initialize = func(tx *sql.Tx) error {
		for _, step := range spec.Migrations {
			if err := step.Apply(tx); err != nil {
				return err
			}
		}
		return nil
	}
	spec.Verify = nil
	legacy, err := sqliteutil.Open(path, spec)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := legacy.Exec(`INSERT INTO terminal_groups VALUES ('existing','Work',?,1,10,20,'codex',1); UPDATE terminal_group_catalog SET revision=8`, dir); err != nil {
		t.Fatal(err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	catalog, err := openPersistentGroupCatalog(path, dir)
	if err != nil {
		t.Fatal(err)
	}
	defer catalog.Close()
	want := Group{ID: "existing", Name: "Work", DefaultWorkingDir: dir, SortOrder: 1, CreatedAtMs: 10, UpdatedAtMs: 20, Launcher: "codex", AgentLabels: true}
	if group, ok := catalog.Group(want.ID); !ok || group != want || catalog.Snapshot().Revision != 8 {
		t.Fatalf("migrated group: %+v at revision %d", group, catalog.Snapshot().Revision)
	}
	launcher := "opencode"
	snapshot, group, err := catalog.update(want.ID, nil, nil, &launcher, nil, nil, true)
	if err != nil || group.ID != want.ID || group.Launcher != launcher || !group.AgentLabels || snapshot.Revision != 9 {
		t.Fatalf("switch to OpenCode: %+v, %v", group, err)
	}
}

func TestClaudeNamingRequiresExplicitGroupConsentAcrossReopen(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(home, "groups.sqlite")
	catalog, err := openPersistentGroupCatalog(path, home)
	if err != nil {
		t.Fatal(err)
	}
	_, plain, err := catalog.create("Plain", home, "claude", true, false, true)
	if err != nil || plain.ClaudeNaming {
		t.Fatalf("default group opted in: %+v, %v", plain, err)
	}
	_, enrolled, err := catalog.create("Enrolled", home, "claude", true, false, true, true)
	if err != nil || !enrolled.ClaudeNaming {
		t.Fatalf("explicit consent not stored: %+v, %v", enrolled, err)
	}
	if err := catalog.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := openPersistentGroupCatalog(path, home)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	if got, ok := reopened.Group(enrolled.ID); !ok || !got.ClaudeNaming {
		t.Fatal("lost consent on restart")
	}
	yes := true
	for _, other := range []string{"", "shell:bash", "pi", "codex", "opencode"} {
		_, created, err := reopened.create("Other", home, other, true, false, true, true)
		if err != nil || created.ClaudeNaming {
			t.Fatalf("%q group accepted Claude naming on create: %+v, %v", other, created, err)
		}
		_, updated, err := reopened.update(enrolled.ID, nil, nil, &other, nil, nil, true, &yes)
		if err != nil || updated.ClaudeNaming {
			t.Fatalf("%q group accepted Claude naming on update: %+v, %v", other, updated, err)
		}
	}
}

func TestClaudeNamingMigratesOnlyEligibleV8Groups(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(home, "groups.sqlite")
	spec := terminalGroupCatalogSchemaSpec(home)
	spec.CurrentVersion = 8
	spec.Migrations = spec.Migrations[:8]
	spec.Initialize = func(tx *sql.Tx) error {
		for _, step := range spec.Migrations {
			if err := step.Apply(tx); err != nil {
				return err
			}
		}
		return nil
	}
	spec.Verify = func(tx *sql.Tx) error { return verifyTerminalGroupCatalogSchema(tx, 8) }
	legacy, err := sqliteutil.Open(path, spec)
	if err != nil {
		t.Fatal(err)
	}
	for index, row := range []struct {
		id, launcher string
		enabled      bool
	}{{"shell", "", true}, {"on", "claude", true}, {"off", "claude", false}} {
		if _, err := legacy.Exec(`INSERT INTO terminal_groups(group_id,name,default_working_dir,sort_order,created_at_unix_ms,updated_at_unix_ms,launcher,agent_labels,claude_naming) VALUES(?,?,?,?,10,20,?,1,?)`, row.id, row.id, home, index+1, row.launcher, row.enabled); err != nil {
			t.Fatal(err)
		}
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	catalog, err := openPersistentGroupCatalog(path, home)
	if err != nil {
		t.Fatal(err)
	}
	defer catalog.Close()
	for id, enabled := range map[string]bool{"shell": false, "on": true, "off": false} {
		if group, ok := catalog.Group(id); !ok || group.ClaudeNaming != enabled || !group.AgentLabels || group.UpdatedAtMs != 20 {
			t.Fatalf("migrated %s: %+v", id, group)
		}
	}
	if _, err := catalog.db.Exec(`UPDATE terminal_groups SET claude_naming=1 WHERE group_id='shell'`); err == nil {
		t.Fatal("database accepted naming for a non-Claude group")
	}
}

func TestAgentLabelsSurviveReopenAndLegacyGroupEdits(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(home, "groups.sqlite")
	catalog, err := openPersistentGroupCatalog(path, home)
	if err != nil {
		t.Fatal(err)
	}
	_, group, err := catalog.create("Agent", home, "pi", true, true, true)
	if err != nil {
		t.Fatal(err)
	}
	if err := catalog.Close(); err != nil {
		t.Fatal(err)
	}
	catalog, err = openPersistentGroupCatalog(path, home)
	if err != nil {
		t.Fatal(err)
	}
	defer catalog.Close()
	name := "Renamed"
	_, group, err = catalog.Update(group.ID, &name, nil)
	if err != nil || !group.AgentLabels || !group.AgentPreview {
		t.Fatalf("legacy update: %+v, %v", group, err)
	}
	shell := ""
	_, group, err = catalog.update(group.ID, nil, nil, &shell, nil, nil, true)
	if err != nil || !group.AgentLabels || group.AgentPreview {
		t.Fatalf("shell update: %+v, %v", group, err)
	}
}

func TestPersistentGroupCatalogReordersGroupsAtomicallyAndKeepsDefaultPinned(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(t.TempDir(), "groups.sqlite")
	catalog, err := openPersistentGroupCatalog(path, home)
	if err != nil {
		t.Fatalf("openPersistentGroupCatalog() error = %v", err)
	}
	_, first, err := catalog.Create("First", home)
	if err != nil {
		t.Fatalf("Create(First) error = %v", err)
	}
	_, second, err := catalog.Create("Second", home)
	if err != nil {
		t.Fatalf("Create(Second) error = %v", err)
	}
	_, third, err := catalog.Create("Third", home)
	if err != nil {
		t.Fatalf("Create(Third) error = %v", err)
	}

	reordered, err := catalog.Reorder(third.ID, first.ID)
	if err != nil {
		t.Fatalf("Reorder() error = %v", err)
	}
	if got, want := groupIDs(reordered.Groups), []string{DefaultTerminalGroupID, third.ID, first.ID, second.ID}; !equalStrings(got, want) {
		t.Fatalf("reordered groups = %v, want %v", got, want)
	}
	if reordered.Groups[0].SortOrder != 0 || reordered.Groups[1].SortOrder != 1 {
		t.Fatalf("reordered sort orders = %#v", reordered.Groups)
	}
	if _, err := catalog.Reorder(DefaultTerminalGroupID, ""); !errors.Is(err, ErrDefaultTerminalGroupLocked) {
		t.Fatalf("Reorder(Default) error = %v", err)
	}
	if _, err := catalog.Reorder(second.ID, DefaultTerminalGroupID); !errors.Is(err, ErrDefaultTerminalGroupLocked) {
		t.Fatalf("Reorder(before Default) error = %v", err)
	}

	if err := catalog.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
	reopened, err := openPersistentGroupCatalog(path, home)
	if err != nil {
		t.Fatalf("reopen catalog error = %v", err)
	}
	t.Cleanup(func() { _ = reopened.Close() })
	if got, want := groupIDs(reopened.Snapshot().Groups), []string{DefaultTerminalGroupID, third.ID, first.ID, second.ID}; !equalStrings(got, want) {
		t.Fatalf("restarted groups = %v, want %v", got, want)
	}
}

func groupIDs(groups []Group) []string {
	ids := make([]string, 0, len(groups))
	for _, group := range groups {
		ids = append(ids, group.ID)
	}
	return ids
}

func equalStrings(left []string, right []string) bool {
	if len(left) != len(right) {
		return false
	}
	for index := range left {
		if left[index] != right[index] {
			return false
		}
	}
	return true
}

func TestPersistentGroupCatalogRejectsFutureVersionAndDrift(t *testing.T) {
	for _, test := range []struct {
		name   string
		mutate func(*sql.DB) error
		check  func(error) bool
	}{
		{
			name: "future version",
			mutate: func(db *sql.DB) error {
				_, err := db.Exec(fmt.Sprintf(`PRAGMA user_version = %d`, terminalGroupCatalogCurrentSchemaVersion+1))
				return err
			},
			check: func(err error) bool {
				var target *sqliteutil.DatabaseTooNewError
				return errors.As(err, &target)
			},
		},
		{
			name: "schema drift",
			mutate: func(db *sql.DB) error {
				_, err := db.Exec(`ALTER TABLE terminal_groups ADD COLUMN drift TEXT`)
				return err
			},
			check: func(err error) bool {
				var target *sqliteutil.SchemaVerifyError
				return errors.As(err, &target)
			},
		},
		{
			name: "default data drift",
			mutate: func(db *sql.DB) error {
				_, err := db.Exec(`UPDATE terminal_groups SET name = 'Legacy' WHERE group_id = 'default'`)
				return err
			},
			check: func(err error) bool {
				var target *sqliteutil.SchemaVerifyError
				return errors.As(err, &target)
			},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "groups.sqlite")
			catalog, err := openPersistentGroupCatalog(path, t.TempDir())
			if err != nil {
				t.Fatalf("initialize catalog: %v", err)
			}
			if err := catalog.Close(); err != nil {
				t.Fatalf("close catalog: %v", err)
			}
			raw, err := sql.Open("sqlite", path)
			if err != nil {
				t.Fatalf("open raw sqlite: %v", err)
			}
			if err := test.mutate(raw); err != nil {
				t.Fatalf("mutate catalog: %v", err)
			}
			if err := raw.Close(); err != nil {
				t.Fatalf("close raw sqlite: %v", err)
			}
			_, err = openPersistentGroupCatalog(path, t.TempDir())
			if !test.check(err) {
				t.Fatalf("reopen error = %T %v", err, err)
			}
		})
	}
}

func TestManagerGroupDefaultsMoveAndProtection(t *testing.T) {
	home := t.TempDir()
	groupDir := filepath.Join(home, "services")
	if err := os.MkdirAll(groupDir, 0o755); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	m := newQuietTestManager(t, home)
	t.Cleanup(m.Cleanup)
	if _, _, err := m.CreateGroup("Missing path", ""); err == nil {
		t.Fatal("CreateGroup() accepted an empty default path")
	}
	if _, _, err := m.CreateGroup("Relative path", "services"); err == nil {
		t.Fatal("CreateGroup() accepted a relative default path")
	}

	_, group, err := m.CreateGroup("Services", groupDir)
	if err != nil {
		t.Fatalf("CreateGroup() error = %v", err)
	}
	if _, _, err := m.CreateGroup("services", groupDir); !errors.Is(err, ErrTerminalGroupNameConflict) {
		t.Fatalf("case-insensitive duplicate error = %v", err)
	}
	session, err := m.CreateSessionInGroup(group.ID, "api", "")
	if err != nil {
		t.Fatalf("CreateSessionInGroup() error = %v", err)
	}
	if session.GroupID != group.ID || mustEvalPath(t, session.WorkingDir) != mustEvalPath(t, groupDir) {
		t.Fatalf("created session = %#v", session)
	}
	(&eventHandler{m: m}).OnTerminalNameChanged(session.ID, "api", "api", home)
	if got := m.sessionGroupID(session.ID); got != group.ID {
		t.Fatalf("group after working directory update = %q, want %q", got, group.ID)
	}
	revision, err := m.MoveSessionToGroup(session.ID, DefaultTerminalGroupID)
	if err != nil || revision <= 2 {
		t.Fatalf("MoveSessionToGroup() = (%d, %v)", revision, err)
	}
	if got := m.sessionGroupID(session.ID); got != DefaultTerminalGroupID {
		t.Fatalf("moved group = %q", got)
	}
	updatedSnapshot, updatedDefault, err := m.UpdateGroup(DefaultTerminalGroupID, nil, &groupDir)
	if err != nil {
		t.Fatalf("UpdateGroup(Default path) error = %v", err)
	}
	if updatedSnapshot.Revision <= revision || updatedDefault.Name != "Default" || mustEvalPath(t, updatedDefault.DefaultWorkingDir) != mustEvalPath(t, groupDir) {
		t.Fatalf("updated Default group = %#v at revision %d", updatedDefault, updatedSnapshot.Revision)
	}
	name := "Renamed"
	if _, _, err := m.UpdateGroup(DefaultTerminalGroupID, &name, nil); !errors.Is(err, ErrDefaultTerminalGroupLocked) {
		t.Fatalf("rename Default error = %v", err)
	}
	if _, err := m.DeleteGroup(DefaultTerminalGroupID); !errors.Is(err, ErrDefaultTerminalGroupLocked) {
		t.Fatalf("delete Default error = %v", err)
	}
}

func TestDeleteGroupSerializesMovesAndLimitsCloseConcurrency(t *testing.T) {
	home := t.TempDir()
	m := newQuietTestManager(t, home)
	t.Cleanup(m.Cleanup)
	_, group, err := m.CreateGroup("Concurrent", home)
	if err != nil {
		t.Fatalf("CreateGroup() error = %v", err)
	}
	const sessionCount = 8
	for index := 0; index < sessionCount; index++ {
		_, createErr := m.CreateSessionInGroup(group.ID, "worker", "")
		if createErr != nil {
			t.Fatalf("CreateSessionInGroup(%d) error = %v", index, createErr)
		}
	}
	outsideSession, err := m.CreateSessionInGroup(DefaultTerminalGroupID, "outside", "")
	if err != nil {
		t.Fatalf("create outside session: %v", err)
	}

	started := make(chan struct{}, sessionCount)
	release := make(chan struct{})
	var active atomic.Int32
	var maximum atomic.Int32
	m.deleteSessionFunc = func(sessionID string) error {
		current := active.Add(1)
		for {
			observed := maximum.Load()
			if current <= observed || maximum.CompareAndSwap(observed, current) {
				break
			}
		}
		started <- struct{}{}
		<-release
		active.Add(-1)
		return m.deleteSessionNow(sessionID)
	}

	deleteDone := make(chan error, 1)
	go func() {
		_, deleteErr := m.DeleteGroup(group.ID)
		deleteDone <- deleteErr
	}()
	for index := 0; index < 4; index++ {
		select {
		case <-started:
		case <-time.After(time.Second):
			t.Fatal("timed out waiting for bounded group closes")
		}
	}

	moveDone := make(chan error, 1)
	go func() {
		_, moveErr := m.MoveSessionToGroup(outsideSession.ID, group.ID)
		moveDone <- moveErr
	}()
	select {
	case moveErr := <-moveDone:
		t.Fatalf("move completed while group deletion was active: %v", moveErr)
	case <-time.After(30 * time.Millisecond):
	}
	close(release)
	if deleteErr := <-deleteDone; deleteErr != nil {
		t.Fatalf("DeleteGroup() error = %v", deleteErr)
	}
	if moveErr := <-moveDone; !errors.Is(moveErr, ErrTerminalGroupNotFound) {
		t.Fatalf("MoveSessionToGroup() after delete error = %v, want missing group", moveErr)
	}
	if maximum.Load() > 4 {
		t.Fatalf("maximum concurrent closes = %d, want at most 4", maximum.Load())
	}
}

func TestDeleteGroupClosesMembersAndReportsHiddenFailures(t *testing.T) {
	home := t.TempDir()
	m := newQuietTestManager(t, home)
	t.Cleanup(m.Cleanup)
	_, group, err := m.CreateGroup("Batch", home)
	if err != nil {
		t.Fatalf("CreateGroup() error = %v", err)
	}
	first, err := m.CreateSessionInGroup(group.ID, "first", "")
	if err != nil {
		t.Fatalf("create first: %v", err)
	}
	second, err := m.CreateSessionInGroup(group.ID, "second", "")
	if err != nil {
		t.Fatalf("create second: %v", err)
	}
	m.deleteSessionFunc = func(sessionID string) error {
		if sessionID == second.ID {
			return errors.New("synthetic close failure")
		}
		return m.deleteSessionNow(sessionID)
	}
	result, err := m.DeleteGroup(group.ID)
	if err != nil {
		t.Fatalf("DeleteGroup() error = %v", err)
	}
	if len(result.FailedSessionIDs) != 1 || result.FailedSessionIDs[0] != second.ID {
		t.Fatalf("failed sessions = %v", result.FailedSessionIDs)
	}
	if _, ok := m.groupCatalog.Group(group.ID); ok {
		t.Fatal("deleted group remains in catalog")
	}
	if !m.sessionHidden(second.ID) || m.sessionGroupID(second.ID) != "" {
		t.Fatalf("failed session hidden=%v group=%q", m.sessionHidden(second.ID), m.sessionGroupID(second.ID))
	}
	if _, ok := m.term.GetSession(first.ID); ok {
		t.Fatal("successfully closed group session remains")
	}
}

func TestDeleteEmptyGroupRPCReturnsEmptyFailureArray(t *testing.T) {
	home := t.TempDir()
	manager := newQuietTestManager(t, home)
	t.Cleanup(manager.Cleanup)
	_, group, err := manager.CreateGroup("Empty", home)
	if err != nil {
		t.Fatalf("CreateGroup() error = %v", err)
	}
	router := sessionrpc.NewRouter()
	registerTerminalGroupRPCs(manager, router, &session.Meta{CanWrite: true, CanExecute: true}, nil)

	var encoded json.RawMessage
	if err := router.Call(t.Context(), TypeID_TERMINAL_GROUP_DELETE, map[string]string{"group_id": group.ID}, &encoded); err != nil {
		t.Fatalf("delete empty group RPC error = %v", err)
	}
	var response struct {
		FailedSessionIDs json.RawMessage `json:"failed_session_ids"`
	}
	if err := json.Unmarshal(encoded, &response); err != nil {
		t.Fatalf("decode delete response: %v", err)
	}
	if string(response.FailedSessionIDs) != "[]" {
		t.Fatalf("failed_session_ids = %s, want []", response.FailedSessionIDs)
	}
	if _, ok := manager.groupCatalog.Group(group.ID); ok {
		t.Fatal("deleted group remains in catalog")
	}
}
