package projects

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"slices"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestRoleModelIsolation(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { store.Close() }()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "one"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	workspace := func() Workspace {
		t.Helper()
		w, err := store.Workspace(ctx, owner, project)
		if err != nil {
			t.Fatal(err)
		}
		return w
	}
	if got := workspace().Roles[0].WorkerAgents; !slices.Equal(got, []string{NativeWorker}) {
		t.Fatalf("manager needs one Worker, got %v", got)
	}
	apply := func(id, body string) error {
		var c Change
		if err := json.Unmarshal([]byte(body), &c); err != nil {
			t.Fatal(err)
		}
		c.RequestID = uuid.NewString()
		c.Revision = workspace().Project.Revision
		_, err := store.Apply(ctx, owner, project, "roles", id, c)
		return err
	}
	if err := apply("", `{"name":"bad","soul":"x","worker_agents":["codex","pi"]}`); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	ids := []string{}
	for _, name := range []string{"first", "second"} {
		if err := apply("", `{"name":"`+name+`","soul":"test","worker_agents":["codex"],"models":{"chat_model_id":"local/`+name+`","worker_model":"`+name+`"}}`); err != nil {
			t.Fatal(err)
		}
		for _, role := range workspace().Roles {
			if role.Name == name {
				ids = append(ids, role.ID)
			}
		}
	}
	bindTestThread(t, ctx, store, owner, project, ids[0], 1, "first")
	if err := apply(ids[0], `{"models":{"chat_model_id":"local/chat","worker_model":"changed","revision":2}}`); err != nil {
		t.Fatal(err)
	}
	if err := apply(ids[0], `{"models":{"worker_agent_id":"codex","worker_model":"stale","revision":2}}`); !errors.Is(err, ErrConflict) {
		t.Fatal("stale model revision accepted", err)
	}
	if err := apply(ids[0], `{"models":{"worker_agent_id":"pi","worker_model":"group/other","revision":4}}`); !errors.Is(err, ErrInvalid) {
		t.Fatal("changed Worker without an explicit grant", err)
	}
	binding, found, err := store.Thread(ctx, owner, "first")
	if !found || err != nil || binding.ChatModel != "local/chat" {
		t.Fatal(binding.ChatModel, err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	for i, id := range ids {
		route, err := store.WorkerRoute(ctx, owner, project, id, []string{"codex"})
		if err != nil || route.Model != []string{"changed", "second"}[i] {
			t.Fatalf("%+v %v", route, err)
		}
		for _, r := range workspace().Roles {
			if r.ID == id && r.Version != 1 {
				t.Fatal("model change replaced primary chat")
			}
		}
	}
}

func TestRoleModelsDesktop(t *testing.T) {
	for _, id := range []string{"desktop:", "desktop:model_", "desktop:model_invalid/name"} {
		if ValidWorkerModel(NativeWorker, id) || validRoleChat(id) {
			t.Fatalf("invalid Desktop model accepted: %q", id)
		}
	}
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { store.Close() }()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "remote", User: "one"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	const desktop = "desktop:model_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	for _, chat := range []string{desktop, "local/next"} {
		w, err := store.Workspace(ctx, owner, project)
		if err != nil {
			t.Fatal(err)
		}
		role := w.Roles[0]
		role.Models.Chat = chat
		_, err = store.Apply(ctx, owner, project, "roles", role.ID, Change{Revision: w.Project.Revision, RequestID: uuid.NewString(), Models: &role.Models})
		if err != nil {
			t.Fatal(err)
		}
		route, err := store.WorkerRoute(ctx, owner, project, role.ID, role.WorkerAgents)
		if err != nil || route.Model != desktop {
			t.Fatalf("expected original Desktop Worker model, got %+v, err=%v", route, err)
		}
	}
}

func TestRoleModelMigrationV28(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { s.Close() }()
	owner := session.PersonalDataOwner{Namespace: "test", Environment: "local", User: "one"}
	project, err := s.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Legacy"})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]string{}
	for i, name := range []string{"sole", "ambiguous", "fixed", "revoked"} {
		key := uuid.NewString()
		id := CreatedRoleID(project, key)
		_, err := s.Apply(ctx, owner, project, "roles", "", Change{Name: name, Soul: name, Revision: int64(i + 1), RequestID: key})
		if err != nil {
			t.Fatal(err)
		}
		ids[name] = id
		grants := map[string]string{"sole": `["codex"]`, "ambiguous": `["codex","pi"]`, "fixed": `["codex","pi"]`, "revoked": "[]"}
		if _, err := s.db.Exec(`UPDATE project_role_extensions SET worker_agents=? WHERE role_id=?`, grants[name], id); err != nil {
			t.Fatal(err)
		}
	}
	policy := ExecutionPolicy{Default: WorkerPreference{Mode: "auto"}, Roles: map[string]WorkerPreference{ids["fixed"]: {Mode: "fixed", Worker: "pi"}}, WorkerModels: map[string]string{"codex": "fast", "pi": "team/deep"}, Concurrent: 3, PerDay: 12, Revision: 4}
	data, err := json.Marshal(policy)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec(`INSERT INTO project_execution VALUES(?,?)`, project, string(data)); err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec(`DROP TABLE project_questions; DROP TABLE project_role_models;PRAGMA user_version=28`); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	ws, err := s.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	if len(ws.Roles) != 5 || ws.Execution.Concurrent != 3 || ws.Execution.PerDay != 12 || len(ws.Execution.WorkerModels) != 0 || len(ws.Execution.Roles) != 0 {
		t.Fatal(ws.Execution)
	}
	want := map[string]RoleModels{"sole": {Agent: "codex", Worker: "fast"}, "fixed": {Agent: "pi", Worker: "team/deep"}}
	for _, r := range ws.Roles {
		if !r.Manager && r.Models != want[r.Name] {
			t.Errorf("%s: %+v", r.Name, r.Models)
		}
	}
	if err := s.CheckExecution(ctx, owner, project, ids["ambiguous"], "codex"); !errors.Is(err, ErrConflict) {
		t.Fatal("unconfirmed legacy choice was runnable", err)
	}
	if _, err = s.Apply(ctx, owner, project, "execution", "", Change{Revision: ws.Project.Revision, RequestID: uuid.NewString(), Execution: &policy}); !errors.Is(err, ErrInvalid) {
		t.Fatal("retired routing policy was writable", err)
	}
}
