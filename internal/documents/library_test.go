package documents

import (
	"database/sql"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/google/uuid"
)

func TestDocumentPrivateLibrary(t *testing.T) {
	path := filepath.Join(t.TempDir(), "docs.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := t.Context()
	a := Owner{User: "a", Namespace: "ns", Environment: "env"}
	b := a
	b.User = "b"
	folder, id := uuid.NewString(), uuid.NewString()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	check(s.ChangeFolder(ctx, a, folder, "", "Notes"))
	if !errors.Is(s.ChangeFolder(ctx, a, uuid.NewString(), "", "notes"), ErrConflict) {
		t.Fatal("duplicate name")
	}
	if !errors.Is(s.ChangeFolder(ctx, a, folder, "wrong", ""), ErrConflict) {
		t.Fatal("stale delete")
	}
	_, err = s.Save(ctx, a, id, Change{Content: &Content{Title: "A"}, Folder: folder})
	check(err)
	invitation, err := s.Invite(ctx, a, id, true)
	check(err)
	_, err = s.Join(ctx, b, invitation.Code)
	check(err)
	if err = s.Organize(ctx, b, id, PlacementChange{Folder: &folder}); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	ping, stop := s.Subscribe(b)
	defer stop()
	yes := true
	check(s.Organize(ctx, a, id, PlacementChange{Favorite: &yes}))
	check(s.Organize(ctx, a, id, PlacementChange{Pinned: &yes}))
	check(s.Organize(ctx, a, id, PlacementChange{Visit: true}))
	select {
	case <-ping:
		t.Fatal("private event leaked")
	default:
	}
	l, err := s.Library(ctx, a)
	check(err)
	v := l.Items[0]
	if v.Revision != 1 || v.Folder != folder || !v.Pinned || !v.Favorite || v.Visited <= 0 {
		t.Fatal(v)
	}
	other, err := s.Library(ctx, b)
	check(err)
	if len(other.Folders) > 0 || other.Items[0].Placement != (Placement{}) {
		t.Fatal(other)
	}
	check(s.ChangeFolder(ctx, a, folder, "Notes", "Planning"))
	check(s.ChangeFolder(ctx, a, folder, "Planning", ""))
	doc, err := s.Read(ctx, a, id, 0)
	check(err)
	if doc.Folder != "" || !doc.Favorite || doc.Revision != 1 {
		t.Fatal(doc)
	}
	check(s.Organize(ctx, b, id, PlacementChange{Pinned: &yes}))
	check(s.Revoke(ctx, a, id))
	invitation, err = s.Invite(ctx, a, id, true)
	check(err)
	doc, err = s.Join(ctx, b, invitation.Code)
	check(err)
	if doc.Pinned {
		t.Fatal("revoked placement returned")
	}
}

func TestDocumentWritingHistory(t *testing.T) {
	path := filepath.Join(t.TempDir(), "docs.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if s != nil {
			_ = s.Close()
		}
	}()
	ctx := t.Context()
	a := Owner{User: "a", Namespace: "ns", Environment: "env"}
	b := a
	b.User = "b"
	id := uuid.NewString()
	check := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	_, err = s.Save(ctx, a, id, Change{Content: &Content{Markdown: "one two"}})
	check(err)
	invite, err := s.Invite(ctx, a, id, true)
	check(err)
	_, err = s.Join(ctx, b, invite.Code)
	check(err)
	v := WritingScope{ID: uuid.NewString(), Revision: 1, Kind: "source", Start: 4, End: 7, Selection: "two"}
	e := Exchange{Request: "Improve", Reply: "second"}
	for range 23 {
		check(s.AppendWriting(ctx, b, id, v, e))
		v.Total++
	}
	stale := v
	stale.Total--
	if err = s.AppendWriting(ctx, b, id, stale, e); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	changed := v
	changed.Selection = "one"
	if _, _, err = s.WritingContext(ctx, b, id, changed); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	check(s.Close())
	s, err = Open(path)
	check(err)
	page, err := s.Writing(ctx, b, id, v.ID, 0)
	check(err)
	if len(page.Turns) != 20 || page.First != 4 || len(page.Parts) != 1 || page.Passage != "two" {
		t.Fatal(page)
	}
	page, err = s.Writing(ctx, b, id, v.ID, page.First)
	check(err)
	if len(page.Turns) != 3 || page.First != 1 {
		t.Fatal(page)
	}
	rows, err := s.Writings(ctx, a, id)
	check(err)
	if len(rows) > 0 {
		t.Fatal(rows)
	}
	if _, err = s.Writing(ctx, a, id, v.ID, 0); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	source, history, err := s.WritingContext(ctx, b, id, v)
	check(err)
	if source != "two" || len(history) != 6 {
		t.Fatal(source, len(history))
	}
	for range 2 {
		check(s.AppendWriting(ctx, b, id, v, Exchange{Request: "Q", Reply: strings.Repeat("x", 50000), Ask: true}))
		v.Total++
	}
	_, history, err = s.WritingContext(ctx, b, id, v)
	check(err)
	if len(history) != 1 {
		t.Fatal(len(history))
	}
	_, err = s.Save(ctx, a, id, Change{Base: 1, Content: &Content{Markdown: "edited"}})
	check(err)
	if err = s.AppendWriting(ctx, b, id, v, e); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	page, err = s.Writing(ctx, b, id, v.ID, 0)
	check(err)
	if page.Parts != nil {
		t.Fatal("stale plan")
	}
	if err = s.DeleteWriting(ctx, b, id, v.ID, 1); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	check(s.DeleteWriting(ctx, b, id, v.ID, v.Total))
	v = WritingScope{ID: uuid.NewString(), Revision: 2, Kind: "body"}
	check(s.AppendWriting(ctx, b, id, v, e))
	check(s.Revoke(ctx, a, id))
	invite, err = s.Invite(ctx, a, id, true)
	check(err)
	_, err = s.Join(ctx, b, invite.Code)
	check(err)
	rows, err = s.Writings(ctx, b, id)
	check(err)
	if len(rows) != 0 {
		t.Fatal("revoked history returned")
	}
}

func TestDocumentVersionTwoMigration(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	owner := Owner{User: "a", Namespace: "ns", Environment: "env"}
	id, p := uuid.NewString(), uuid.NewString()
	db, err := sqliteutil.Open(path, sqliteutil.Spec{Kind: "documents", MinimumVersion: 2, CurrentVersion: 2, Initialize: func(tx *sql.Tx) error {
		for _, name := range []string{"documents", "versions", "members", "invites", "proposals", "chat_links"} {
			if _, err := tx.Exec(schema[name]); err != nil {
				return err
			}
		}
		if _, err := tx.Exec("INSERT INTO documents VALUES(?,?,1,0)", id, key(owner)); err != nil {
			return err
		}
		if _, err := tx.Exec("INSERT INTO versions VALUES(?,1,'Old','Text',1)", id); err != nil {
			return err
		}
		_, err := tx.Exec("INSERT INTO proposals VALUES(?,?,?,1,'Next','Draft')", p, key(owner), id)
		return err
	}, Verify: func(tx *sql.Tx) error { return verifySchema(tx, 2) }})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	review, err := s.Review(t.Context(), owner, id, p)
	if err != nil || review.Markdown != "Draft" || review.Parts[1].Before != "Text" {
		t.Fatal(review, err)
	}
}
