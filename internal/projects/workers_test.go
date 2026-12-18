package projects

import (
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectWorkerReservationRecoveryAndRoleReceipts(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{User: "owner", Environment: "environment", Namespace: "namespace"}
	other := owner
	other.User = "other"
	apply := func(project, action, object string, c Change) string {
		t.Helper()
		c.RequestID = uuid.NewString()
		id, err := store.Apply(ctx, owner, project, action, object, c)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	project := apply("", "create", "", Change{Name: "Alpha"})
	foreignProject := apply("", "create", "", Change{Name: "Beta"})
	apply(project, "roles", "", Change{Revision: 1, Name: "Developer", Soul: "Build", WorkerAgents: []string{"claude_code"}})
	ws, _ := store.Workspace(ctx, owner, project)
	role := ws.Roles[1].ID
	apply(project, "roles", "", Change{Revision: 2, Name: "Reviewer", Soul: "Review"})
	ws, _ = store.Workspace(ctx, owner, project)
	var foreignRole string
	for _, r := range ws.Roles {
		if r.ID != role {
			foreignRole = r.ID
		}
	}
	repo := t.TempDir()
	apply(project, "repositories", "", Change{Revision: 3, Name: "repo", Path: repo})
	bindTestThread(t, ctx, store, owner, project, role, 1, "source")
	bindTestThread(t, ctx, store, owner, project, foreignRole, 1, "unrelated")
	work := WorkerRun{ID: "work-1", ProjectID: project, RoleID: role, ThreadID: "source", WorkerID: "claude_code", Task: "review"}
	repos, err := store.WorkerRepositories(ctx, owner, project)
	if err != nil || len(repos) != 1 {
		t.Fatal(repos, err)
	}
	work.RepositoryID = repos[0].ID
	work.WorkItemID, err = store.OpenWorkItem(ctx, owner, project, role, "source", work.RepositoryID, "Review", "Check evidence")
	if err != nil {
		t.Fatal(err)
	}
	bindTestThread(t, WithWorkItemCreation(ctx, work.WorkItemID), store, owner, project, role, 1, "next")
	reserve := func(principal session.PersonalDataOwner, record WorkerRun, cwd string) error {
		return store.ReserveWorker(ctx, principal, record, "turn", "run", "call", "fixture", cwd)
	}
	for _, bad := range []WorkerRun{{ID: "wrong", ProjectID: foreignProject, RoleID: role, ThreadID: "source", WorkerID: "claude_code"}, {ID: "wrong", ProjectID: project, RoleID: foreignRole, ThreadID: "source", WorkerID: "claude_code"}, {ID: "wrong", ProjectID: project, RoleID: role, ThreadID: "source", WorkerID: "other"}} {
		if err := reserve(owner, bad, repo); !errors.Is(err, ErrConflict) {
			t.Fatalf("invalid scope: %v", err)
		}
	}
	if reserve(other, work, repo) == nil || reserve(owner, work, t.TempDir()) == nil {
		t.Fatal("wrong owner or repo admitted")
	}
	if err := reserve(owner, work, repo); err != nil {
		t.Fatal(err)
	}
	work.ID = "second-id"
	if err := reserve(owner, work, repo); !errors.Is(err, ErrConflict) {
		t.Fatal("replay admitted", err)
	}
	if err := store.WorkerStarted(ctx, "work-1"); err != nil {
		t.Fatal(err)
	}
	store.SetWorkerProcess("work-1", "model", 1, 1234)
	if ready, err := store.HasWorkerReport(ctx, owner, project, role, "next"); err != nil || ready {
		t.Fatal("report available before settlement", err)
	}
	items, err := store.ActiveWorkers(ctx, owner, project)
	if err != nil || len(items) != 1 || items[0].Status != "running" {
		t.Fatal(items, err)
	}
	progress := items[0].Progress
	if progress == nil || progress.PID != 1234 || progress.Wait(ctx, "stale") {
		t.Fatal("invalid progress")
	}
	store.WorkerOutputChanged("work-1")
	if !progress.Wait(ctx, progress.Revision) {
		t.Fatal("missed output revision")
	}
	store.SetWorkerProgress("work-1", "", 0)
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := store.RecoverWorkerObservation(ctx); err != nil {
		t.Fatal(err)
	}
	if ready, err := store.HasWorkerReport(ctx, owner, project, role, "next"); err != nil || !ready {
		t.Fatal("lost recovered report", err)
	}
	items, err = store.WorkerInbox(ctx, owner, project, role, "next")
	if err != nil || len(items) != 1 || items[0].Status != "unknown" || items[0].ThreadID != "source" {
		t.Fatal(items, err)
	}
	if store.SettleWorker(ctx, "work-1", "completed", "late result") == nil || reserve(owner, work, repo) == nil {
		t.Fatal("unknown effect was overwritten or replayed")
	}
	if err := store.SettleWorker(ctx, "work-1", "unknown", items[0].Notice); err != nil {
		t.Fatal("exact settlement retry rejected", err)
	}
	if !errors.Is(store.SettleWorker(ctx, "work-1", "unknown", "different facts"), ErrConflict) {
		t.Fatal("settlement allowed replacement facts")
	}
	if reports, err := store.WorkerInbox(ctx, other, project, role, "next"); err != nil || len(reports) != 0 {
		t.Fatal("foreign inbox", reports, err)
	}
	if store.AcknowledgeWorker(ctx, owner, project, role, "unrelated", "work-1") == nil || store.AcknowledgeWorker(ctx, other, project, role, "next", "work-1") == nil {
		t.Fatal("foreign role acknowledged")
	}
	for range 2 {
		if err := store.AcknowledgeWorker(ctx, owner, project, role, "next", "work-1"); err != nil {
			t.Fatal(err)
		}
	}
	if reports, err := store.WorkerInbox(ctx, owner, project, role, "next"); err != nil || len(reports) != 0 {
		t.Fatal(reports, err)
	}
	patch := Change{Name: "Developer", Soul: "Build", Revision: 4, RequestID: uuid.NewString()}
	if _, err := store.Apply(ctx, owner, project, "roles", role, patch); err != nil {
		t.Fatal(err)
	}
	patch.WorkerAgents = []string{}
	if _, err := store.Apply(ctx, owner, project, "roles", role, patch); !errors.Is(err, ErrConflict) {
		t.Fatal("clear and preserve had the same request identity", err)
	}
}
