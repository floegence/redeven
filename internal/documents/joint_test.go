package documents

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestDocumentJointReview(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "docs.db")
	a := Owner{User: "owner", Namespace: "ns", Environment: "runtime"}
	b := a
	b.User = "guest"
	root, target, ref := uuid.NewString(), uuid.NewString(), uuid.NewString()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	s, err := Open(path)
	check(err)
	defer func() { check(s.Close()) }()
	save := func(id string, base int64, text string) {
		_, err := s.Save(ctx, a, id, Change{Base: base, Content: &Content{Title: "Brief", Markdown: text}})
		check(err)
	}
	grant := func(id string, edit bool) {
		code, err := s.Invite(ctx, a, id, edit)
		check(err)
		_, err = s.Join(ctx, b, code.Code)
		check(err)
	}
	for _, id := range []string{root, target, ref} {
		save(id, 0, "A\n\nB")
		grant(id, id != ref)
	}
	in := JointRequest{Request: "align", Sources: []Reference{{root, 1, true}, {target, 1, true}, {ref, 1, false}}}
	drafts := map[int]string{0: "First\n\nSecond", 1: "New"}
	if _, err := s.StageJoint(ctx, b, root, in, "", map[int]string{0: "Only one"}); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	review, err := s.StageJoint(ctx, b, root, in, "", drafts)
	check(err)
	if _, err := s.StageJoint(ctx, b, root, in, "", drafts); !errors.Is(err, ErrConflict) {
		t.Fatal("overwrote private review", err)
	}
	check(s.Close())
	s, err = Open(path)
	check(err)
	got, err := s.Joint(ctx, b, root)
	check(err)
	if got.ID != review.ID || len(got.Sources[0].Parts) != 2 {
		t.Fatal(got)
	}
	other, err := s.Joint(ctx, a, root)
	check(err)
	if other.ID != "" {
		t.Fatal("private review disclosed")
	}
	for _, invalid := range []map[string][]int{{root: {0}, target: {4}}, {ref: {0}}, {root: {1, 0}}, {root: {0, 0}}, {root: {0}, "unknown": {0}}} {
		if _, err := s.ApplyJoint(ctx, b, root, review.ID, invalid); !errors.Is(err, ErrInvalid) {
			t.Fatal(err)
		}
	}
	for _, id := range []string{root, target, ref} {
		doc, err := s.Read(ctx, a, id, 0)
		check(err)
		if doc.Revision != 1 {
			t.Fatal("partial write")
		}
	}
	approved := map[string][]int{root: {1}, target: {0}}
	save(ref, 1, "More")
	if _, err := s.ApplyJoint(ctx, b, root, review.ID, approved); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	if _, err := s.JointContext(ctx, b, root, in); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	in.Sources[2].Revision = 2
	in.Sources[2].Edit = true
	if _, err := s.JointContext(ctx, b, root, in); !errors.Is(err, ErrMissing) {
		t.Fatal("viewer can edit", err)
	}
	in.Sources[2].Edit = false
	review, err = s.StageJoint(ctx, b, root, in, "", drafts)
	check(err)
	check(s.Revoke(ctx, a, ref))
	grant(ref, false)
	if _, err := s.ApplyJoint(ctx, b, root, review.ID, approved); !errors.Is(err, ErrConflict) {
		t.Fatal("regrant resurrected stale review", err)
	}
	review, err = s.StageJoint(ctx, b, root, in, "", drafts)
	check(err)
	// Simulate failure after appending the first revision. The private plan,
	// index and heads must roll back together so the review can still be used.
	_, err = s.db.Exec(`CREATE TEMP TRIGGER fail_second BEFORE INSERT ON versions WHEN NEW.doc='` + target + `' BEGIN SELECT RAISE(ABORT,'test failure'); END`)
	check(err)
	if _, err := s.ApplyJoint(ctx, b, root, review.ID, approved); err == nil {
		t.Fatal("partial batch succeeded")
	}
	_, err = s.db.Exec("DROP TRIGGER fail_second")
	check(err)
	unchanged, err := s.Read(ctx, a, root, 0)
	check(err)
	if unchanged.Revision != 1 {
		t.Fatal(unchanged)
	}
	hits, err := s.Search(ctx, a, SearchQuery{Query: "Second"}, 5)
	check(err)
	if len(hits.Items) > 0 {
		t.Fatal("rolled back change visible in search")
	}
	changes, stop := s.Subscribe(a)
	defer stop()
	doc, err := s.ApplyJoint(ctx, b, root, review.ID, approved)
	check(err)
	if doc.Markdown != "A\n\nSecond" || doc.Revision != 2 {
		t.Fatal(doc)
	}
	doc, err = s.Read(ctx, a, target, 0)
	check(err)
	if doc.Markdown != "New" || doc.Revision != 2 {
		t.Fatal(doc)
	}
	select {
	case <-changes:
	default:
		t.Fatal("owner not notified")
	}
	if _, err := s.ApplyJoint(ctx, b, root, review.ID, approved); !errors.Is(err, ErrConflict) {
		t.Fatal("duplicate submit", err)
	}
	for i := range in.Sources {
		in.Sources[i].Revision = 2
		in.Sources[i].Edit = false
	}
	answer, err := s.StageJoint(ctx, b, root, in, "Private answer", nil)
	check(err)
	if answer.Answer != "Private answer" {
		t.Fatal(answer)
	}
	in.Previous = answer.ID
	replacement, err := s.StageJoint(ctx, b, root, in, "New answer", nil)
	check(err)
	if err = s.DismissJoint(ctx, b, root, answer.ID); !errors.Is(err, ErrConflict) {
		t.Fatal("old dismissal consumed new result", err)
	}
	check(s.DismissJoint(ctx, b, root, replacement.ID))
	in.Previous = ""
	in.Sources[2] = in.Sources[1]
	if _, err := s.JointContext(ctx, b, root, in); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	save(target, 2, strings.Repeat("a", 96<<10))
	in.Sources[1].Revision = 3
	if _, err := s.JointContext(ctx, b, root, in); !errors.Is(err, ErrContextLimit) {
		t.Fatal(err)
	}
}
