package projects

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectExecutionQueue(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 8*time.Second)
	defer cancel()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "one"}
	create := func(name string) []WorkerRun {
		t.Helper()
		project, err := store.Apply(ctx, owner, "", "create", "", Change{WorkerAgents: []string{"codex"}, Name: name, RequestID: uuid.NewString()})
		if err != nil {
			t.Fatal(err)
		}
		policy := ExecutionPolicy{Default: WorkerPreference{Mode: "auto"}, Concurrent: 1}
		if _, err = store.Apply(ctx, owner, project, "execution", "", Change{RequestID: uuid.NewString(), Revision: 1, Execution: &policy}); err != nil {
			t.Fatal(err)
		}
		if _, err = store.Apply(ctx, owner, project, "repositories", "", Change{Name: "Code", Path: t.TempDir(), Revision: 2, RequestID: uuid.NewString()}); err != nil {
			t.Fatal(err)
		}
		workspace, err := store.Workspace(ctx, owner, project)
		if err != nil {
			t.Fatal(err)
		}
		role := workspace.Roles[0].ID
		var runs []WorkerRun
		for range 4 {
			thread := uuid.NewString()
			bindTestThread(t, ctx, store, owner, project, role, 1, thread)
			item, err := store.OpenWorkItem(ctx, owner, project, role, thread, workspace.Repositories[0].ID, "Implement", "Verify")
			if err != nil {
				t.Fatal(err)
			}
			runs = append(runs, WorkerRun{ID: "worker_" + uuid.NewString(), ProjectID: project, RoleID: role, ThreadID: thread, WorkerID: "codex", RepositoryID: workspace.Repositories[0].ID, WorkItemID: item})
		}
		return runs
	}
	runs := create("Busy")
	independent := create("Available")[0]
	workspace, err := store.Workspace(ctx, owner, runs[0].ProjectID)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.ReserveWorker(ctx, owner, runs[0], "turn", "run", "call", "v1", workspace.Repositories[0].Path); err != nil {
		t.Fatal(err)
	}
	type admission struct {
		id      string
		release func()
		err     error
	}
	results := make(chan admission, 3)
	for i := range runs {
		runs[i].RouteRevision = &workspace.Execution.Revision
	}
	for _, run := range runs[1:] {
		go func() {
			release, err := store.WaitWorkerSlot(ctx, owner, run, "dispatch", "run", 2)
			results <- admission{run.ID, release, err}
		}()
		for {
			items, err := store.WorkItems(ctx, owner, run.ProjectID)
			if err != nil {
				t.Fatal(err)
			}
			found := false
			for _, item := range items {
				if item.Queued != nil && item.Queued.ID == run.ID && item.ID == run.WorkItemID && item.Status == "open" && item.LastRun == "" {
					found = true
				}
			}
			if found {
				rows, err := store.WorkerHandoffs(ctx, owner, run.ProjectID, run.ThreadID)
				if err != nil || len(rows) != 1 || rows[0].ID != run.ID || rows[0].Status != "queued" || rows[0].TurnID != "dispatch" {
					t.Fatal("wrong queued handoff", rows, err)
				}
				break
			}
			time.Sleep(10 * time.Millisecond)
		}
	}
	if _, err := store.WaitWorkerSlot(ctx, owner, runs[1], "dispatch", "run", 2); !errors.Is(err, ErrConflict) {
		t.Fatal("duplicate admission", err)
	}
	other := owner
	other.User = "two"
	if store.CancelWaitingWorker(other, runs[0].ProjectID, runs[2].ID) || store.CancelWaitingWorker(owner, independent.ProjectID, runs[2].ID) || !store.CancelWaitingWorker(owner, runs[0].ProjectID, runs[2].ID) {
		t.Fatal("incorrect cancellation authority")
	}
	if result := <-results; result.id != runs[2].ID || !errors.Is(result.err, context.Canceled) {
		t.Fatal("cancellation", result.err)
	}
	release, err := store.WaitWorkerSlot(ctx, owner, independent, "dispatch", "run", 2)
	if err != nil {
		t.Fatal("unrelated project blocked", err)
	}
	release()
	// Changing a model while waiting must not retarget any queued request.
	if _, err := store.Apply(ctx, owner, runs[0].ProjectID, "roles", runs[0].RoleID, Change{Revision: workspace.Project.Revision, RequestID: uuid.NewString(), Models: &RoleModels{Agent: "codex", Worker: "next"}}); err != nil {
		t.Fatal(err)
	}
	if err := store.SettleWorker(ctx, runs[0].ID, "completed", "done"); err != nil {
		t.Fatal(err)
	}
	for _, index := range []int{1, 3} {
		result := <-results
		if result.id != runs[index].ID || result.err != nil || store.CancelWaitingWorker(owner, runs[0].ProjectID, result.id) {
			t.Fatal("queue order or stale cancellation", result.id, result.err)
		}
		if index == 1 {
			w := runs[index]
			w.RouteRevision = &workspace.Execution.Revision
			if err := store.ReserveWorker(ctx, owner, w, "dispatch", "run", "call", "v1", workspace.Repositories[0].Path); err != nil {
				t.Fatal(err)
			}
			if err := store.SettleWorker(ctx, w.ID, "completed", "done"); err != nil {
				t.Fatal(err)
			}
			items, err := store.WorkItems(ctx, owner, w.ProjectID)
			if err != nil {
				t.Fatal(err)
			}
			for _, item := range items {
				if item.ID == w.WorkItemID && item.WorkerModel != "" {
					t.Fatal("queued model changed", item.WorkerModel)
				}
			}
		}
		result.release()
	}
	if active, err := store.ActiveWorkers(ctx, owner, runs[0].ProjectID); err != nil || len(active) != 0 {
		t.Fatal("queued work started a process", active, err)
	}
}

func TestProjectExecutionMigrationAndAdmission(t *testing.T) {
	ctx := t.Context()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "owner"}
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{WorkerAgents: []string{"codex"}, RequestID: uuid.NewString(), Name: "Migration"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.db.Exec(dropExecution + `PRAGMA user_version=14`); err != nil {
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
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil || workspace.Project.Name != "Migration" || workspace.Execution.Concurrent != 8 || workspace.Execution.Default.Mode != "auto" {
		t.Fatal(workspace, err)
	}
	role := workspace.Roles[0].ID
	if workspace.Roles[0].Models.Agent != "" {
		t.Fatal("ambiguous upgrade selected a worker")
	}
	if _, err = store.Apply(ctx, owner, project, "roles", role, Change{Revision: 1, RequestID: uuid.NewString(), Models: &RoleModels{Agent: "codex"}}); err != nil {
		t.Fatal(err)
	}
	policy := ExecutionPolicy{Default: WorkerPreference{Mode: "auto"}, Concurrent: 1, PerDay: 2}
	save := func(revision int64) error {
		_, err := store.Apply(ctx, owner, project, "execution", "", Change{Revision: revision, RequestID: uuid.NewString(), Execution: &policy})
		return err
	}
	if err = save(2); err != nil || !errors.Is(save(2), ErrConflict) {
		t.Fatal(err)
	}
	policy.Default.Mode = "fixed"
	if !errors.Is(save(3), ErrInvalid) {
		t.Fatal("project pin overridden")
	}
	policy.Default.Mode = "auto"
	if _, err = store.Apply(ctx, owner, project, "repositories", "", Change{Name: "Code", Path: t.TempDir(), Revision: 3, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	workspace, err = store.Workspace(ctx, owner, project)
	if err != nil || workspace.Roles[0].Models.Agent != "codex" || workspace.Execution.Revision != 3 {
		t.Fatal(err)
	}
	repo := workspace.Repositories[0]
	for _, thread := range []string{"first", "second", "third"} {
		bindTestThread(t, ctx, store, owner, project, role, 1, thread)
		id, err := store.OpenWorkItem(ctx, owner, project, role, thread, repo.ID, "Change", "Test")
		if err != nil {
			t.Fatal(err)
		}
		reserve := func(worker string) error {
			return store.ReserveWorker(ctx, owner, WorkerRun{ID: thread, ProjectID: project, RoleID: role, ThreadID: thread, WorkerID: worker, RepositoryID: repo.ID, WorkItemID: id}, "turn", "run", "call", "v1", repo.Path)
		}
		if !errors.Is(reserve("pi"), ErrConflict) {
			t.Fatal("ignored pin")
		}
		if thread == "second" {
			if !errors.Is(reserve("codex"), ErrCapacity) {
				t.Fatal("ignored capacity")
			}
			if err := store.SettleWorker(ctx, "first", "interrupted", "cancelled"); err != nil {
				t.Fatal(err)
			}
		}
		if thread == "third" {
			if !errors.Is(reserve("codex"), ErrBudget) {
				t.Fatal("ignored budget")
			}
		} else if err := reserve("codex"); err != nil {
			t.Fatal(err)
		}
	}
}

func TestProjectDocumentRevisionAndRevocation(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "env", User: "owner"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{WorkerAgents: []string{"codex"}, RequestID: uuid.NewString(), Name: "Reader"})
	if err != nil {
		t.Fatal(err)
	}
	text := strings.Repeat("界", 3000)
	if _, err := store.Apply(ctx, owner, project, "materials", "", Change{RequestID: uuid.NewString(), Name: "Rules", Revision: 1, Material: &MaterialInput{Kind: "document", Text: text}}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	first := workspace.Materials[0]
	if _, data, err := store.WorkerMaterialText(ctx, owner, project, first.ID, first.Digest, len(text)-1); !errors.Is(err, ErrMaterialBudget) || data != nil {
		t.Fatal("oversized material was silently truncated", err)
	}
	if item, data, err := store.WorkerMaterialText(ctx, owner, project, first.ID, first.Digest, len(text)); err != nil || item.ID != first.ID || string(data) != text {
		t.Fatal("incomplete Worker source", err)
	}
	var result string
	for offset := 0; offset < len(text); {
		value, err := store.MaterialPage(ctx, owner, project, first.ID, first.Digest, offset)
		if err != nil {
			t.Fatal(err)
		}
		part := value.(map[string]any)
		result += part["text"].(string)
		offset = part["next_offset"].(int)
	}
	if result != text {
		t.Fatal("page boundary split text")
	}
	change := Change{RequestID: uuid.NewString(), Revision: 2, Name: first.Name, PreviousDigest: first.Digest, Material: &MaterialInput{Kind: "document", Text: "revised"}}
	if _, err = store.Apply(ctx, owner, project, "revise", first.ID, change); err != nil {
		t.Fatal(err)
	}
	change.Revision, change.RequestID = 3, uuid.NewString()
	if _, err = store.Apply(ctx, owner, project, "revise", first.ID, change); !errors.Is(err, ErrConflict) {
		t.Fatal("stale edit", err)
	}
	if _, err = store.MaterialPage(ctx, owner, project, first.ID, first.Digest, 0); !errors.Is(err, ErrConflict) {
		t.Fatal("stale version")
	}
	updated, err := store.Workspace(ctx, owner, project)
	if err != nil || updated.Materials[0].ID != first.ID {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, project, "local-remove", first.ID, Change{RequestID: uuid.NewString(), Revision: 3}); err != nil {
		t.Fatal(err)
	}
	if _, err = store.MaterialPage(ctx, owner, project, first.ID, updated.Materials[0].Digest, 0); !errors.Is(err, ErrMissing) {
		t.Fatal("revoked document visible")
	}
}
