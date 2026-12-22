package projects

import (
	"crypto/sha256"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectDeliveryScopeMigrationAndEvidence(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "reader"}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{WorkerAgents: []string{"codex"}, RequestID: uuid.NewString(), Name: "Shop"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "repositories", "", Change{RequestID: uuid.NewString(), Name: "API", Path: t.TempDir(), Revision: 1}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role, repo := workspace.Roles[0].ID, workspace.Repositories[0]
	bindTestThread(t, ctx, store, owner, project, role, 1, "source")
	brief := Delivery{Goal: "Prevent duplicates", Criteria: "Regression passes", Repository: repo.ID, Workers: []string{"codex"}}
	bindTestThread(t, WithDelivery(ctx, brief), store, owner, project, role, 1, "legacy")
	if _, err := store.db.Exec(dropDeliveryScopes + `PRAGMA user_version=13`); err != nil {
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
	legacy, err := store.ThreadWorkItem(ctx, owner, project, role, "legacy")
	if err != nil || legacy.Goal != brief.Goal || legacy.Scope != nil || legacy.HasEvidence {
		t.Fatal(legacy, err)
	}
	attempt := WorkerRun{ID: uuid.NewString(), ThreadID: "legacy", WorkItemID: legacy.ID, ProjectID: project, RoleID: role, RepositoryID: repo.ID, WorkerID: "codex", Task: brief.Goal}
	if err := store.ReserveWorker(ctx, owner, attempt, "turn", "run", "call", "v1", repo.Path); !errors.Is(err, ErrConflict) {
		t.Fatal("legacy authorization reused", err)
	}
	models := RoleModels{Agent: "codex", Worker: "fixture"}
	if _, err := store.Apply(ctx, owner, project, "roles", role, Change{Revision: 2, RequestID: uuid.NewString(), Models: &models}); err != nil {
		t.Fatal(err)
	}
	brief.WorkerModel = "fixture"
	brief.Scope = &DeliveryScope{SourceThread: "source", Baseline: strings.Repeat("a", 40), Worker: "codex", Version: "v1", Reason: "available", Expires: time.Now().Add(time.Minute).UnixMilli()}
	var attempts []WorkerRun
	for _, thread := range []string{"first", "second"} {
		bindTestThread(t, WithDelivery(ctx, brief), store, owner, project, role, 1, thread)
		item, err := store.ThreadWorkItem(ctx, owner, project, role, thread)
		if err != nil || item.ExecutionThread != thread || item.SourceThread != "source" || item.WorkerModel != "fixture" || item.Scope == nil || *item.Scope != *brief.Scope {
			t.Fatal(item, err)
		}
		attempt := WorkerRun{ID: uuid.NewString(), ThreadID: thread, WorkItemID: item.ID, ProjectID: project, RoleID: role, RepositoryID: repo.ID, WorkerID: "codex", Task: brief.Goal}
		reserve := func(version string) error {
			return store.ReserveWorker(ctx, owner, attempt, attempt.ID, attempt.ID, attempt.ID, version, repo.Path)
		}
		if !errors.Is(reserve("v1"), ErrConflict) {
			t.Fatal("approved model silently dropped")
		}
		attempt.WorkerModel = brief.WorkerModel
		if !errors.Is(reserve("other"), ErrConflict) {
			t.Fatal("wrong CLI version admitted")
		}
		if err := reserve("v1"); err != nil {
			t.Fatal(err)
		}
		if err := store.WorkerStarted(ctx, attempt.ID); err != nil {
			t.Fatal(err)
		}
		attempts = append(attempts, attempt)
	}
	for index, attempt := range attempts {
		proof := DeliveryEvidence{RunID: attempt.ID, Command: "test", Output: "checked", ExitCode: index}
		if index == 0 && !errors.Is(store.RecordDeliveryEvidence(ctx, proof), ErrInvalid) {
			t.Fatal("empty patch certified")
		}
		proof.Patch = "+change in " + attempt.ThreadID
		if err := store.RecordDeliveryEvidence(ctx, proof); err != nil {
			t.Fatal(err)
		}
		if err := store.SettleWorker(ctx, attempt.ID, "completed", "reported"); err != nil {
			t.Fatal(err)
		}
		if store.RecordDeliveryEvidence(ctx, proof) == nil {
			t.Fatal("overwrote a completed check")
		}
		other := owner
		other.User = "other"
		if _, err := store.DeliveryEvidence(ctx, other, project, attempt.WorkItemID); !errors.Is(err, ErrMissing) {
			t.Fatal("foreign evidence", err)
		}
		stored, err := store.DeliveryEvidence(ctx, owner, project, attempt.WorkItemID)
		if err != nil || stored.Patch != proof.Patch || len(stored.Digest) != 64 || stored.ExitCode != index {
			t.Fatal(stored, err)
		}
		if err := store.RecordWorkOutputRead(ctx, owner, project, role, attempt.ThreadID, attempt.ID, 1); err != nil {
			t.Fatal(err)
		}
		if err := store.AcknowledgeWorker(ctx, owner, project, role, attempt.ThreadID, attempt.ID); err != nil {
			t.Fatal(err)
		}
		err = store.AcceptWorkItem(ctx, owner, project, role, attempt.ThreadID, attempt.ID, "reviewed")
		if index == 0 && err != nil || index == 1 && !errors.Is(err, ErrConflict) {
			t.Fatalf("check exit %d: %v", index, err)
		}
		if index == 1 && store.ManagerAccept(ctx, owner, project, "source", attempt.WorkItemID, attempt.ID, "reviewed") == nil {
			t.Fatal("manager accepted failed test")
		}
		claim := func(digest string) error {
			return store.ClaimPatch(ctx, owner, project, attempt.WorkItemID, attempt.ID, digest, brief.Scope.Baseline, repo.ID, repo.Path)
		}
		if claim("stale") == nil || (claim(stored.Digest) == nil) != (index == 0) || claim(stored.Digest) == nil {
			t.Fatal("invalid application claim")
		}
		if index == 0 {
			if receipt, err := store.DeliveryEvidence(ctx, owner, project, attempt.WorkItemID); err != nil || receipt.Application != "unknown" {
				t.Fatal(receipt, err)
			}
			if err := store.PatchApplied(ctx, attempt.ID); err != nil || claim(stored.Digest) == nil {
				t.Fatal(err)
			}
			if receipt, err := store.DeliveryEvidence(ctx, owner, project, attempt.WorkItemID); err != nil || receipt.Application != "applied" {
				t.Fatal(receipt, err)
			}
		}
	}
}

func TestProjectExpiredDeliveryRenewal(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "owner"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{WorkerAgents: []string{"codex"}, RequestID: uuid.NewString(), Name: "Renew"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, project, "repositories", "", Change{RequestID: uuid.NewString(), Name: "API", Path: t.TempDir(), Revision: 1}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role, repo := workspace.Roles[0].ID, workspace.Repositories[0]
	bindTestThread(t, ctx, store, owner, project, role, 1, "source")
	brief := Delivery{Repository: repo.ID, Goal: "Build", Criteria: "Test", Workers: []string{"codex"}, Scope: &DeliveryScope{Baseline: strings.Repeat("a", 40), SourceThread: "source", Worker: "codex", Version: "v1", Expires: nowUnixMilli() + 60000}}
	bindTestThread(t, WithDelivery(ctx, brief), store, owner, project, role, 1, "job")
	item, err := store.ThreadWorkItem(ctx, owner, project, role, "job")
	if err != nil {
		t.Fatal(err)
	}
	run := WorkerRun{ID: uuid.NewString(), WorkItemID: item.ID, RoleID: role, WorkerID: "codex", ThreadID: "job", ProjectID: project, RepositoryID: repo.ID}
	if err = store.ReserveWorker(ctx, owner, run, "turn", "run", "call", "v1", repo.Path); err != nil {
		t.Fatal(err)
	}
	if err = store.WorkerStarted(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	if err = store.RecordDeliveryEvidence(ctx, DeliveryEvidence{RunID: run.ID, ExitCode: -1, Patch: "+partial"}); err != nil {
		t.Fatal(err)
	}
	if err = store.SettleWorker(ctx, run.ID, "interrupted", "stopped"); err != nil {
		t.Fatal(err)
	}
	proof, err := store.DeliveryEvidence(ctx, owner, project, item.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.RenewDelivery(ctx, owner, project, item.ID, run.ID, proof.Digest, brief.Scope.Expires); err == nil {
		t.Fatal("renewed live grant")
	}
	if _, err = store.db.Exec(dropHandoffs + `UPDATE project_delivery_scopes SET expires=1; PRAGMA user_version=15`); err != nil {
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
	// The v24 upgrade also granted Redi, so confirm the original agent before renewal.
	if _, err = store.Apply(ctx, owner, project, "roles", role, Change{Revision: workspace.Project.Revision, RequestID: uuid.NewString(), Models: &RoleModels{Agent: "codex"}}); err != nil {
		t.Fatal(err)
	}
	foreign := owner
	foreign.User = "other"
	if _, err = store.RenewDelivery(ctx, foreign, project, item.ID, run.ID, proof.Digest, 1); err == nil {
		t.Fatal("foreign renewal")
	}
	if _, err = store.RenewDelivery(ctx, owner, project, item.ID, run.ID, "stale", 1); err == nil {
		t.Fatal("wrong digest")
	}
	expires, err := store.RenewDelivery(ctx, owner, project, item.ID, run.ID, proof.Digest, 1)
	if err != nil || expires <= nowUnixMilli() || expires > nowUnixMilli()+1800000 {
		t.Fatal(expires, err)
	}
	if _, err = store.RenewDelivery(ctx, owner, project, item.ID, run.ID, proof.Digest, 1); err == nil {
		t.Fatal("duplicate renewal")
	}
	current, err := store.ProjectWorkItem(ctx, owner, project, item.ID)
	if err != nil || current.LastRun != run.ID || current.Status != "interrupted" || current.Scope.Expires != expires || current.Scope.Baseline != brief.Scope.Baseline {
		t.Fatal(current, err)
	}
}

func TestProjectDeliveryMigrationAndAdmissionFence(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "user"}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{WorkerAgents: []string{"codex"}, RequestID: uuid.NewString(), Name: "Bookshop"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "repositories", "", Change{RequestID: uuid.NewString(), Name: "Books", Path: t.TempDir(), Revision: 1}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role, repo := workspace.Roles[0].ID, workspace.Repositories[0]
	bindTestThread(t, ctx, store, owner, project, role, 1, "planning")
	if _, err := store.db.Exec(dropChannelLinks + `DROP TABLE project_extensions; DROP TABLE project_resource_guides; DROP TABLE project_connections; DROP TABLE project_sources; DROP TABLE project_cloud_resources; DROP TABLE project_channel_requests; DROP TABLE project_channel_routes; DROP TABLE project_deliveries; PRAGMA user_version=7`); err != nil {
		t.Fatal(err)
	}
	reopen := func() {
		t.Helper()
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
		store, err = Open(path)
		if err != nil {
			t.Fatal(err)
		}
	}
	reopen()
	t.Cleanup(func() { store.Close() })
	if binding, found, err := store.Thread(ctx, owner, "planning"); err != nil || !found || binding.Delivery || len(binding.RoleWorkers) < 2 {
		t.Fatal(binding, err)
	}
	if _, err = store.Apply(ctx, owner, project, "roles", role, Change{Revision: workspace.Project.Revision, RequestID: uuid.NewString(), Models: &RoleModels{Agent: "codex"}}); err != nil {
		t.Fatal(err)
	}
	brief := Delivery{Goal: "Prevent duplicates", Criteria: "Test passes", Repository: repo.ID, Workers: []string{"codex"}}
	request := bindTestThread(t, WithDelivery(ctx, brief), store, owner, project, role, 1, "delivery")
	digest := sha256.Sum256([]byte("delivery"))
	other := owner
	other.User = "foreign"
	if _, err := store.DeliveryReceipt(ctx, other, project, request, digest[:]); !errors.Is(err, ErrMissing) {
		t.Fatal("foreign receipt", err)
	}
	if err := store.AdvanceDelivery(ctx, other, project, "delivery", false); !errors.Is(err, ErrConflict) {
		t.Fatal("foreign transition", err)
	}
	if err := store.AdvanceDelivery(ctx, owner, project, "delivery", false); err != nil {
		t.Fatal(err)
	}
	reopen()
	item, err := store.DeliveryReceipt(ctx, owner, project, request, digest[:])
	if err != nil || item.DeliveryStatus != "unknown" || item.Goal != brief.Goal || item.Criteria != brief.Criteria {
		t.Fatal(item, err)
	}
	if err := store.AdvanceDelivery(ctx, owner, project, "delivery", false); !errors.Is(err, ErrConflict) {
		t.Fatal("uncertain admission replayed", err)
	}
	if err := store.AdvanceDelivery(ctx, owner, project, "delivery", true); err != nil {
		t.Fatal(err)
	}
	if store.UpdateWork(ctx, owner, project, "planning", item.ID, "changed", "changed", 2) == nil || store.AcceptWorkItem(ctx, owner, project, role, "delivery", "", "no proof") == nil {
		t.Fatal("changed or accepted an unexecuted reviewed brief")
	}
	bindTestThread(t, WithWorkItemCreation(ctx, item.ID), store, owner, project, role, 1, "follow-up")
	continued, err := store.ThreadWorkItem(ctx, owner, project, role, "follow-up")
	if err != nil || continued.ThreadID != "follow-up" || continued.ExecutionThread != "delivery" || continued.SourceThread != "" {
		t.Fatal(continued, err)
	}
	latest, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "extensions", "", Change{RequestID: uuid.NewString(), Revision: latest.Project.Revision, Skills: []string{"user:/review"}, MCPConnections: []MCPConnectionRef{{ID: "docs", Revision: 1}}, AgentPlugins: []AgentPluginRef{{ID: "notes", Revision: 1}}}); err != nil {
		t.Fatal(err)
	}
	binding, found, err := store.Thread(ctx, owner, "follow-up")
	if err != nil || !found || !binding.Delivery || !slices.Equal(binding.RoleWorkers, brief.Workers) || len(binding.RoleSkills)+len(binding.RoleMCP)+len(binding.RolePlugins) != 0 {
		t.Fatal(binding, err)
	}
	reserve := func(thread, item, agent string) error {
		id := uuid.NewString()
		return store.ReserveWorker(ctx, owner, WorkerRun{ID: id, ThreadID: thread, WorkItemID: item, WorkerID: agent, ProjectID: project, RoleID: role, RepositoryID: repo.ID, Task: "test"}, id, id, id, "version", repo.Path)
	}
	if err := reserve("follow-up", item.ID, "pi"); !errors.Is(err, ErrConflict) {
		t.Fatal("worker outside approved selection", err)
	}
	if err := reserve("follow-up", item.ID, "codex"); err != nil {
		t.Fatal(err)
	}
	sibling, err := store.OpenWorkItem(ctx, owner, project, role, "planning", repo.ID, "Parallel edit", "Test")
	if err != nil {
		t.Fatal(err)
	}
	if err := reserve("planning", sibling, "codex"); !errors.Is(err, ErrConflict) {
		t.Fatal("concurrent edits to one checkout", err)
	}
	if err := store.RecoverWorkerObservation(ctx); err != nil {
		t.Fatal(err)
	}
	if err := reserve("planning", sibling, "codex"); !errors.Is(err, ErrConflict) {
		t.Fatal("unknown worker overlap", err)
	}
}
