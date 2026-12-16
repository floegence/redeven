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
