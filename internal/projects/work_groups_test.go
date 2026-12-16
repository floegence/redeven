package projects

import (
	"crypto/sha256"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectWorkGroupMigrationAndCoordination(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	owner := session.PersonalDataOwner{Namespace: "team", Environment: "test", User: "owner"}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { store.Close() }()
	reopen := func() {
		t.Helper()
		store.Close()
		next, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		store = next
	}
	create := func(name string) Workspace {
		t.Helper()
		project, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: name})
		if err != nil {
			t.Fatal(err)
		}
		for index, role := range []string{"API", "Mobile"} {
			if _, err := store.Apply(ctx, owner, project, "roles", "", Change{RequestID: uuid.NewString(), Name: role, Soul: role, Revision: int64(index + 1)}); err != nil {
				t.Fatal(err)
			}
		}
		workspace, err := store.Workspace(ctx, owner, project)
		if err != nil {
			t.Fatal(err)
		}
		return workspace
	}
	open := func(workspace Workspace, role, thread string) string {
		t.Helper()
		project := workspace.Project.ID
		bindTestThread(t, ctx, store, owner, project, role, 1, thread)
		id, err := store.OpenWorkItem(ctx, owner, project, role, thread, "", "Ship checkout", "Both contracts match")
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	workspace := create("Store")
	project, manager := workspace.Project.ID, workspace.Roles[0].ID
	parent := open(workspace, manager, "start")
	if _, err := store.db.Exec(dropWorkGroups + "PRAGMA user_version=18"); err != nil {
		t.Fatal(err)
	}
	reopen()
	inspect := func(id string) WorkItem {
		t.Helper()
		item, err := store.ProjectWorkItem(ctx, owner, project, id)
		if err != nil {
			t.Fatal(err)
		}
		return item
	}
	if root := inspect(parent); root.Criteria != "Both contracts match" || root.Children != 0 || root.Parent != "" {
		t.Fatal(root)
	}
	bindTestThread(t, ctx, store, owner, project, manager, 1, "resume")
	reject := func(root string) {
		t.Helper()
		id := uuid.NewString()
		digest := sha256.Sum256([]byte(id))
		role := workspace.Roles[1].ID
		if err := store.PrepareThread(ctx, owner, project, role, 1, id, digest[:]); err != nil {
			t.Fatal(err)
		}
		scoped := WithAssignment(ctx, Assignment{Source: "resume", Parent: root, Goal: "Out of scope", Criteria: "None"})
		if store.BindThread(scoped, owner, project, role, 1, id, id) == nil {
			t.Fatal("invalid parent accepted")
		}
		if _, found, err := store.Thread(ctx, owner, id); err != nil || found {
			t.Fatal("partial assignment", err)
		}
	}
	foreign := create("Other")
	reject(open(foreign, foreign.Roles[0].ID, "foreign"))
	reject(open(workspace, workspace.Roles[1].ID, "specialist"))
	children := make([]string, 2)
	for index, thread := range []string{"backend", "client"} {
		role := workspace.Roles[1+index].ID
		scoped := WithAssignment(ctx, Assignment{Source: "resume", Parent: parent, Goal: thread, Criteria: "Pass"})
		request := bindTestThread(t, scoped, store, owner, project, role, 1, thread)
		if err := store.BindThread(scoped, owner, project, role, 1, request, thread); err != nil {
			t.Fatal(err)
		}
		if err := store.ClaimAssignment(ctx, thread, request); err != nil {
			t.Fatal(err)
		}
		item, err := store.ThreadWorkItem(ctx, owner, project, role, thread)
		if err != nil || item.Parent != parent {
			t.Fatal(item, err)
		}
		children[index] = item.ID
		if store.AcceptWorkItem(ctx, owner, project, role, thread, "", "pending") == nil {
			t.Error("accepted an in-flight specialist assignment without a report")
		}
		if err := store.FinishAssignment(ctx, thread, request, "completed", thread+" contract"); err != nil {
			t.Fatal(err)
		}
		if store.AcceptWorkItem(ctx, owner, project, role, thread, "", "self review") == nil {
			t.Error("accepted an assigned report without manager review")
		}
	}
	reopen()
	if _, err := store.db.Exec(dropReports + "PRAGMA user_version=19"); err != nil {
		t.Fatal(err)
	}
	reopen()
	for count, child := range children {
		root := inspect(parent)
		if root.Children != 2 || root.VerifiedChildren != count || root.Update == "" {
			t.Fatal(root)
		}
		if err := store.MarkWorkSeen(ctx, owner, project, parent, root.Update); err != nil {
			t.Fatal(err)
		}
		if store.UpdateWork(ctx, owner, project, "resume", parent, "move", "target", 3) == nil {
			t.Fatal("changed group criteria")
		}
		if !errors.Is(store.ManagerAccept(ctx, owner, project, "resume", parent, "", "too early"), ErrConflict) || !errors.Is(store.AcceptWorkItem(ctx, owner, project, manager, "start", "", "too early"), ErrConflict) {
			t.Fatal("premature coordination acceptance")
		}
		if err := store.ManagerAccept(ctx, owner, project, "resume", child, "", inspect(child).AssignmentSummary); err != nil {
			t.Fatal(err)
		}
	}
	if root := inspect(parent); root.VerifiedChildren != 2 || root.Status != "open" || root.Update == "" {
		t.Fatal(root)
	}
	if err := store.ManagerAccept(ctx, owner, project, "resume", parent, "", "Both contracts match the integration test"); err != nil {
		t.Fatal(err)
	}
	reject(parent)
	reopen()
	if root := inspect(parent); root.AcceptedThread != "resume" || root.Status != "verified" || root.Children != 2 {
		t.Fatal(root)
	}
}
