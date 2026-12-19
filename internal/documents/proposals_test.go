package documents

import (
	"database/sql"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/google/uuid"
)

func TestDocumentsProposalLifecycle(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "docs.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	host := Owner{User: "owner", Namespace: "ns", Environment: "env"}
	member := host
	member.User = "member"
	id := uuid.NewString()
	origin := Origin{Thread: "thread", Run: "run"}
	if _, err := s.CreateFromChat(ctx, host, id, Content{Title: "First", Markdown: "before"}, origin); err != nil {
		t.Fatal(err)
	}
	join := func(editable bool) {
		t.Helper()
		i, err := s.Invite(ctx, host, id, editable)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = s.Join(ctx, member, i.Code); err != nil {
			t.Fatal(err)
		}
	}
	join(true)
	hostChanged, unsubscribe := s.Subscribe(host)
	defer unsubscribe()
	memberChanged, unsubscribeMember := s.Subscribe(member)
	defer unsubscribeMember()
	after := Content{Title: "Second", Markdown: "after"}
	p, err := s.Propose(ctx, member, id, 1, "", after, origin)
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-memberChanged:
	default:
		t.Fatal("missing private notification")
	}
	select {
	case <-hostChanged:
		t.Fatal("proposal leaked to owner")
	default:
	}
	if _, err := s.Proposal(ctx, host, id, p.ID); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	if _, err := s.Save(ctx, host, id, Change{Base: 1, ProposalID: p.ID}); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	if _, err := s.Propose(ctx, member, id, 1, "", after, origin); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	next, err := s.Propose(ctx, member, id, 1, p.ID, Content{Title: "Revised", Markdown: "new draft"}, origin)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Dismiss(ctx, member, id, p.ID); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	if _, err := s.Save(ctx, member, id, Change{Base: 1, ProposalID: p.ID}); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	checkLinks := func(actor Owner, proposal string, want int) {
		t.Helper()
		rows, err := s.Links(ctx, actor, "thread", []string{"run"})
		if err != nil || len(rows["run"]) != want || want > 0 && rows["run"][0].ProposalID != proposal {
			t.Fatal(rows, err)
		}
	}
	checkLinks(member, next.ID, 1)
	checkLinks(host, "", 1)
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	s = reopened
	before, err := s.Read(ctx, member, id, 0)
	if err != nil || before.ProposalID != next.ID || before.Markdown != "before" || before.Revision != 1 {
		t.Fatal(before, err)
	}
	saved, err := s.Save(ctx, member, id, Change{Base: 1, ProposalID: next.ID})
	if err != nil || saved.Revision != 2 || saved.ProposalID != "" || saved.Markdown != "new draft" || saved.Title != "Revised" {
		t.Fatal(saved, err)
	}
	checkLinks(member, "", 1)
	p, err = s.Propose(ctx, member, id, 2, "", after, origin)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Save(ctx, host, id, Change{Base: 2, Restore: 1}); err != nil {
		t.Fatal(err)
	}
	for _, base := range []int64{2, 3} {
		if _, err = s.Save(ctx, member, id, Change{Base: base, ProposalID: p.ID}); !errors.Is(err, ErrConflict) {
			t.Fatal(err)
		}
	}
	if draft, err := s.Proposal(ctx, member, id, p.ID); err != nil || draft.Markdown != "after" {
		t.Fatal(draft, err)
	}
	if head, err := s.Dismiss(ctx, member, id, p.ID); err != nil || head.Revision != 3 || head.ProposalID != "" {
		t.Fatal(head, err)
	}
	for _, operation := range []string{"downgrade", "revoke", "archive"} {
		p, err = s.Propose(ctx, member, id, 3, "", after, origin)
		if err != nil {
			t.Fatal(err)
		}
		switch operation {
		case "downgrade":
			join(false)
		case "revoke":
			err = s.Revoke(ctx, host, id)
		case "archive":
			archived := true
			_, err = s.Save(ctx, host, id, Change{Base: 3, Archived: &archived})
		}
		if err != nil {
			t.Fatal(err)
		}
		if _, err = s.Proposal(ctx, member, id, p.ID); !errors.Is(err, ErrMissing) {
			t.Fatal(operation, err)
		}
		if operation != "downgrade" {
			checkLinks(member, "", 0)
		}
		if operation != "archive" {
			join(true)
			if _, err = s.Proposal(ctx, member, id, p.ID); !errors.Is(err, ErrMissing) {
				t.Fatal("restored suggestion", err)
			}
		}
	}
}

func TestDocumentsMigrateVersionOne(t *testing.T) {
	for _, invalid := range []bool{false, true} {
		path := filepath.Join(t.TempDir(), "legacy.sqlite")
		owner := Owner{User: "host", Namespace: "ns", Environment: "env"}
		id := uuid.NewString()
		db, err := sqliteutil.Open(path, sqliteutil.Spec{Kind: "documents", MinimumVersion: 1, CurrentVersion: 1, Initialize: func(tx *sql.Tx) error {
			for _, name := range []string{"documents", "versions", "members", "invites"} {
				if _, err := tx.Exec(schema[name]); err != nil {
					return err
				}
			}
			if _, err := tx.Exec("INSERT INTO documents VALUES(?,?,1,0)", id, key(owner)); err != nil {
				return err
			}
			if _, err := tx.Exec("INSERT INTO versions VALUES(?,1,'Existing','Preserved',1)", id); err != nil {
				return err
			}
			if invalid {
				_, err := tx.Exec("CREATE TABLE unexpected(id TEXT)")
				return err
			}
			return nil
		}, Verify: func(*sql.Tx) error { return nil }})
		if err != nil {
			t.Fatal(err)
		}
		if err = db.Close(); err != nil {
			t.Fatal(err)
		}
		s, err := Open(path)
		if invalid {
			if err == nil {
				_ = s.Close()
				t.Fatal("accepted foreign schema")
			}
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		doc, err := s.Read(t.Context(), owner, id, 1)
		if err != nil || doc.Markdown != "Preserved" {
			t.Fatal(doc, err)
		}
		if _, err = s.Propose(t.Context(), owner, id, 1, "", Content{Title: "Next"}, Origin{Thread: "conversation", Run: "run"}); err != nil {
			t.Fatal(err)
		}
		_ = s.Close()
	}
}
