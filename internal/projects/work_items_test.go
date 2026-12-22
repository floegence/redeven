package projects

import (
	"crypto/sha256"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectConversationMigrationV24(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{User: "owner", Environment: "local", Namespace: "test"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{WorkerAgents: []string{"codex"}, Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "repositories", "", Change{Name: "Library", Path: t.TempDir(), Revision: 1, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role, repo := workspace.Roles[0].ID, workspace.Repositories[0].ID
	bindTestThread(t, ctx, store, owner, project, role, 1, "ordinary")
	original, err := store.OpenWorkItem(ctx, owner, project, role, "ordinary", repo, "Review", "Cite sources")
	if err != nil {
		t.Fatal(err)
	}
	brief := Delivery{Goal: "Build", Criteria: "Tests pass", Repository: repo, Workers: []string{"codex"}}
	bindTestThread(t, WithDelivery(ctx, brief), store, owner, project, role, 1, "restricted")
	if _, err := store.db.Exec(dropConversationWork + `PRAGMA user_version=24`); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	upgraded, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer upgraded.Close()
	limited, err := upgraded.ThreadWorkItem(ctx, owner, project, role, "restricted")
	if err != nil || limited.ExecutionThread != "restricted" || len(limited.Conversations) != 0 {
		t.Fatal("lost delivery scope", limited, err)
	}
	if _, err := upgraded.FollowWork(ctx, owner, project, role, "ordinary", limited.ID); err == nil {
		t.Fatal("ordinary conversation acquired delivery scope")
	}
	if _, err := upgraded.FollowWork(ctx, owner, project, role, "restricted", original); err == nil {
		t.Fatal("delivery acquired unrelated work")
	}
	second, err := upgraded.OpenWorkItem(ctx, owner, project, role, "ordinary", "", "Independent request", "Respond")
	if err != nil {
		t.Fatal(err)
	}
	bindTestThread(t, ctx, upgraded, owner, project, role, 1, "home")
	for _, item := range []string{original, second} {
		if _, err := upgraded.FollowWork(ctx, owner, project, role, "home", item); err != nil {
			t.Fatal(err)
		}
	}
	for _, conversation := range []string{"ordinary", "home"} {
		items, err := upgraded.ConversationWork(ctx, owner, project, role, conversation)
		if err != nil || len(items) != 2 {
			t.Fatal(conversation, items, err)
		}
		item, err := upgraded.ConversationItem(ctx, owner, project, role, conversation, original)
		if err != nil || item.RepositoryID != repo || item.Criteria != "Cite sources" || len(item.Conversations) != 2 {
			t.Fatal("lost original work", item, err)
		}
	}
}

func TestConversationParallelWork(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { store.Close() }()
	owner := session.PersonalDataOwner{User: "owner", Environment: "local", Namespace: "test"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := workspace.Roles[0].ID
	bindTestThread(t, ctx, store, owner, project, role, 1, "origin")
	for _, task := range []string{"design", "review"} {
		item, err := store.OpenConversationWork(ctx, owner, project, role, "origin", "", task, "Cite sources", task)
		if err != nil {
			t.Fatalf("open %s: %v", task, err)
		}
		if replay, err := store.OpenConversationWork(ctx, owner, project, role, "origin", "", task, "Cite sources", task); err != nil || replay != item {
			t.Fatal("open replay", replay, err)
		}
		if _, err := store.OpenConversationWork(ctx, owner, project, role, "origin", "", "changed", "Cite sources", task); !errors.Is(err, ErrConflict) {
			t.Fatal("changed replay", err)
		}
		attempt := WorkerRun{ID: task, ProjectID: project, RoleID: role, ThreadID: "origin", WorkItemID: item, WorkerID: "redi", WorkerModel: "local/model", Task: task}
		if err := store.ReserveWorker(ctx, owner, attempt, "one-turn", "one-run", task, "native", ""); err != nil {
			t.Fatal(err)
		}
	}
	bindTestThread(t, ctx, store, owner, project, role, 1, "unrelated")
	if rows, err := store.WorkerHandoffs(ctx, owner, project, "unrelated"); err != nil || len(rows) != 0 {
		t.Fatal("leaked dispatch across conversations", rows, err)
	}
	other := owner
	other.User = "other"
	if rows, err := store.WorkerHandoffs(ctx, other, project, "origin"); !errors.Is(err, ErrMissing) || len(rows) != 0 {
		t.Fatal("leaked dispatch across owners", rows, err)
	}
	for range 2 {
		if err := store.AddWorkerReviewNote(ctx, owner, project, role, "origin", "design", "effect-1", "Review the new constraint"); err != nil {
			t.Fatal(err)
		}
	}
	if err := store.AddWorkerReviewNote(ctx, owner, project, role, "origin", "design", "effect-1", "Changed"); !errors.Is(err, ErrConflict) {
		t.Fatal("changed note accepted", err)
	}
	if _, err := store.ThreadWorkItem(ctx, owner, project, role, "origin"); !errors.Is(err, ErrMissing) {
		t.Fatal("ambiguous work was selected", err)
	}
	if err := store.SettleWorker(ctx, "design", "completed", "ready"); err != nil {
		t.Fatal(err)
	}
	handoffs, err := store.WorkerHandoffs(ctx, owner, project, "origin")
	if err != nil || len(handoffs) != 2 || handoffs[0].ID != "design" || handoffs[1].ID != "review" || handoffs[0].Status != "completed" || handoffs[1].Status != "accepted" {
		t.Fatal("parallel dispatch order or status", handoffs, err)
	}
	for _, handoff := range handoffs {
		if handoff.TurnID != "one-turn" || handoff.RunID != "one-run" || handoff.WorkItemID == "" || handoff.WorkerID != "redi" {
			t.Fatal("lost dispatch identity", handoff)
		}
	}
	if err := store.AddWorkerReviewNote(ctx, owner, project, role, "origin", "design", "effect-2", "Late"); !errors.Is(err, ErrConflict) {
		t.Fatal("late note accepted", err)
	}
	if ok, err := store.HasWorkerReport(ctx, owner, project, role, "origin"); err != nil || !ok {
		t.Fatal("newer active work hid completion", err)
	}
	if store.RecordWorkOutputRead(ctx, owner, project, role, "origin", "review", 1) == nil {
		t.Fatal("acknowledged a running attempt")
	}
	if _, err := store.db.ExecContext(ctx, `CREATE TEMP TRIGGER reject_review BEFORE UPDATE OF reviewed_seq ON project_work_attempts BEGIN SELECT RAISE(ABORT, 'interrupted read'); END`); err != nil {
		t.Fatal(err)
	}
	if store.RecordWorkOutputRead(ctx, owner, project, role, "origin", "design", 1) == nil {
		t.Fatal("review did not fail")
	}
	if pending, err := store.WorkerInbox(ctx, owner, project, role, "origin"); err != nil || len(pending) != 1 || pending[0].ID != "design" {
		t.Fatal("lost pending report on rollback", pending, err)
	}
	if _, err := store.db.ExecContext(ctx, "DROP TRIGGER reject_review"); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := store.RecordWorkOutputRead(ctx, owner, project, role, "origin", "design", 1); err != nil {
			t.Fatal(err)
		}
	}
	if pending, err := store.WorkerInbox(ctx, owner, project, role, "origin"); err != nil || len(pending) != 0 {
		t.Fatal("final page did not acknowledge", pending, err)
	}
	design, err := store.ProjectWorkItem(ctx, owner, project, handoffs[0].WorkItemID)
	if err != nil || design.LastRun != "design" || design.Status != "review" || !design.WorkerReviewed {
		t.Fatal("receipt must review output without accepting work", design, err)
	}
	if err := store.AcceptWorkItem(ctx, owner, project, role, "origin", "design", "checked"); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	items, err := store.WorkItems(ctx, owner, project)
	if err != nil || len(items) != 2 || items[1].ID != design.ID || items[1].Goal != "design" || items[1].Status != "verified" || items[1].LastWorker != "redi" || items[0].AcceptedThread != "" {
		t.Fatalf("wrong result: %+v %v", items, err)
	}
	bindTestThread(t, ctx, store, owner, project, role, 1, "next")
	if err := store.AddWorkerReviewNote(ctx, owner, project, role, "next", "review", "effect-3", "Unlinked"); !errors.Is(err, ErrConflict) {
		t.Fatal("unlinked note accepted", err)
	}
	if notes, err := store.WorkerReviewNotes(ctx, other, project, role, "origin", "design"); err != nil || len(notes) > 0 {
		t.Fatal("foreign notes", notes, err)
	}
	if notes, err := store.WorkerReviewNotes(ctx, owner, project, role, "origin", "design"); err != nil || len(notes) != 1 || notes[0] != "Review the new constraint" {
		t.Fatal("lost notes", notes, err)
	}
	if _, err := store.FollowWork(ctx, other, project, role, "next", items[1].ID); err == nil {
		t.Fatal("cross-owner follow")
	}
	if _, err := store.FollowWork(ctx, owner, project, "other", "next", items[1].ID); err == nil {
		t.Fatal("cross-role follow")
	}
	if _, err := store.ThreadWorker(ctx, owner, project, role, "next", "design"); !errors.Is(err, ErrMissing) {
		t.Fatal("unlinked report", err)
	}
	for range 2 {
		linked, err := store.FollowWork(ctx, owner, project, role, "next", items[1].ID)
		if err != nil || len(linked.Conversations) != 2 || linked.LastRun != "design" || linked.LastWorker != "redi" {
			t.Fatal("follow", linked, err)
		}
	}
	if _, err := store.ThreadWorker(ctx, owner, project, role, "next", "review"); !errors.Is(err, ErrMissing) {
		t.Fatal("unrelated report", err)
	}
	if rows, err := store.WorkerHandoffs(ctx, owner, project, "next"); err != nil || len(rows) != 0 {
		t.Fatal("following work must not move its handoff", rows, err)
	}
	if rows, err := store.WorkerHandoffs(ctx, owner, project, "origin"); err != nil || len(rows) != 2 || rows[0] != handoffs[0] {
		t.Fatal("lost original handoff after restart", rows, err)
	}
}

func TestProjectNativeWorkerWithoutRepository(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{User: "owner", Environment: "local", Namespace: "test"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Text", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := workspace.Roles[0].ID
	for _, thread := range []string{"first", "second"} {
		bindTestThread(t, ctx, store, owner, project, role, 1, thread)
		item, err := store.OpenWorkItem(ctx, owner, project, role, thread, "", "Summarize", "Cite sources")
		if err != nil {
			t.Fatal(err)
		}
		attempt := WorkerRun{ID: thread, ProjectID: project, RoleID: role, ThreadID: thread, WorkItemID: item, WorkerID: "redi", WorkerModel: "local/model", Task: "Summarize"}
		reserve := func(cwd string) error {
			return store.ReserveWorker(ctx, owner, attempt, "turn", "run", "call", "native", cwd)
		}
		if reserve(t.TempDir()) == nil {
			t.Fatal("native execution acquired a directory")
		}
		attempt.WorkerID = "pi"
		if reserve("") == nil {
			t.Fatal("CLI started without a directory")
		}
		attempt.WorkerID = "redi"
		if err := reserve(""); err != nil {
			t.Fatal(err)
		}
		if reserve("") == nil {
			t.Fatal("duplicate")
		}
	}
}

func TestProjectWorkItemConcurrentContinuation(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := session.PersonalDataOwner{User: "owner", Environment: "local", Namespace: "test"}
	apply := func(project, action string, change Change) string {
		change.RequestID = uuid.NewString()
		id, err := store.Apply(ctx, owner, project, action, "", change)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	project := apply("", "create", Change{Name: "Workspace"})
	apply(project, "roles", Change{Name: "Developer", Soul: "Build", WorkerAgents: []string{"codex"}, Revision: 1})
	for index, name := range []string{"A", "B"} {
		apply(project, "repositories", Change{Name: name, Path: t.TempDir(), Revision: int64(index + 2)})
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := workspace.Roles[1].ID
	bindTestThread(t, ctx, store, owner, project, workspace.Roles[0].ID, 1, "manager")
	first, second := workspace.Repositories[0], workspace.Repositories[1]
	item := func(thread string, repo Repository) string {
		bindTestThread(t, ctx, store, owner, project, role, 1, thread)
		id, err := store.OpenWorkItem(ctx, owner, project, role, thread, repo.ID, thread, "Pass repository tests")
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	alpha := item("alpha", first)
	bravo := item("bravo", second)
	bindTestThread(t, WithWorkItemCreation(ctx, alpha), store, owner, project, role, 1, "new-alpha")
	assignment := strings.Repeat("Check the API contract. ", 10) + "\n\n**Verify** the result."
	reserve := func(thread, item, id, previous string, repo Repository) error {
		model := ""
		if id == "bravo-run" {
			model = "new-model"
		}
		return store.ReserveWorker(ctx, owner, WorkerRun{ID: id, WorkerModel: model, Predecessor: previous, WorkItemID: item, RepositoryID: repo.ID, RoleID: role, ProjectID: project, ThreadID: thread, WorkerID: "codex", Task: assignment}, "turn-"+id, "run-"+id, "call-"+id, "fixture", repo.Path)
	}
	if reserve("alpha", bravo, "foreign-item", "", second) == nil || reserve("alpha", alpha, "foreign-repo", "", second) == nil {
		t.Fatal("wrong scope launched")
	}
	if err := reserve("alpha", alpha, "first", "", first); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "roles", role, Change{Name: "Developer", Soul: "Build", Revision: 4, RequestID: uuid.NewString(), Disabled: new(true)}); !errors.Is(err, ErrConflict) {
		t.Fatal("disabled active worker owner", err)
	}
	preview, err := store.ActiveWorkers(ctx, owner, project)
	if err != nil || len(preview) != 1 || preview[0].Task != assignment[:200] {
		t.Fatal("expected a bounded task preview in the worker list", err)
	}
	activity := &WorkerActivity{Steps: []WorkerStep{{Seq: 1, Tool: "bash", Kind: "command", Detail: "go test", State: "running"}}}
	if err := store.SaveWorkerActivity(ctx, "first", activity); err != nil {
		t.Fatal(err)
	}
	if err := store.SettleWorker(ctx, "first", "interrupted", "Partial edits"); err != nil {
		t.Fatal(err)
	}
	history, err := store.WorkerAttempts(ctx, owner, project, alpha)
	if err != nil || len(history) != 1 || history[0].Ended == 0 || history[0].Acknowledged || history[0].Notice != "Partial edits" || history[0].Progress != nil {
		t.Fatalf("interrupted attempt not retained: %+v %v", history, err)
	}
	if history[0].Task != assignment {
		t.Fatalf("expected the full assignment in run details, got %q", history[0].Task)
	}
	summary, err := store.ThreadWorker(ctx, owner, project, role, "alpha", "first")
	if err != nil || summary.Task != preview[0].Task {
		t.Fatal("role inspection must retain the bounded task preview", err)
	}
	stranger := owner
	stranger.User = "stranger"
	if got := store.WorkerActivity(ctx, owner, project, alpha, "first"); got == nil || len(got.Steps) != 1 || got.Steps[0] != activity.Steps[0] {
		t.Fatalf("missing activity: %+v", got)
	}
	if store.WorkerActivity(ctx, stranger, project, alpha, "first") != nil || store.WorkerActivity(ctx, owner, project, bravo, "first") != nil || store.SaveWorkerActivity(ctx, "first", activity) == nil {
		t.Fatal("activity escaped attempt scope")
	}
	if _, err := store.db.Exec("UPDATE project_worker_activity SET snapshot='{' WHERE run_id='first'"); err != nil || store.WorkerActivity(ctx, owner, project, alpha, "first") != nil {
		t.Fatal("expected malformed optional activity to be unavailable", err)
	}
	if _, err := store.WorkerAttempts(ctx, stranger, project, alpha); !errors.Is(err, ErrMissing) {
		t.Fatal("foreign owner could inspect execution", err)
	}
	if other, err := store.WorkerAttempts(ctx, owner, project, bravo); err != nil || len(other) != 0 {
		t.Fatal("sibling attempts leaked", err)
	}
	if reserve("new-alpha", alpha, "unreviewed", "first", first) == nil || store.AcceptWorkItem(ctx, owner, project, role, "new-alpha", "first", "claimed success") == nil || store.AcknowledgeWorker(ctx, owner, project, role, "bravo", "first") == nil {
		t.Fatal("unreceived, interrupted or sibling work admitted")
	}
	if err := store.AcknowledgeWorker(ctx, owner, project, role, "new-alpha", "first"); err != nil {
		t.Fatal(err)
	}
	acknowledged, err := store.ProjectWorkItem(ctx, owner, project, alpha)
	if err != nil || !acknowledged.WorkerAcknowledged || acknowledged.WorkerReviewed || acknowledged.Status != "interrupted" {
		t.Fatal("receipt changed review or attempt status", acknowledged, err)
	}
	binding, _, err := store.Thread(ctx, owner, "alpha")
	if err != nil {
		t.Fatal(err)
	}
	q, err := store.PublishQuestion(ctx, owner, binding, "clarify", "origin", "ask", "post", Ask{Request: "destination", Title: "Directory", Item: alpha, Attempt: "first", Fields: []QuestionField{{ID: "dir", Label: "Where?", Kind: "write"}}})
	if err != nil {
		t.Fatal(err)
	}
	if err := reserve("new-alpha", alpha, "blocked", "first", first); !errors.Is(err, ErrConflict) {
		t.Fatal("outstanding question allowed a successor", err)
	}
	if _, err = store.AnswerQuestion(ctx, owner, project, q.ID, "generation", Reply{Dismiss: true}); err != nil {
		t.Fatal(err)
	}
	models := workspace.Roles[1].Models
	models.Worker = "new-model"
	if _, err := store.Apply(ctx, owner, project, "roles", role, Change{Revision: 4, RequestID: uuid.NewString(), Models: &models}); err != nil {
		t.Fatal(err)
	}
	if err := store.ReserveWorker(ctx, owner, WorkerRun{ID: "changed", Predecessor: "first", WorkItemID: alpha, RepositoryID: first.ID, RoleID: role, ProjectID: project, ThreadID: "alpha", WorkerID: "codex", WorkerModel: "new-model", Task: "Check"}, "turn", "run", "call", "fixture", first.Path); !errors.Is(err, ErrConflict) {
		t.Fatal("continued with new default", err)
	}
	start := make(chan struct{})
	results := make(chan error, 2)
	for _, thread := range []string{"alpha", "new-alpha"} {
		go func() { <-start; results <- reserve(thread, alpha, "attempt-"+thread, "first", first) }()
	}
	close(start)
	admitted, conflicts := 0, 0
	for range 2 {
		err := <-results
		if err == nil {
			admitted++
		} else if errors.Is(err, ErrConflict) {
			conflicts++
		} else {
			t.Fatal(err)
		}
	}
	if admitted != 1 || conflicts != 1 {
		t.Fatalf("admitted=%d conflicts=%d", admitted, conflicts)
	}
	if reserve("new-alpha", alpha, "fresh-key", "", first) == nil {
		t.Fatal("fresh invocation bypassed item deduplication")
	}
	active, err := store.ActiveWorkers(ctx, owner, project)
	if err != nil || len(active) != 1 {
		t.Fatal(active, err)
	}
	latest := active[0].ID
	if err := store.SettleWorker(ctx, latest, "completed", "test passed"); err != nil {
		t.Fatal(err)
	}
	if store.AcknowledgeWorker(ctx, owner, project, role, "manager", latest) == nil || store.ManagerAccept(ctx, owner, project, "manager", alpha, latest, "unreceived") == nil {
		t.Fatal("manager replaced role acknowledgment")
	}
	if store.AcceptWorkItem(ctx, owner, project, role, "alpha", latest, "claimed receipt") == nil {
		t.Fatal("unreceived work accepted")
	}
	if err := store.AcknowledgeWorker(ctx, owner, project, role, "alpha", latest); err != nil {
		t.Fatal(err)
	}
	if store.AcceptWorkItem(ctx, owner, project, role, "bravo", latest, "wrong item") == nil {
		t.Fatal("wrong work item accepted")
	}
	if store.AcceptWorkItem(ctx, owner, project, role, "alpha", latest, "no output read") == nil || store.RecordWorkOutputRead(ctx, owner, project, role, "bravo", latest, 1) == nil {
		t.Fatal("foreign or missing evidence accepted")
	}
	if err := store.RecordWorkOutputRead(ctx, owner, project, role, "alpha", latest, 1); err != nil {
		t.Fatal(err)
	}
	if store.ManagerAccept(ctx, owner, project, "manager", bravo, latest, "other item") == nil || store.ManagerAccept(ctx, owner, project, "manager", alpha, "first", "outdated run") == nil {
		t.Fatal("wrong manager acceptance target")
	}
	if err := reserve("bravo", bravo, "bravo-run", "", second); err != nil {
		t.Fatal(err)
	}
	if item, err := store.ThreadWorkItem(ctx, owner, project, role, "bravo"); err != nil || item.WorkerModel != "new-model" {
		t.Fatal(item, err)
	}
	if err := store.SettleWorker(ctx, "bravo-run", "completed", "checked"); err != nil {
		t.Fatal(err)
	}
	if err := store.AcknowledgeWorker(ctx, owner, project, role, "bravo", "bravo-run"); err != nil {
		t.Fatal(err)
	}
	if store.ManagerAccept(ctx, owner, project, "manager", bravo, "bravo-run", "not reviewed") == nil {
		t.Fatal("skipped specialist review")
	}
	if err := store.RecordWorkOutputRead(ctx, owner, project, role, "bravo", "bravo-run", 1); err != nil {
		t.Fatal(err)
	}
	if err := store.ManagerAccept(ctx, owner, project, "manager", bravo, "bravo-run", "Reviewed retained output"); err != nil {
		t.Fatal(err)
	}
	if err := store.AcceptWorkItem(ctx, owner, project, role, "new-alpha", latest, "Test passed in retained output"); err != nil {
		t.Fatal(err)
	}
	if reserve("alpha", alpha, "after-acceptance", latest, first) == nil {
		t.Fatal("accepted work relaunched")
	}
	req := uuid.NewString()
	digest := sha256.Sum256([]byte(req))
	if err := store.PrepareThread(WithWorkItemCreation(ctx, alpha), owner, project, role, 1, req, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err := store.PrepareThread(WithWorkItemCreation(ctx, bravo), owner, project, role, 1, req, digest[:]); !errors.Is(err, ErrConflict) {
		t.Fatal("changed work intent", err)
	}
	foreign := owner
	bindTestThread(t, ctx, store, owner, project, role, 1, "planning")
	if _, err := store.OpenWorkItem(ctx, owner, project, role, "planning", "", "Plan release", "Review scope"); err != nil {
		t.Fatal(err)
	}
	if err := store.AcceptWorkItem(ctx, owner, project, role, "planning", "", "Scope reviewed by role"); err != nil {
		t.Fatal(err)
	}
	foreign.Environment = "other"
	if _, err := store.RoleWorkItem(ctx, foreign, project, role, alpha); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	apply(project, "archive", Change{Revision: 5})
	if _, err := store.OpenWorkItem(ctx, owner, project, role, "alpha", first.ID, "archive", "read"); err == nil {
		t.Fatal("archived mutation")
	}
	if err := store.BindThread(ctx, owner, project, role, 1, req, "after-archive"); err == nil {
		t.Fatal("archived continuation")
	}
}

func TestProjectWorkItemMigrationRetainsLegacyRunInSourceOnly(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{Namespace: "space", Environment: "env", User: "actor"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Existing", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.Apply(ctx, owner, project, "roles", "", Change{Revision: 1, Name: "Developer", Soul: "Build", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := ws.Roles[1].ID
	for _, thread := range []string{"original", "unrelated"} {
		bindTestThread(t, ctx, store, owner, project, role, 1, thread)
	}
	tx, err := store.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(dropConversationWork); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"project_redi_steps", "project_native_deliveries", "project_worker_models", "project_assignment_reports", "project_work_children", "project_development_jobs", "project_development_grants", "project_reply_proofs", "project_answer_attempts", "project_answer_grants", "project_scope_renewals", "project_handoffs", "project_work_progress", "project_execution", "project_patch_receipts", "project_reply_grants", "project_delivery_evidence", "project_delivery_scopes", "project_channel_links", "project_channel_accounts", "project_extensions", "project_resource_guides", "project_connections", "project_sources", "project_cloud_resources", "project_channel_requests", "project_channel_routes", "project_deliveries", "project_assignments", "project_decisions", "project_team", "project_work_attempts", "project_work_intents", "project_work_threads", "project_work_items"} {
		if _, err := tx.Exec("DROP TABLE " + table); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := tx.Exec(`DELETE FROM project_role_extensions WHERE role_id=?`, ws.Roles[0].ID); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(`DELETE FROM project_role_versions WHERE id=?`, ws.Roles[0].ID); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(`INSERT INTO project_worker_runs(id,project_id,role_id,thread_id,turn_id,run_id,call_id,worker_id,cli_version,cwd,task,status,started,ended,notice) VALUES('legacy',?,?,'original','turn','run','call','codex','old','/old','legacy task','completed',1,2,'legacy evidence')`, project, role); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(`PRAGMA user_version=5`); err != nil {
		t.Fatal(err)
	}
	if err := verifyVersion(tx, 5); err != nil {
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
	items, err := store.WorkItems(ctx, owner, project)
	if err != nil || len(items) != 0 {
		t.Fatal(items, err)
	}
	reports, err := store.WorkerInbox(ctx, owner, project, role, "original")
	if err != nil || len(reports) != 1 || reports[0].Notice != "legacy evidence" || reports[0].WorkItemID != "" {
		t.Fatal(reports, err)
	}
	reports, err = store.WorkerInbox(ctx, owner, project, role, "unrelated")
	if err != nil || len(reports) != 0 {
		t.Fatal(reports, err)
	}
	if err := store.AcknowledgeWorker(ctx, owner, project, role, "original", "legacy"); err != nil {
		t.Fatal(err)
	}
}

func TestProjectWorkerActivityMigrationV26(t *testing.T) {
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	owner := session.PersonalDataOwner{User: "owner", Environment: "local", Namespace: "test"}
	id, err := store.Apply(t.Context(), owner, "", "create", "", Change{Name: "Existing", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec("DROP TABLE project_questions; DROP TABLE project_role_models; DROP TABLE project_role_greetings; DROP TABLE project_worker_activity; PRAGMA user_version=26"); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	upgraded, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer upgraded.Close()
	if ws, err := upgraded.Workspace(t.Context(), owner, id); err != nil || ws.Project.Name != "Existing" {
		t.Fatal("lost workspace", err)
	}
	var count int
	if err := upgraded.db.QueryRow("SELECT COUNT(*) FROM project_worker_activity").Scan(&count); err != nil || count != 0 {
		t.Fatal("expected no invented history", err)
	}
}
