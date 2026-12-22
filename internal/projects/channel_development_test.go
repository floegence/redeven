package projects

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestChannelDevelopmentAuthority(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { store.Close() }()
	owner := session.PersonalDataOwner{Namespace: "team", Environment: "local", User: "developer"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{WorkerAgents: []string{"codex"}, RequestID: uuid.NewString(), Name: "Delivery"})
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
	role, repo := workspace.Roles[0], workspace.Repositories[0]
	link := ChannelLink{ChannelPlan: ChannelPlan{Platform: "github", Target: "team/books", Role: role.ID, Mention: "reader", Senders: []string{"member"}}, ID: uuid.NewString(), Owner: owner, Project: project, Label: "member", Source: "17", Users: []string{"42"}}
	allowed := func() bool { return true }
	if err := store.ConnectChannel(ctx, link, []byte("fixture"), allowed); err != nil {
		t.Fatal(err)
	}
	links, err := store.ActiveChannelLinks(ctx)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link = links[0]
	receive := func(message, sender, body string) {
		t.Helper()
		if err := store.ReceiveManagedChannel(ctx, link, ChannelRequest{Message: message, Sender: sender, Address: "team/books/issues/6", Body: body, Created: nowUnixMilli() + 1000}); err != nil {
			t.Fatal(err)
		}
	}
	receive("old", "42", "/develop old")
	if _, err = store.db.Exec(dropDevelopment + "PRAGMA user_version=17"); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	models := role.Models
	models.Worker = "fixture-worker"
	if _, err = store.Apply(ctx, owner, project, "roles", role.ID, Change{RequestID: uuid.NewString(), Revision: workspace.Project.Revision, Models: &models}); err != nil {
		t.Fatal(err)
	}
	scope := DevelopmentScope{Policy: workspace.Project.Revision + 1, Repository: repo.ID, Baseline: strings.Repeat("a", 40), Worker: "codex", Version: "1", Model: "fixture/test", Profile: "profile", RoleVersion: role.Version}
	if err = store.GrantDevelopment(ctx, link, scope, allowed); !errors.Is(err, ErrConflict) {
		t.Fatal("grant dropped the Worker model", err)
	}
	scope.WorkerModel = "fixture-worker"
	if err = store.GrantDevelopment(ctx, link, scope, func() bool { return false }); err == nil {
		t.Fatal("revoked lease")
	}
	if err = store.GrantDevelopment(ctx, link, scope, allowed); err != nil {
		t.Fatal(err)
	}
	if err = store.GrantDevelopment(ctx, link, scope, allowed); !errors.Is(err, ErrConflict) {
		t.Fatal("duplicate grant", err)
	}
	receive("wrong", "21", "/develop wrong")
	receive("quoted", "42", "> /develop wrong")
	receive("empty", "42", "/develop  ")
	if _, err = store.BeginDevelopment(ctx, link); !errors.Is(err, ErrMissing) {
		t.Fatal("automatic execution outside authorization", err)
	}
	receive("one", "42", "/develop first")
	receive("one", "42", "/develop duplicate")
	receive("two", "42", "/develop second")
	receive("three", "42", "/develop third")
	first, err := store.BeginDevelopment(ctx, link)
	if err != nil || first.Grant.WorkerModel != scope.WorkerModel || first.Grant.Model != scope.Model || first.Goal != "first" {
		t.Fatal(first, err)
	}
	second, err := store.BeginDevelopment(ctx, link)
	if err != nil || second.Goal != "second" || second.Request == first.Request {
		t.Fatal(second, err)
	}
	if _, err = store.BeginDevelopment(ctx, link); !errors.Is(err, ErrMissing) {
		t.Fatal("more than two in flight", err)
	}
	if _, err = store.Development(ctx, session.PersonalDataOwner{}, first.Request, ""); err == nil {
		t.Fatal("wrong owner")
	}
	brief := Delivery{WorkerModel: scope.WorkerModel, Development: true, Source: first.Request, Repository: repo.ID, Goal: first.Goal, Criteria: "Regression passes", Workers: []string{"codex"}, Scope: &DeliveryScope{Baseline: scope.Baseline, Version: scope.Version, Worker: scope.Worker, Reason: "unattended", Expires: first.Deadline}}
	bindTestThread(t, WithDelivery(ctx, brief), store, owner, project, role.ID, role.Version, "one")
	if _, err = store.Development(ctx, owner, first.Request, "one"); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Development(ctx, owner, second.Request, "one"); err == nil {
		t.Fatal("wrong work item")
	}
	if err = store.FailDevelopment(ctx, second); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	third, err := store.BeginDevelopment(ctx, link)
	if err != nil || third.Grant.WorkerModel != scope.WorkerModel || third.Goal != "third" {
		t.Fatal("restart replayed or lost work", third, err)
	}
	state, err := store.Channel(ctx, owner, project, link.ID)
	if err != nil || state.Development == nil || state.Development.Used != 3 {
		t.Fatal(state, err)
	}
	if err = store.RecoverWorkerObservation(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Development(ctx, owner, first.Request, "one"); err == nil {
		t.Fatal("restored unknown execution")
	}
	if _, err = store.Development(ctx, owner, third.Request, ""); err == nil {
		t.Fatal("restored orphan claim")
	}
	if err = store.RevokeDevelopment(ctx, link, first.Grant.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Development(ctx, owner, first.Request, "one"); err == nil {
		t.Fatal("revoked grant retained")
	}
	if err = store.GrantDevelopment(ctx, link, scope, allowed); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Development(ctx, owner, third.Request, ""); err == nil {
		t.Fatal("renewal revived an old request")
	}
	for _, id := range []string{"fourth", "fifth"} {
		receive(id, "42", "/develop "+id)
		job, err := store.BeginDevelopment(ctx, link)
		if err != nil {
			t.Fatal(err)
		}
		if err = store.FailDevelopment(ctx, job); err != nil {
			t.Fatal(err)
		}
	}
	receive("sixth", "42", "/develop sixth")
	if _, err = store.BeginDevelopment(ctx, link); !errors.Is(err, ErrMissing) {
		t.Fatal("budget reset", err)
	}
	// Simulate the last restricted release with an active grant and saved item.
	if _, err := store.db.Exec(dropNativeDeliveries + "PRAGMA user_version=21"); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	state, err = store.Channel(ctx, owner, project, link.ID)
	if err != nil || state.Development != nil {
		t.Fatal("legacy unattended grant survived", err)
	}
	item, err := store.ThreadWorkItem(ctx, owner, project, role.ID, "one")
	if err != nil || item.Scope == nil || item.Scope.Expires > nowUnixMilli() || item.WorkerModel != scope.WorkerModel {
		t.Fatal("legacy delivery was lost or left active", item, err)
	}
	// An upgrade from schema 21 adds Redi to the old Codex grant. Resolve
	// that ambiguity and explicitly authorize the retained Worker model.
	latest, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, project, "roles", role.ID, Change{RequestID: uuid.NewString(), Revision: latest.Project.Revision, Models: &models}); err != nil {
		t.Fatal(err)
	}
	scope.Policy = latest.Project.Revision + 1
	if err := store.GrantDevelopment(ctx, link, scope, allowed); err != nil {
		t.Fatal("new approval unavailable", err)
	}
}
