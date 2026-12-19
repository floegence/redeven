package documents

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestDocumentsLifecycle(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "docs.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	desktop := Owner{User: "local", Namespace: "ns", Environment: "env"}
	browser := desktop
	browser.User = "independent"
	other := desktop
	other.Namespace = "elsewhere"
	changed, stop := s.Subscribe(browser)
	defer stop()
	id := uuid.NewString()
	save := func(o Owner, base int64, body string, want error) {
		t.Helper()
		doc, e := s.Save(ctx, o, id, Change{Base: base, Content: &Content{Title: "Brief", Markdown: body}})
		if !errors.Is(e, want) || e == nil && doc.Markdown != body {
			t.Fatalf("save: %+v %v, want %v", doc, e, want)
		}
	}
	save(desktop, 0, "private", nil)
	save(desktop, 0, "private", nil)
	save(desktop, 1, "shared", nil)
	select {
	case <-changed:
		t.Fatal("private notification")
	default:
	}
	if _, err := s.Read(ctx, other, id, 0); !errors.Is(err, ErrMissing) {
		t.Fatal("scope leak", err)
	}
	invite := func(edit bool) string {
		t.Helper()
		i, e := s.Invite(ctx, desktop, id, edit)
		if e != nil {
			t.Fatal(e)
		}
		return i.Code
	}
	code := invite(false)
	doc, err := s.Join(ctx, browser, code)
	if err != nil || doc.Editable || doc.Markdown != "shared" {
		t.Fatal(doc, err)
	}
	if _, err := s.Join(ctx, other, code); !errors.Is(err, ErrMissing) {
		t.Fatal("reused invitation", err)
	}
	if _, err := s.Read(ctx, browser, id, 1); !errors.Is(err, ErrMissing) {
		t.Fatal("history leak", err)
	}
	save(browser, 2, "read only", ErrMissing)
	if _, err := s.Join(ctx, browser, invite(true)); err != nil {
		t.Fatal(err)
	}
	<-changed
	save(desktop, 2, "desktop", nil)
	select {
	case <-changed:
	default:
		t.Fatal("missing invalidation")
	}
	save(browser, 2, "concurrent", ErrConflict)
	save(browser, 3, "accepted", nil)
	save(desktop, 4, strings.Repeat("x", MaxBytes+1), ErrInvalid)
	if _, err := s.Save(ctx, browser, id, Change{Base: 4, Restore: 1}); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	restored, err := s.Save(ctx, desktop, id, Change{Base: 4, Restore: 2})
	if err != nil || restored.Markdown != "shared" || restored.Revision != 5 {
		t.Fatal(restored, err)
	}
	history, err := s.List(ctx, browser, id, 5)
	if err != nil || len(history) != 3 || history[0].Revision != 4 {
		t.Fatal(history, err)
	}
	code = invite(true)
	if err := s.Revoke(ctx, desktop, id); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Join(ctx, browser, code); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	save(browser, 5, "revoked", ErrMissing)
	if _, err := s.Join(ctx, browser, invite(true)); err != nil {
		t.Fatal(err)
	}
	archived := true
	if _, err := s.Save(ctx, desktop, id, Change{Base: 5, Archived: &archived}); err != nil {
		t.Fatal(err)
	}
	save(browser, 6, "revoked", ErrMissing)
	save(desktop, 6, "archived", ErrMissing)
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	archived = false
	doc, err = s.Save(ctx, desktop, id, Change{Base: 6, Archived: &archived})
	if err != nil || doc.Revision != 7 || !doc.Editable {
		t.Fatal(doc, err)
	}
	if records, err := s.List(ctx, browser, "", 0); err != nil || len(records) != 0 {
		t.Fatal(records, err)
	}
}

func TestConcurrentSavesAndHistoryPages(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "docs.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	actor := Owner{User: "owner", Namespace: "local", Environment: "env"}
	id := uuid.NewString()
	save := func(base int64, body string) error {
		_, err := s.Save(ctx, actor, id, Change{Base: base, Content: &Content{Markdown: body}})
		return err
	}
	if err := save(0, "start"); err != nil {
		t.Fatal(err)
	}
	results := make(chan error, 2)
	for _, value := range []string{"first", "second"} {
		go func() { results <- save(1, value) }()
	}
	a, b := <-results, <-results
	if !((errors.Is(a, ErrConflict) && b == nil) || (errors.Is(b, ErrConflict) && a == nil)) {
		t.Fatal(a, b)
	}
	for version := int64(2); version < 54; version++ {
		if err := save(version, strings.Repeat("d", int(version))); err != nil {
			t.Fatal(err)
		}
	}
	page, err := s.List(ctx, actor, id, 0)
	if err != nil || len(page) != 50 || page[0].Revision != 54 || page[49].Revision != 5 {
		t.Fatal(len(page), err)
	}
	page, err = s.List(ctx, actor, id, page[49].Revision)
	if err != nil || len(page) != 4 || page[3].Revision != 1 {
		t.Fatal(len(page), err)
	}
}

func TestInvitationReplacementExpiryAndScope(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "docs.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	actor := Owner{User: "owner", Namespace: "local", Environment: "env"}
	member := actor
	member.User = "member"
	id := uuid.NewString()
	if _, err := s.Save(ctx, actor, id, Change{Content: &Content{Title: "Plan"}}); err != nil {
		t.Fatal(err)
	}
	first, err := s.Invite(ctx, actor, id, true)
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.Invite(ctx, actor, id, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Join(ctx, member, first.Code); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	other := member
	other.Environment = "elsewhere"
	if _, err := s.Join(ctx, other, second.Code); !errors.Is(err, ErrMissing) {
		t.Fatalf("cross-environment redemption: %v", err)
	}
	if _, err := s.db.ExecContext(ctx, "UPDATE invites SET expires=0 WHERE doc=?", id); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Join(ctx, member, second.Code); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
}
