package documents

import (
	"crypto/sha256"
	"database/sql"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/google/uuid"
)

func TestDocumentCollaborationMigration(t *testing.T) {
	path := filepath.Join(t.TempDir(), "docs.db")
	ctx := t.Context()
	a := Owner{User: "owner", Namespace: "ns", Environment: "env"}
	b, c := a, a
	b.User = "editor"
	c.User = "viewer"
	id, code := uuid.NewString(), uuid.NewString()
	digest := sha256.Sum256([]byte(code))
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := sqliteutil.Open(path, sqliteutil.Spec{Kind: "documents", MinimumVersion: 4, CurrentVersion: 4, Initialize: func(tx *sql.Tx) error {
		for v := 1; v <= 4; v++ {
			if err := createTables(tx, v); err != nil {
				return err
			}
		}
		if _, err := tx.Exec("INSERT INTO documents VALUES(?,?,2,0)", id, key(a)); err != nil {
			return err
		}
		if _, err := tx.Exec("INSERT INTO versions VALUES(?,1,'Title','Old',1),(?,2,'Title','Current',2)", id, id); err != nil {
			return err
		}
		if err := indexHead(ctx, tx, id, 2, "Title", "Current"); err != nil {
			return err
		}
		if _, err := tx.Exec("INSERT INTO members VALUES(?,?,1,2)", id, key(b)); err != nil {
			return err
		}
		_, err := tx.Exec("INSERT INTO invites VALUES(?,?,0,?)", id, digest[:], time.Now().Add(time.Minute).UnixMilli())
		return err
	}, Verify: func(tx *sql.Tx) error { return verifySchema(tx, 4) }})
	check(err)
	check(db.Close())
	s, err := Open(path)
	check(err)
	defer s.Close()
	prior, err := s.Read(ctx, b, id, 0)
	check(err)
	if prior.Role != "editor" || !prior.Editable || prior.Floor != 2 || prior.Grant == "" {
		t.Fatal(prior)
	}
	if _, err := s.Read(ctx, b, id, 1); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	doc, err := s.Join(ctx, c, code)
	check(err)
	if doc.Role != "viewer" || doc.Editable || doc.Markdown != "Current" {
		t.Fatal(doc)
	}
}

func TestDocumentCollaboration(t *testing.T) {
	path := filepath.Join(t.TempDir(), "docs.db")
	ctx := t.Context()
	a := Owner{User: "owner", Namespace: "ns", Environment: "env"}
	b, c := a, a
	b.User = "second"
	c.User = "third"
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	want := func(err, expected error) {
		t.Helper()
		if !errors.Is(err, expected) {
			t.Fatalf("got %v, want %v", err, expected)
		}
	}
	s, err := Open(path)
	check(err)
	defer func() { check(s.Close()) }()
	id := uuid.NewString()
	body := "\U0001F310 Key - Key"
	draft := &Content{Title: "Test", Markdown: body}
	_, err = s.Save(ctx, a, id, Change{Content: draft})
	check(err)
	join := func(user Owner, role string) Document {
		t.Helper()
		inv, err := s.InviteRole(ctx, a, id, role)
		check(err)
		d, err := s.Join(ctx, user, inv.Code)
		check(err)
		return d
	}
	editor := join(b, "editor")
	guest := join(c, "commenter")
	if !editor.Editable || guest.Editable {
		t.Fatal(editor, guest)
	}
	_, err = s.Members(ctx, b, id)
	want(err, ErrMissing)
	check(s.SetName(ctx, b, id, "  Morgan  "))
	want(s.SetName(ctx, b, id, "invalid\nname"), ErrInvalid)
	members, err := s.Members(ctx, a, id)
	check(err)
	if len(members) != 2 || members[0].Name != "Morgan" || members[0].Grant != editor.Grant {
		t.Fatal(members)
	}
	client := uuid.NewString()
	pa, err := s.Enter(ctx, a, id, uuid.NewString())
	check(err)
	pb, err := s.Enter(ctx, b, id, client)
	check(err)
	check(s.Move(ctx, b, id, client, Cursor{Revision: 1, Start: 3, End: 6}))
	want(s.Move(ctx, c, id, client, Cursor{Revision: 1}), ErrMissing)
	roster, err := pa.Roster(ctx)
	check(err)
	if len(roster.Peers) != 1 || roster.Peers[0].Name != "Morgan" || roster.Peers[0].Cursor.End != 6 {
		t.Fatal(roster)
	}
	thread := uuid.NewString()
	create := CommentChange{ID: thread, Quote: "Key", Offset: 1, Revision: 1, Message: "Which occurrence?"}
	want(s.Discuss(ctx, c, id, create), ErrInvalid)
	create.Offset = 9
	check(s.Discuss(ctx, c, id, create))
	check(s.Discuss(ctx, c, id, create))
	changed := create
	changed.Message = "Different message"
	want(s.Discuss(ctx, c, id, changed), ErrConflict)
	reply := CommentChange{Thread: thread, ID: uuid.NewString(), Message: "The second", Version: 1, Revision: 1}
	check(s.Discuss(ctx, b, id, reply))
	check(s.Discuss(ctx, b, id, reply))
	want(s.Discuss(ctx, a, id, reply), ErrConflict)
	yes := true
	done := CommentChange{Thread: thread, Resolved: &yes, Version: 2, Revision: 1}
	check(s.Discuss(ctx, c, id, done))
	yes = false
	done.Version++
	check(s.Discuss(ctx, b, id, done))
	reports, err := s.Replies(ctx, a, id, thread, 0)
	check(err)
	if len(reports) != 1 || reports[0].Author.Name != "Morgan" {
		t.Fatal(reports)
	}
	edited := *draft
	edited.Markdown = "Before " + body
	saved, err := s.Save(ctx, b, id, Change{Content: &edited, Live: true, Grant: editor.Grant, Base: 1})
	check(err)
	if saved.Floor != 1 || saved.Revision != 2 {
		t.Fatal(saved)
	}
	list, err := s.Discussions(ctx, c, id)
	check(err)
	if len(list.Items) != 1 || list.Items[0].Offset != 16 || list.Items[0].Resolved || list.Items[0].Version != 4 {
		t.Fatal(list)
	}
	roster, err = pa.Roster(ctx)
	check(err)
	if roster.Peers[0].Cursor != nil {
		t.Fatal("stale caret")
	}
	change := func(grant, role string) { check(s.ChangeMember(ctx, a, id, grant, role)) }
	_, err = s.Propose(ctx, b, id, 2, "", Content{Title: "Proposal"}, Origin{Thread: "thread", Run: "run"})
	check(err)
	change(editor.Grant, "viewer")
	want(s.ChangeMember(ctx, a, id, editor.Grant, "remove"), ErrConflict)
	_, err = pb.Roster(ctx)
	want(err, ErrMissing)
	pa.Leave()
	pb.Leave()
	view, err := s.Read(ctx, b, id, 0)
	check(err)
	if view.Editable || view.ProposalID != "" || view.Role != "viewer" {
		t.Fatal(view)
	}
	reply.Version = 4
	reply.Revision = 2
	reply.ID = uuid.NewString()
	want(s.Discuss(ctx, b, id, reply), ErrMissing)
	_, err = s.Save(ctx, b, id, Change{Base: 2, Content: draft})
	want(err, ErrMissing)
	change(view.Grant, "editor")
	_, err = s.Save(ctx, b, id, Change{Base: 2, Content: draft, Live: true, Grant: editor.Grant})
	want(err, ErrConflict)
	active, err := s.Read(ctx, b, id, 0)
	check(err)
	change(active.Grant, "remove")
	_, err = s.Discussions(ctx, b, id)
	want(err, ErrMissing)
	_, err = s.Enter(ctx, b, id, client)
	want(err, ErrMissing)
	if _, err := s.Read(ctx, c, id, 0); err != nil {
		t.Fatal("unrelated member lost access")
	}
	join(b, "commenter")
	list, err = s.Discussions(ctx, b, id)
	check(err)
	if len(list.Items) != 0 {
		t.Fatal("old thread leaked")
	}
	want(s.Discuss(ctx, b, id, reply), ErrMissing)
	edited.Markdown = "Before \U0001F310 Key - Gone"
	_, err = s.Save(ctx, a, id, Change{Content: &edited, Base: 2})
	check(err)
	check(s.Close())
	s, err = Open(path)
	check(err)
	list, err = s.Discussions(ctx, a, id)
	check(err)
	if len(list.Items) != 1 || list.Items[0].Offset != -1 || list.Items[0].Quote != "Key" {
		t.Fatal(list)
	}
}

func TestDocumentDiscussionPagesAndOffsets(t *testing.T) {
	ctx := t.Context()
	a := Owner{User: "owner", Namespace: "ns", Environment: "env"}
	s, err := Open(filepath.Join(t.TempDir(), "docs.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	id := uuid.NewString()
	if _, err := s.Save(ctx, a, id, Change{Content: &Content{Markdown: "A\U0001F310B\U0001F310C"}}); err != nil {
		t.Fatal(err)
	}
	anchors := map[string]int{"C": 6, "A": 0, "B": 3}
	for _, quote := range []string{"B", "A", "C", "B"} {
		change := CommentChange{ID: uuid.NewString(), Message: "Review", Quote: quote, Offset: anchors[quote], Revision: 1}
		if err := s.Discuss(ctx, a, id, change); err != nil {
			t.Fatal(err)
		}
	}
	list, err := s.Discussions(ctx, a, id)
	if err != nil || len(list.Items) != 4 {
		t.Fatal(list, err)
	}
	for _, item := range list.Items {
		if item.Offset != anchors[item.Quote] {
			t.Fatalf("misplaced %#v", item)
		}
	}
	thread := list.Items[0].ID
	for n := 1; n <= 51; n++ {
		if err := s.Discuss(ctx, a, id, CommentChange{ID: uuid.NewString(), Message: "Reply", Thread: thread, Version: n, Revision: 1}); err != nil {
			t.Fatal(err)
		}
	}
	latest, err := s.Replies(ctx, a, id, thread, 0)
	if err != nil || len(latest) != 50 || latest[0].Seq != 52 || latest[49].Seq != 3 {
		t.Fatal(len(latest), err)
	}
	first, err := s.Replies(ctx, a, id, thread, latest[49].Seq)
	if err != nil || len(first) != 1 || first[0].Seq != 2 {
		t.Fatal(first, err)
	}
}
