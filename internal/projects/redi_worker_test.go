package projects

import (
	"path/filepath"
	"slices"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestRediWorkerAccess(t *testing.T) {
	if !(WorkerPreference{Mode: "fixed", Worker: NativeWorker}).valid() || !ValidWorkerModel(NativeWorker, "local/team%2Fmodel") {
		t.Fatal("Redi is missing from worker routing and model selection")
	}
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "one"}
	project, err := s.Apply(ctx, owner, "", "create", "", Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	w, err := s.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	r := w.Roles[0]
	if !slices.Contains(r.WorkerAgents, NativeWorker) {
		t.Fatal("Redi must be available to the manager by default")
	}
	bindTestThread(t, ctx, s, owner, project, r.ID, 1, "before")
	update := func(rev int64, workers []string) {
		t.Helper()
		if _, err := s.Apply(ctx, owner, project, "roles", r.ID, Change{Name: r.Name, Soul: r.Soul, RequestID: uuid.NewString(), Revision: rev, WorkerAgents: workers}); err != nil {
			t.Fatal(err)
		}
	}
	route := func(thread string) bool {
		t.Helper()
		binding, found, err := s.Thread(ctx, owner, thread)
		if err != nil || !found {
			t.Fatal(err)
		}
		effective, err := s.WorkerRoute(ctx, owner, project, r.ID, binding.RoleWorkers)
		if err != nil {
			t.Fatal(err)
		}
		return slices.Contains(effective.Workers, NativeWorker)
	}
	if !route("before") {
		t.Fatal("manager missing built-in Worker")
	}
	update(1, []string{})
	bindTestThread(t, ctx, s, owner, project, r.ID, 2, "disabled")
	if route("before") || route("disabled") {
		t.Fatal("revocation must apply immediately")
	}
	update(2, []string{NativeWorker})
	bindTestThread(t, ctx, s, owner, project, r.ID, 3, "after")
	if route("disabled") || !route("after") {
		t.Fatal("a disabled conversation gained new authority")
	}
}

func TestRediWorkerDefaultUpgrade(t *testing.T) {
	ctx := t.Context()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "one"}
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { s.Close() }()
	reopen := func() {
		t.Helper()
		if err := s.Close(); err != nil {
			t.Fatal(err)
		}
		opened, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		s = opened
	}
	project, err := s.Apply(ctx, owner, "", "create", "", Change{Name: "Team", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	workspace := func() Workspace {
		t.Helper()
		w, err := s.Workspace(ctx, owner, project)
		if err != nil {
			t.Fatal(err)
		}
		return w
	}
	change := func(id, name string, workers []string) string {
		t.Helper()
		key := uuid.NewString()
		if _, err := s.Apply(ctx, owner, project, "roles", id, Change{Name: name, Soul: "Review", WorkerAgents: workers, RequestID: key, Revision: workspace().Project.Revision}); err != nil {
			t.Fatal(err)
		}
		if id == "" {
			return CreatedRoleID(project, key)
		}
		return id
	}
	manager := workspace().Roles[0].ID
	reviewer := change("", "Reviewer", []string{"codex"})
	bindTestThread(t, ctx, s, owner, project, reviewer, 1, "legacy")
	change(reviewer, "Reviewer 2", nil)
	disabled := change("", "Writer", []string{NativeWorker, "pi"})
	change(disabled, "Writer", []string{"pi"})
	before := workspace()
	if _, err = s.db.Exec(`UPDATE project_role_extensions SET worker_agents='["codex","pi"]' WHERE role_id=?`, manager); err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec(dropConversationWork + `PRAGMA user_version=23`); err != nil {
		t.Fatal(err)
	}
	reopen()
	w := workspace()
	if w.Project.Revision != before.Project.Revision {
		t.Fatal("migration changed user revision")
	}
	if !slices.Equal(w.Roles[0].WorkerAgents, []string{"codex", "pi", NativeWorker}) || !slices.Equal(w.Roles[1].WorkerAgents, []string{"codex", NativeWorker}) || !slices.Equal(w.Roles[2].WorkerAgents, []string{"pi"}) {
		t.Fatalf("unexpected migrated grants: %+v", w.Roles)
	}
	binding, ok, err := s.Thread(ctx, owner, "legacy")
	if err != nil || !ok || !slices.Contains(binding.RoleWorkers, NativeWorker) {
		t.Fatal("previous role conversation missing Redi", err)
	}
	change(reviewer, "Reviewer 2", []string{"codex"})
	change(reviewer, "Renamed", nil)
	change("", "Specialist", nil)
	change("", "Without workers", []string{})
	reopen()
	for _, role := range workspace().Roles {
		want := role.Manager || role.Name == "Specialist"
		if slices.Contains(role.WorkerAgents, NativeWorker) != want {
			t.Errorf("%s workers after restart: %v", role.Name, role.WorkerAgents)
		}
	}
}
