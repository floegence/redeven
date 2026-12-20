package documents

import (
	"database/sql"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/google/uuid"
)

func TestDocumentTeams(t *testing.T) {
	path := filepath.Join(t.TempDir(), "docs.db")
	ctx := t.Context()
	a := Owner{User: "owner", Namespace: "ns", Environment: "env"}
	b, c := a, a
	b.User = "guest"
	c.User = "other"
	c.Environment = "elsewhere"
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	want := func(err, expected error) {
		t.Helper()
		if !errors.Is(err, expected) {
			t.Fatalf("got %v want %v", err, expected)
		}
	}
	id := uuid.NewString()
	space := uuid.NewString()
	db, err := sqliteutil.Open(path, sqliteutil.Spec{Kind: "documents", MinimumVersion: 5, CurrentVersion: 5, Initialize: func(tx *sql.Tx) error {
		for v := 1; v <= 4; v++ {
			if err := createTables(tx, v); err != nil {
				return err
			}
		}
		if _, err := tx.Exec("INSERT INTO documents VALUES(?,?,1,0)", id, key(a)); err != nil {
			return err
		}
		if _, err := tx.Exec("INSERT INTO versions VALUES(?,1,'Roadmap','Alpha',1)", id); err != nil {
			return err
		}
		if err := indexHead(ctx, tx, id, 1, "Roadmap", "Alpha"); err != nil {
			return err
		}
		return migrateCollaboration(tx)
	}, Verify: func(tx *sql.Tx) error { return verifySchema(tx, 5) }})
	check(err)
	check(db.Close())
	s, err := Open(path)
	check(err)
	defer func() { check(s.Close()) }()
	library := func(o Owner) Library { t.Helper(); l, e := s.Library(ctx, o); check(e); return l }
	act := func(o Owner, ch SpaceChange) SpaceResult {
		t.Helper()
		ch.ID = space
		if ch.Action != "create" && ch.Action != "join" {
			ch.Version = library(o).Spaces[0].Version
		}
		v, e := s.ChangeSpace(ctx, o, ch)
		check(e)
		return v
	}
	act(a, SpaceChange{Action: "create", Name: "Design"})
	act(a, SpaceChange{Action: "folder", Name: "Launch"})
	folder := library(a).Spaces[0].Folders[0].ID
	act(a, SpaceChange{Action: "place", Document: id, Base: 1, Folder: folder})
	inv := act(a, SpaceChange{Action: "invite", Role: "viewer"}).Invitation
	join := SpaceChange{Action: "join", Name: "Sam", Code: inv.Code}
	_, err = s.ChangeSpace(ctx, c, join)
	want(err, ErrMissing)
	act(b, join)
	_, err = s.ChangeSpace(ctx, b, join)
	want(err, ErrMissing)
	if l := library(b); len(l.Items) != 1 || l.Items[0].Role != "viewer" || l.Items[0].TeamFolder != folder {
		t.Fatal(l)
	}
	_, err = s.TeamMembers(ctx, b, space)
	want(err, ErrMissing)
	_, err = s.Invite(ctx, a, id, true)
	want(err, ErrMissing)
	want(s.Revoke(ctx, a, id), ErrMissing)
	members, err := s.TeamMembers(ctx, a, space)
	check(err)
	grant := members[1].Grant
	_, err = s.ChangeSpace(ctx, b, SpaceChange{Action: "role", ID: space, Grant: grant, Role: "editor"})
	want(err, ErrMissing)
	_, err = s.ChangeSpace(ctx, a, SpaceChange{Action: "role", ID: space, Grant: grant, Role: "editor", Version: 1})
	want(err, ErrConflict)
	role := func(scope, role string) { act(a, SpaceChange{Action: "role", Grant: grant, Scope: scope, Role: role}) }
	peer := a
	peer.User = "peer"
	inv = act(a, SpaceChange{Action: "invite", Role: "viewer"}).Invitation
	act(peer, SpaceChange{Action: "join", Name: "Taylor", Code: inv.Code})
	initial, err := s.Read(ctx, peer, id, 0)
	check(err)
	role("f:"+folder, "editor")
	second := uuid.NewString()
	act(b, SpaceChange{Action: "new", Document: second, Folder: folder})
	d, err := s.Read(ctx, b, second, 0)
	check(err)
	if !d.Editable || d.Owner {
		t.Fatal(d)
	}
	role("d:"+id, "commenter")
	doc, err := s.Read(ctx, b, id, 0)
	check(err)
	if doc.Editable || doc.Role != "commenter" {
		t.Fatal(doc)
	}
	proposal := uuid.NewString()
	check(s.ChangeRevision(ctx, b, id, RevisionChange{ID: proposal, Base: 1, Grant: doc.Grant, Action: "submit", Content: &Content{Title: "Beta"}}))
	role("f:"+folder, "hidden")
	want(s.ChangeRevision(ctx, a, id, RevisionChange{ID: proposal, Base: 1, Action: "accepted", Selected: []int{0}}), ErrConflict)
	_, err = s.ChangeSpace(ctx, b, SpaceChange{Action: "new", ID: space, Document: uuid.NewString(), Folder: folder, Version: library(b).Spaces[0].Version})
	want(err, ErrMissing)
	if l := library(peer); len(l.Items) != 2 {
		t.Fatal(l)
	}
	current, err := s.Read(ctx, peer, id, 0)
	check(err)
	if current.Grant != initial.Grant || current.Role != "viewer" {
		t.Fatal("unrelated grants changed")
	}
	if l := library(b); len(l.Items) != 0 || len(l.Spaces[0].Folders) != 0 {
		t.Fatal(l)
	}
	_, err = s.Read(ctx, b, id, 0)
	want(err, ErrMissing)
	_, err = s.Save(ctx, a, id, Change{Base: 1, Content: &Content{Title: "Roadmap", Markdown: "Beta"}})
	check(err)
	role("d:"+id, "inherit")
	role("f:"+folder, "inherit")
	role("", "editor")
	_, err = s.Read(ctx, b, id, 1)
	want(err, ErrMissing)
	hits, err := s.Search(ctx, b, SearchQuery{Filter: "f:" + folder, Query: "Beta"}, 10)
	check(err)
	if len(hits.Items) != 1 {
		t.Fatal(hits)
	}
	check(s.Close())
	s, err = Open(path)
	check(err)
	act(a, SpaceChange{Action: "detach", Document: id, Base: 2})
	if len(library(b).Items) != 1 {
		t.Fatal("wrong visibility")
	}
	role("", "remove")
	if len(library(peer).Items) != 1 {
		t.Fatal("removed unrelated member")
	}
	if len(library(b).Spaces) != 0 || len(library(b).Items) != 0 {
		t.Fatal("stale membership")
	}
}

func TestDocumentInboxAndRevisions(t *testing.T) {
	ctx := t.Context()
	a := Owner{User: "one", Namespace: "ns", Environment: "env"}
	b, c := a, a
	b.User = "two"
	c.User = "three"
	id := uuid.NewString()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	want := func(err, expected error) {
		t.Helper()
		if !errors.Is(err, expected) {
			t.Fatalf("got %v want %v", err, expected)
		}
	}
	s, err := Open(filepath.Join(t.TempDir(), "docs.db"))
	check(err)
	defer s.Close()
	save := func(n int64, body string) {
		_, err := s.Save(ctx, a, id, Change{Base: n, Content: &Content{Title: "Draft", Markdown: body}})
		check(err)
	}
	save(0, "A")
	join := func(o Owner, role string) Document {
		inv, err := s.InviteRole(ctx, a, id, role)
		check(err)
		d, err := s.Join(ctx, o, inv.Code)
		check(err)
		return d
	}
	guest := join(b, "commenter")
	third := join(c, "viewer")
	people, err := s.Directory(ctx, a, id, "")
	check(err)
	if len(people) != 2 {
		t.Fatal(people)
	}
	mention := "[@Reader](#member/" + person(id, key(c), "", false).ID + ")"
	save(1, "A\n\n"+mention)
	save(2, "A\n\n"+mention+"\n\nC")
	inbox := func(o Owner) []Notice { t.Helper(); rows, err := s.Inbox(ctx, o, 0, true); check(err); return rows }
	first := inbox(c)
	if len(first) != 1 || first[0].Kind != "bodyMention" {
		t.Fatal(first)
	}
	thread := uuid.NewString()
	check(s.Discuss(ctx, b, id, CommentChange{ID: thread, Quote: "A", Message: mention + " " + mention, Revision: 3}))
	check(s.MarkSeen(ctx, c, first[0].Seq, true))
	if n := inbox(c); len(n) != 1 || n[0].Kind != "commentMention" {
		t.Fatal(n)
	}
	if len(inbox(a)) != 1 || len(inbox(b)) != 0 {
		t.Fatal("wrong recipients")
	}
	check(s.Discuss(ctx, a, id, CommentChange{Thread: thread, ID: uuid.NewString(), Message: "OK", Revision: 3, Version: 1}))
	if len(inbox(b)) != 1 {
		t.Fatal("reply")
	}
	change := RevisionChange{ID: uuid.NewString(), Base: 3, Grant: guest.Grant, Action: "submit", Content: &Content{Title: "Revised", Markdown: "B\n\n" + mention + "\n\nD"}}
	check(s.ChangeRevision(ctx, b, id, change))
	check(s.ChangeRevision(ctx, b, id, change))
	if n := inbox(a); len(n) != 2 || n[0].Kind != "reviewNotice" {
		t.Fatal(n)
	}
	other := change
	other.Grant = third.Grant
	want(s.ChangeRevision(ctx, c, id, other), ErrMissing)
	revs, err := s.Revisions(ctx, a, id, change.ID, 0)
	check(err)
	if len(revs) != 1 || len(revs[0].Parts) != 4 {
		t.Fatal(revs)
	}
	accept := RevisionChange{ID: change.ID, Base: 3, Action: "accepted", Selected: []int{1}, Grant: guest.Grant}
	want(s.ChangeRevision(ctx, b, id, accept), ErrMissing)
	accept.Grant = ""
	check(s.ChangeRevision(ctx, a, id, accept))
	want(s.ChangeRevision(ctx, a, id, accept), ErrConflict)
	doc, err := s.Read(ctx, b, id, 0)
	check(err)
	if doc.Markdown != "B\n\n"+mention+"\n\nC" || doc.Title != "Draft" || doc.Revision != 4 {
		t.Fatal(doc)
	}
	history, err := s.List(ctx, b, id, 0)
	check(err)
	if !history[0].Author.Owner || history[0].Kind != "accepted" {
		t.Fatal(history)
	}
	change.ID = uuid.NewString()
	change.Base = 4
	check(s.ChangeRevision(ctx, b, id, change))
	save(4, "Latest")
	revs, err = s.Revisions(ctx, a, id, change.ID, 0)
	check(err)
	if revs[0].State != "outdated" {
		t.Fatal(revs)
	}
	check(s.ChangeMember(ctx, a, id, third.Grant, "remove"))
	if len(inbox(c)) != 0 {
		t.Fatal("retired inbox")
	}
	join(c, "viewer")
	rows, err := s.Revisions(ctx, c, id, "", 0)
	check(err)
	if len(rows) != 0 {
		t.Fatal("old suggestions visible")
	}
	for _, state := range []string{"withdrawn", "rejected", "outdated"} {
		change.ID, change.Base = uuid.NewString(), 5
		check(s.ChangeRevision(ctx, b, id, change))
		decision := RevisionChange{ID: change.ID, Base: 5, Action: state}
		switch state {
		case "withdrawn":
			want(s.ChangeRevision(ctx, a, id, decision), ErrMissing)
			decision.Grant = guest.Grant
			check(s.ChangeRevision(ctx, b, id, decision))
		case "rejected":
			check(s.ChangeRevision(ctx, a, id, decision))
		case "outdated":
			check(s.ChangeMember(ctx, a, id, guest.Grant, "viewer"))
		}
		decision.Grant, decision.Action, decision.Selected = "", "accepted", []int{0}
		want(s.ChangeRevision(ctx, a, id, decision), ErrConflict)
		rows, err := s.Revisions(ctx, a, id, change.ID, 0)
		check(err)
		if rows[0].State != state || rows[0].Decided == 0 {
			t.Fatal(rows)
		}
	}
	head, err := s.Read(ctx, a, id, 0)
	check(err)
	if head.Revision != 5 || head.Pending != 0 {
		t.Fatal(head)
	}
}
