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
	if slices.Contains(r.WorkerAgents, NativeWorker) {
		t.Fatal("repository execution must be opt-in")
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
	update(1, []string{NativeWorker})
	bindTestThread(t, ctx, s, owner, project, r.ID, 2, "after")
	if route("before") || !route("after") {
		t.Fatal("new grants apply to new conversations only")
	}
	update(2, []string{})
	if route("after") {
		t.Fatal("a previous conversation retained revoked access")
	}
}
