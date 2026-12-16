package projects

import (
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestChannelAnswersMigrationAndAuthority(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { store.Close() }()
	owner := session.PersonalDataOwner{Namespace: "team", Environment: "test", User: "member"}
	project, err := store.Apply(ctx, owner, "", "create", "", Change{RequestID: uuid.NewString(), Name: "Books"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, project, "materials", "", Change{RequestID: uuid.NewString(), Revision: 1, Name: "Public FAQ", Material: &MaterialInput{Kind: "document", Text: "Pickup is free.\r\n\r\nReturns are due after 14 days."}}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role, doc := workspace.Roles[0], workspace.Materials[0]
	link := ChannelLink{ChannelPlan: ChannelPlan{Platform: "github", Target: "team/books", Role: role.ID, Mention: "reader", Senders: []string{"member"}}, ID: uuid.NewString(), Owner: owner, Project: project, Label: "member", Source: "17", Users: []string{"42"}}
	if err := store.ConnectChannel(ctx, link, []byte("fixture"), func() bool { return true }); err != nil {
		t.Fatal(err)
	}
	links, err := store.ActiveChannelLinks(ctx)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link = links[0]
	receive := func(id string, created int64) {
		t.Helper()
		if err := store.ReceiveManagedChannel(ctx, link, ChannelRequest{Message: id, Sender: "42", Address: "team/books/issues/6", Body: "How much?", Created: created}); err != nil {
			t.Fatal(err)
		}
	}
	receive("1", nowUnixMilli()+1000)
	if _, err = store.db.Exec(dropChannelAnswers + `PRAGMA user_version=16`); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	scope := AnswerScope{Document: doc.ID, Digest: doc.Digest, Version: role.Version, Model: "fixture/test", Profile: "profile", Automatic: true}
	grant := func() AnswerGrant {
		t.Helper()
		if err := store.GrantAnswers(ctx, link, scope); err != nil {
			t.Fatal(err)
		}
		state, err := store.Channel(ctx, owner, project, link.ID)
		if err != nil || state.Answers == nil {
			t.Fatal("missing grant", err)
		}
		return *state.Answers
	}
	first := grant()
	if store.GrantAnswers(ctx, link, scope) == nil {
		t.Fatal("silently replaced grant")
	}
	receive("2", first.Issued)
	if _, err := store.BeginAnswer(ctx, link); !errors.Is(err, ErrMissing) {
		t.Fatal("picked old request", err)
	}
	foreign := link
	foreign.Owner.User = "other"
	if store.RevokeAnswers(ctx, foreign, first.ID) == nil {
		t.Fatal("cross-owner revoke")
	}
	receive("3", first.Issued+1)
	job, err := store.BeginAnswer(ctx, link)
	if err != nil || job.Request.Message != "3" || job.Grant.ID != first.ID {
		t.Fatal(job, err)
	}
	if _, err = store.BeginAnswer(ctx, link); err == nil {
		t.Fatal("duplicate model turn")
	}
	if err = store.RevokeAnswers(ctx, link, first.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = store.ClaimAnswer(ctx, link, job, 1); err == nil {
		t.Fatal("sent after revoke")
	}
	if err = store.FinishAnswer(ctx, job, 0); err != nil {
		t.Fatal(err)
	}
	second := grant()
	if store.RevokeAnswers(ctx, link, first.ID) == nil {
		t.Fatal("old revoke affected new grant")
	}
	receive("4", second.Issued+2)
	job, err = store.BeginAnswer(ctx, link)
	if err != nil || job.Request.Message != "4" {
		t.Fatal(job, err)
	}
	if _, err = store.db.Exec(`UPDATE project_answer_attempts SET started=? WHERE request=?`, time.Now().Add(-time.Hour).UnixMilli(), job.Request.ID); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	resumed, err := store.Channel(ctx, owner, project, link.ID)
	if err != nil || resumed.Answers == nil || resumed.Answers.ID != second.ID {
		t.Fatal("lost current grant on reopen", err)
	}
	if _, err = store.BeginAnswer(ctx, link); !errors.Is(err, ErrMissing) {
		t.Fatal("replayed interrupted inference", err)
	}
	receive("5", second.Issued+3)
	job, err = store.BeginAnswer(ctx, link)
	if err != nil || job.Request.Message != "5" {
		t.Fatal("did not admit new question after restart", job, err)
	}
	if _, err = store.Apply(ctx, owner, project, "revise", doc.ID, Change{RequestID: uuid.NewString(), Revision: 2, Name: doc.Name, PreviousDigest: doc.Digest, Material: &MaterialInput{Kind: "document", Text: "new terms"}}); err != nil {
		t.Fatal(err)
	}
	if _, err = store.ClaimAnswer(ctx, link, job, 1); err == nil {
		t.Fatal("sent stale text")
	}
	state, err := store.Channel(ctx, owner, project, link.ID)
	if err != nil || state.Answers != nil || len(state.Requests) != 5 {
		t.Fatal("migration or expiration", state, err)
	}
	workspace, err = store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	scope.Digest = workspace.Materials[0].Digest
	grant()
	if _, err = store.db.Exec(`UPDATE project_answer_grants SET expires=1`); err != nil {
		t.Fatal(err)
	}
	assertInactive := func() {
		t.Helper()
		state, err := store.Channel(ctx, owner, project, link.ID)
		if err != nil || state.Answers != nil {
			t.Fatal("unexpected active answer scope", err)
		}
	}
	assertInactive()
	grant()
	if _, err = store.Apply(ctx, owner, project, "roles", role.ID, Change{RequestID: uuid.NewString(), Revision: 3, Name: role.Name, Soul: "Changed role responsibilities."}); err != nil {
		t.Fatal(err)
	}
	assertInactive()
	if store.GrantAnswers(ctx, link, scope) == nil {
		t.Fatal("stale role preview admitted")
	}
	scope.Version++
	grant()
	for index, action := range []string{"archive", "restore"} {
		if _, err = store.Apply(ctx, owner, project, action, "", Change{RequestID: uuid.NewString(), Revision: int64(index + 4)}); err != nil {
			t.Fatal(err)
		}
		assertInactive()
	}
	grant()
	if err = store.SetChannel(ctx, owner, project, link.ID, "", link.Revision); err != nil {
		t.Fatal(err)
	}
	assertInactive()
}
