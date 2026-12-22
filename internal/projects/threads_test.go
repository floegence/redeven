package projects

import (
	"context"
	"crypto/sha256"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func bindTestThread(t *testing.T, ctx context.Context, store *Store, owner session.PersonalDataOwner, projectID, roleID string, version int64, threadID string) string {
	t.Helper()
	requestID := uuid.NewString()
	digest := sha256.Sum256([]byte(threadID))
	if err := store.PrepareThread(ctx, owner, projectID, roleID, version, requestID, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err := store.BindThread(ctx, owner, projectID, roleID, version, requestID, threadID); err != nil {
		t.Fatal(err)
	}
	return requestID
}

func TestRoleHomeAdmission(t *testing.T) {
	ctx := t.Context()
	store, err := Open(t.TempDir() + "/projects.sqlite")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "owner"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Atlas"})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := workspace.Roles[0]
	bindTestThread(t, ctx, store, owner, project, role.ID, role.Version, "history")
	home := WithRoleHome(ctx)
	first := bindTestThread(t, home, store, owner, project, role.ID, role.Version, "main")
	if err := store.BindThread(home, owner, project, role.ID, role.Version, first, "main"); err != nil {
		t.Fatal(err)
	}
	request := uuid.NewString()
	digest := sha256.Sum256([]byte(request))
	if err := store.PrepareThread(ctx, owner, project, role.ID, role.Version, request, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err := store.BindThread(home, owner, project, role.ID, role.Version, request, "other"); err != ErrConflict {
		t.Fatalf("second home: %v", err)
	}
	homes, err := store.RoleHomes(ctx, owner, project)
	if err != nil || len(homes) != 1 || homes[role.ID] != "main" {
		t.Fatalf("homes %v: %v", homes, err)
	}
	foreign := owner
	foreign.User = "other"
	if homes, err := store.RoleHomes(ctx, foreign, project); err != nil || len(homes) != 0 {
		t.Fatal(homes, err)
	}
	if _, found, err := store.Thread(ctx, owner, "other"); err != nil || found {
		t.Fatal("partial admission")
	}
	if _, found, err := store.Thread(ctx, owner, "history"); err != nil || !found {
		t.Fatal("lost history")
	}
}

func TestRoleHomeMigrationAndConcurrentAdmission(t *testing.T) {
	ctx := t.Context()
	path := t.TempDir() + "/projects.sqlite"
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{Namespace: "team", Environment: "env", User: "owner"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Atlas"})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := workspace.Roles[0]
	bindTestThread(t, ctx, store, owner, project, role.ID, 1, "prior")
	bindTestThread(t, ctx, store, owner, project, role.ID, 1, "recent")
	if _, err = store.db.Exec("UPDATE project_threads SET created=1 WHERE thread_id='prior'; DROP TABLE project_questions; DROP TABLE project_role_models; DROP TABLE project_role_greetings; DROP TABLE project_worker_activity; DROP TABLE project_worker_review_notes; DROP TABLE project_role_homes; PRAGMA user_version=25"); err != nil {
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
	if homes, err := store.RoleHomes(ctx, owner, project); err != nil || homes[role.ID] != "recent" {
		t.Fatal(homes, err)
	}
	if _, err = store.Apply(ctx, owner, project, "roles", role.ID, Change{RequestID: uuid.NewString(), Revision: 1, Name: "New", Soul: "Coordinate"}); err != nil {
		t.Fatal(err)
	}
	if homes, err := store.RoleHomes(ctx, owner, project); err != nil || len(homes) != 0 {
		t.Fatal(homes, err)
	}
	if _, err := store.RoleHomeForRequest(ctx, owner, project, role.ID, 1, "old", make([]byte, 32)); err != ErrConflict {
		t.Fatal("stale role accepted", err)
	}
	start := make(chan struct{})
	results := make(chan error, 2)
	for _, request := range []string{"first", "second"} {
		digest := sha256.Sum256([]byte(request))
		if err := store.PrepareThread(ctx, owner, project, role.ID, 2, request, digest[:]); err != nil {
			t.Fatal(err)
		}
		go func() {
			<-start
			results <- store.BindThread(WithRoleHome(ctx), owner, project, role.ID, 2, request, request)
		}()
	}
	close(start)
	first, second := <-results, <-results
	if !(first == nil && second == ErrConflict || first == ErrConflict && second == nil) {
		t.Fatal(first, second)
	}
	homes, err := store.RoleHomes(ctx, owner, project)
	if err != nil || len(homes) != 1 {
		t.Fatal(homes, err)
	}
	winner := homes[role.ID]
	digest := sha256.Sum256([]byte(winner))
	if existing, err := store.RoleHomeForRequest(ctx, owner, project, role.ID, 2, winner, digest[:]); err != nil || existing != winner {
		t.Fatal(existing, err)
	}
	if _, err := store.RoleHomeForRequest(ctx, owner, project, role.ID, 2, winner, make([]byte, 32)); err != ErrConflict {
		t.Fatal("changed request accepted", err)
	}
	if _, err = store.Apply(ctx, owner, project, "archive", "", Change{RequestID: uuid.NewString(), Revision: 2}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.RoleHomeForRequest(ctx, owner, project, role.ID, 2, winner, digest[:]); err != ErrConflict {
		t.Fatal("archived role accepted", err)
	}
}

func TestProjectThreadIntentReconciliationIsIdempotentAndArchivedAware(t *testing.T) {
	ctx := t.Context()
	store, err := Open(t.TempDir() + "/projects.sqlite")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "user"}
	projectID, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Project"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, projectID, "roles", "", Change{RequestID: uuid.NewString(), Revision: 1, Name: "Architect", Soul: "Review architecture."}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, projectID)
	if err != nil || len(workspace.Roles) != 2 {
		t.Fatalf("role workspace = %+v, %v", workspace, err)
	}
	role := workspace.Roles[1]
	requestID := uuid.NewString()
	digest := sha256.Sum256([]byte("fixed project thread request"))
	if err := store.PrepareThread(ctx, owner, projectID, role.ID, role.Version, requestID, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err := store.BindThread(ctx, owner, projectID, role.ID, role.Version, requestID, "thread-fixed"); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, projectID, "archive", "", Change{RequestID: uuid.NewString(), Revision: 2}); err != nil {
		t.Fatal(err)
	}
	if err := store.PrepareThread(ctx, owner, projectID, role.ID, role.Version, requestID, digest[:]); err != nil {
		t.Fatalf("same intent could not be retried after archive: %v", err)
	}
	if err := store.BindThread(ctx, owner, projectID, role.ID, role.Version, requestID, "thread-fixed"); err != nil {
		t.Fatalf("same binding could not be reconciled after archive: %v", err)
	}
	otherDigest := sha256.Sum256([]byte("changed request"))
	if err := store.PrepareThread(ctx, owner, projectID, role.ID, role.Version, requestID, otherDigest[:]); err != ErrConflict {
		t.Fatalf("reused request ID with changed contents = %v", err)
	}
	if err := store.BindThread(ctx, owner, projectID, role.ID, role.Version, requestID, "thread-other"); err != ErrConflict {
		t.Fatalf("reconciled request ID to another thread = %v", err)
	}
	if err := store.PrepareThread(ctx, owner, projectID, role.ID, role.Version, uuid.NewString(), otherDigest[:]); err != ErrArchived {
		t.Fatalf("new request admitted after archive = %v", err)
	}
}
