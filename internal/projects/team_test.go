package projects

import (
	"crypto/sha256"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectManagerV6MigrationPreservesSameNameRoleAndWork(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{Namespace: "team", Environment: "local", User: "user"}
	ids := []string{}
	for _, name := range []string{"Active", "Archived"} {
		id, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: name})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
		if _, err := store.Apply(ctx, owner, id, "roles", "", Change{RequestID: uuid.NewString(), Name: ManagerName, Soul: "Existing member", Revision: 1}); err != nil {
			t.Fatal(err)
		}
		ws, err := store.Workspace(ctx, owner, id)
		if err != nil {
			t.Fatal(err)
		}
		bindTestThread(t, ctx, store, owner, id, ws.Roles[1].ID, 1, name)
		if _, err := store.OpenWorkItem(ctx, owner, id, ws.Roles[1].ID, name, "", "Existing work", "Verify"); err != nil {
			t.Fatal(err)
		}
		if name == "Archived" {
			if _, err := store.Apply(ctx, owner, id, "archive", "", Change{RequestID: uuid.NewString(), Revision: 2}); err != nil {
				t.Fatal(err)
			}
		}
	}
	before, err := store.List(ctx, owner)
	if err != nil {
		t.Fatal(err)
	}
	tx, err := store.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{dropChannelLinks, `DROP TABLE project_extensions`, `DROP TABLE project_resource_guides`, `DROP TABLE project_connections`, `DROP TABLE project_sources`, `DROP TABLE project_cloud_resources`, `DROP TABLE project_channel_requests`, `DROP TABLE project_channel_routes`, `DROP TABLE project_deliveries`, `DELETE FROM project_role_extensions WHERE role_id IN (SELECT role_id FROM project_team WHERE manager=1)`, `DELETE FROM project_role_versions WHERE id IN (SELECT role_id FROM project_team WHERE manager=1)`, `DROP TABLE project_decisions`, `DROP TABLE project_assignments`, `DROP TABLE project_team`, `PRAGMA user_version=6`} {
		if _, err := tx.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	if err := verifyVersion(tx, 6); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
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
	for index, id := range ids {
		ws, err := store.Workspace(ctx, owner, id)
		if err != nil || ws.Project != before[index] || len(ws.Roles) != 2 || !ws.Roles[0].Manager || ws.Roles[1].Manager || ws.Roles[1].Soul != "Existing member" {
			t.Fatal(ws, err)
		}
		page, err := store.ThreadPage(ctx, owner, id, 10, "")
		if err != nil || len(page.Threads) != 1 || page.Threads[0].Manager || page.Threads[0].WorkItemID != "" {
			t.Fatal(page, err)
		}
		if item, err := store.ThreadWorkItem(ctx, owner, id, page.Threads[0].RoleID, page.Threads[0].ThreadID); err != nil || item.ID == "" {
			t.Fatal("lost work", err)
		}
	}
}

func TestProjectManagerAuthorityAndAssignmentRecovery(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{Namespace: "team", Environment: "local", User: "user"}
	other := owner
	other.User = "other"
	create := func(name string) Workspace {
		t.Helper()
		id, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: name})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := store.Apply(ctx, owner, id, "roles", "", Change{RequestID: uuid.NewString(), Name: "Reviewer", Soul: "Review", Revision: 1, WorkerAgents: []string{"codex"}}); err != nil {
			t.Fatal(err)
		}
		if _, err := store.Apply(ctx, owner, id, "repositories", "", Change{RequestID: uuid.NewString(), Name: "Core", Path: t.TempDir(), Revision: 2}); err != nil {
			t.Fatal(err)
		}
		ws, err := store.Workspace(ctx, owner, id)
		if err != nil {
			t.Fatal(err)
		}
		bindTestThread(t, ctx, store, owner, id, ws.Roles[0].ID, 1, name)
		return ws
	}
	ws := create("source")
	if !ws.Roles[0].Manager || ws.Roles[0].Name != "Manager Redi" {
		t.Fatalf("unexpected default manager: %q", ws.Roles[0].Name)
	}
	foreign := create("foreign")
	project, role, repo := ws.Project.ID, ws.Roles[1].ID, ws.Repositories[0]
	bindTestThread(t, ctx, store, owner, project, role, 1, "ordinary")
	for _, source := range []string{"ordinary", "foreign"} {
		if store.RecordDecision(ctx, owner, project, source, "decision", "keep") == nil {
			t.Fatal("forged decision", source)
		}
	}
	for range 2 {
		if err := store.RecordDecision(ctx, owner, project, "source", "decision", "keep"); err != nil {
			t.Fatal(err)
		}
	}
	if store.RecordDecision(ctx, owner, project, "source", "decision", "rewrite") == nil {
		t.Fatal("rewrote decision")
	}
	decisions, err := store.Decisions(ctx, other, project, 10, 0)
	if err != nil || len(decisions) != 0 {
		t.Fatal("leaked decisions", decisions, err)
	}
	for _, source := range []string{"ordinary", "foreign", "source"} {
		request := uuid.NewString()
		digest := sha256.Sum256([]byte(request))
		if err := store.PrepareThread(ctx, owner, project, role, 1, request, digest[:]); err != nil {
			t.Fatal(err)
		}
		repository := repo.ID
		if source == "source" {
			repository = foreign.Repositories[0].ID
		}
		scoped := WithAssignment(ctx, Assignment{Source: source, Repository: repository, Goal: "Check", Criteria: "Pass"})
		if err := store.BindThread(scoped, owner, project, role, 1, request, "invalid"); err == nil {
			t.Fatal("invalid assignment", source)
		}
		if _, found, err := store.Thread(ctx, owner, "invalid"); err != nil || found {
			t.Fatal("partial binding", err)
		}
	}
	for _, target := range []string{"one", "two"} {
		scoped := WithAssignment(ctx, Assignment{Source: "source", Repository: repo.ID, Goal: target, Criteria: "Pass"})
		request := bindTestThread(t, scoped, store, owner, project, role, 1, target)
		if err := store.BindThread(scoped, owner, project, role, 1, request, target); err != nil {
			t.Fatal(err)
		}
		if err := store.ClaimAssignment(ctx, target, request); err != nil {
			t.Fatal(err)
		}
		if err := store.ClaimAssignment(ctx, target, request); !errors.Is(err, ErrConflict) {
			t.Fatal("repeat launch", err)
		}
		item, err := store.ThreadWorkItem(ctx, owner, project, role, target)
		if err != nil || item.AssignmentStatus != "running" || item.ExecutionThread != target || item.SourceThread != "source" {
			t.Fatal(item, err)
		}
		if store.ManagerAccept(ctx, owner, project, "source", item.ID, "", "in flight") == nil || store.UpdateWork(ctx, owner, project, "source", item.ID, "Change", "Goal", 3) == nil {
			t.Fatal("running assignment overwritten")
		}
		if target == "one" {
			if err := store.FinishAssignment(ctx, target, request, "completed", "role report"); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := store.RecoverWorkerObservation(ctx); err != nil {
		t.Fatal(err)
	}
	items, err := store.WorkItems(ctx, owner, project)
	if err != nil || len(items) != 2 {
		t.Fatal(items, err)
	}
	var accepted, interrupted WorkItem
	for _, item := range items {
		if item.Update == "" || store.MarkWorkSeen(ctx, other, project, item.ID, item.Update) == nil || store.MarkWorkSeen(ctx, owner, foreign.Project.ID, item.ID, item.Update) == nil {
			t.Fatal("missing or incorrectly scoped progress", item)
		}
		for range 2 {
			if err := store.MarkWorkSeen(ctx, owner, project, item.ID, item.Update); err != nil {
				t.Fatal(err)
			}
		}
		if current, err := store.ProjectWorkItem(ctx, owner, project, item.ID); err != nil || current.Update != "" {
			t.Fatal("stale notification", current, err)
		}
		if item.Goal == "two" {
			interrupted = item
			if item.AssignmentStatus != "unknown" || item.AssignmentSummary != "" || store.ManagerAccept(ctx, owner, project, "source", item.ID, "", "unknown") == nil {
				t.Fatal(item)
			}
			continue
		}
		if item.AssignmentSummary != "role report" || item.AssignmentStatus != "completed" {
			t.Fatal(item)
		}
		for _, source := range []string{"ordinary", "foreign"} {
			if store.ManagerAccept(ctx, owner, project, source, item.ID, "", "wrong") == nil {
				t.Fatal(source)
			}
		}
		if err := store.ManagerAccept(ctx, owner, project, "source", item.ID, "", "checked"); err != nil {
			t.Fatal(err)
		}
		verified, err := store.RoleWorkItem(ctx, owner, project, role, item.ID)
		if err != nil || verified.Status != "verified" || verified.AcceptedThread != "source" || verified.Update == "" || verified.Update == item.Update {
			t.Fatal(verified, err)
		}
		if err := store.MarkWorkSeen(ctx, owner, project, item.ID, item.Update); !errors.Is(err, ErrConflict) {
			t.Fatal("previous read hid a newer acceptance", err)
		}
		accepted = verified
	}
	foreignItem, err := store.OpenWorkItem(ctx, owner, foreign.Project.ID, foreign.Roles[0].ID, "foreign", "", "API contract", "Reviewed")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.ManagerAccept(ctx, owner, foreign.Project.ID, "foreign", foreignItem, "", "Reviewed"); err != nil {
		t.Fatal(err)
	}
	for _, refs := range [][]WorkDependency{{{Item: accepted.ID, Run: "stale"}}, {{Item: accepted.ID}, {Item: accepted.ID}}, {{Item: interrupted.ID}}, {{Item: foreignItem}}} {
		request := uuid.NewString()
		digest := sha256.Sum256([]byte(request))
		if err := store.PrepareThread(ctx, owner, project, role, 1, request, digest[:]); err != nil {
			t.Fatal(err)
		}
		scoped := WithAssignment(ctx, Assignment{Source: "source", Goal: "Implement", Criteria: "Pass", Dependencies: refs})
		if err := store.BindThread(scoped, owner, project, role, 1, request, "rejected"); err == nil {
			t.Fatal("invalid prerequisites", refs)
		}
	}
	scoped := WithAssignment(ctx, Assignment{Source: "source", Goal: "Implement", Criteria: "Pass", Dependencies: []WorkDependency{{Item: accepted.ID}}})
	bindTestThread(t, scoped, store, owner, project, role, 1, "dependent")
	dependent, err := store.ThreadWorkItem(ctx, owner, project, role, "dependent")
	if err != nil || len(dependent.Dependencies) != 1 || dependent.Dependencies[0].Item != accepted.ID || dependent.Update != "" || dependent.RepositoryID != "" {
		t.Fatal("incorrect reference or inherited authority", dependent, err)
	}
	bindTestThread(t, WithWorkItemCreation(ctx, interrupted.ID), store, owner, project, role, 1, "resume")
	for _, thread := range []string{"ordinary", "source", "dependent"} {
		if store.SubmitAssignmentReport(ctx, owner, project, role, thread, "unrelated") == nil {
			t.Fatal("unrelated report", thread)
		}
	}
	if store.SubmitAssignmentReport(ctx, other, project, role, "resume", "other") == nil {
		t.Fatal("wrong owner")
	}
	for range 2 {
		if err := store.SubmitAssignmentReport(ctx, owner, project, role, "resume", "Reviewed remaining work"); err != nil {
			t.Fatal(err)
		}
	}
	if store.SubmitAssignmentReport(ctx, owner, project, role, "resume", "replaced report") == nil || store.SubmitAssignmentReport(ctx, owner, project, role, "two", "Reviewed remaining work") == nil {
		t.Fatal("rewrote report")
	}
	resumed, err := store.ProjectWorkItem(ctx, owner, project, interrupted.ID)
	if err != nil || resumed.AssignmentStatus != "unknown" || resumed.Report != "Reviewed remaining work" || resumed.ReportThread != "resume" || resumed.Status != "open" || resumed.Update == "" {
		t.Fatal(resumed, err)
	}
	if err := store.ManagerAccept(ctx, owner, project, "source", resumed.ID, "", "Reviewed the follow-up report"); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "archive", "", Change{RequestID: uuid.NewString(), Revision: 3}); err != nil {
		t.Fatal(err)
	}
	if store.RecordDecision(ctx, owner, project, "source", "post-archive", "no") == nil {
		t.Fatal("archived decision")
	}
}
