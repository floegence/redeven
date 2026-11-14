package tessiven

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

func TestCanvasDeletionFreezesWritesPurgesContentAndPreservesReceipts(t *testing.T) {
	path := filepath.Join(t.TempDir(), "canvases.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { s.Close() }()
	created, err := s.Create(t.Context(), "deleted-create", "Sensitive canvas")
	if err != nil {
		t.Fatal(err)
	}
	id := created.Canvas.ID
	saved, err := s.Save(t.Context(), SaveRequest{RequestID: "deleted-save", CanvasID: id, ExpectedVersion: 1, DocumentYAML: exampleDocument}, "flower")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.BindFlowerThread(t.Context(), id, "thread-owned"); err != nil {
		t.Fatal(err)
	}
	if err := s.BeginDelete(t.Context(), id, 1, "thread-owned"); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale delete: %v", err)
	}
	if err := s.BeginDelete(t.Context(), id, 2); !errors.Is(err, ErrFlowerThreadReferenced) {
		t.Fatalf("missing thread cleanup: %v", err)
	}
	if err := s.BeginDelete(t.Context(), id, 2, "thread-owned", "thread-child"); err != nil {
		t.Fatal(err)
	}
	c, err := s.Canvas(t.Context(), id)
	if err != nil || !c.Deleting {
		t.Fatalf("missing deleting state: %+v %v", c, err)
	}
	if _, err := s.Create(t.Context(), "deleted-create", "Sensitive canvas"); !errors.Is(err, ErrDeleting) {
		t.Fatalf("stale creation receipt: %v", err)
	}
	if _, err := s.Save(t.Context(), SaveRequest{RequestID: "late", CanvasID: id, ExpectedVersion: 2, DocumentYAML: exampleDocument}, "flower"); !errors.Is(err, ErrDeleting) {
		t.Fatalf("late save: %v", err)
	}
	if err := s.BindFlowerThread(t.Context(), id, "late-thread"); !errors.Is(err, ErrDeleting) {
		t.Fatalf("late admission: %v", err)
	}
	if err := s.Archive(t.Context(), id, 2, true); !errors.Is(err, ErrConflict) {
		t.Fatalf("late archive: %v", err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	ids, err := s.DeletionThreadIDs(t.Context(), id)
	if err != nil || len(ids) != 2 {
		t.Fatalf("durable cleanup plan: %v %v", ids, err)
	}
	// A failed final transaction must not remove one part of the document.
	if _, err := s.db.Exec(`CREATE TRIGGER reject_test_delete BEFORE DELETE ON canvases BEGIN SELECT RAISE(ABORT,'injected'); END`); err != nil {
		t.Fatal(err)
	}
	if err := s.CompleteDelete(t.Context(), id); err == nil {
		t.Fatal("injected delete succeeded")
	}
	if v, err := s.Version(t.Context(), id, 2); err != nil || v.Digest != saved.Version.Digest {
		t.Fatal("failed delete changed history")
	}
	if _, err := s.db.Exec(`DROP TRIGGER reject_test_delete`); err != nil {
		t.Fatal(err)
	}
	if err := s.CompleteDelete(t.Context(), id); err != nil {
		t.Fatal(err)
	}
	if err := s.BeginDelete(t.Context(), id, 2); err != nil {
		t.Fatal(err)
	}
	if err := s.CompleteDelete(t.Context(), id); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Version(t.Context(), id, 1); !errors.Is(err, ErrNotFound) {
		t.Fatalf("history readable: %v", err)
	}
	if _, err := s.Create(t.Context(), "deleted-create", "Sensitive canvas"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("receipt resurrected canvas: %v", err)
	}
	if _, err := s.Create(t.Context(), "deleted-create", "Different content"); !errors.Is(err, ErrRequestConflict) {
		t.Fatalf("receipt lost identity: %v", err)
	}
	var receipt string
	if err := s.db.QueryRow(`SELECT result_json FROM requests WHERE request_id='deleted-save'`).Scan(&receipt); err != nil || strings.Contains(receipt, "document_yaml") {
		t.Fatalf("deleted content retained: %s %v", receipt, err)
	}
	if referenced, err := s.FlowerThreadReferenced(t.Context(), "thread-owned"); err != nil || referenced {
		t.Fatal("stale conversation ownership")
	}
	if _, err := s.db.Exec(`DELETE FROM versions`); err == nil {
		t.Fatal("unrelated immutable versions became deletable")
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Canvas(t.Context(), id); !errors.Is(err, ErrNotFound) {
		t.Fatal("deleted canvas returned on restart")
	}
}

func TestDeletingEveryCanvasDoesNotRecreateStarterOnRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "canvases.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	list, err := s.List(t.Context(), "", "", false)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range list.Canvases {
		if err := s.DeleteWithoutConversations(t.Context(), c.ID, c.LatestVersion); err != nil {
			t.Fatal(err)
		}
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	list, err = s.List(t.Context(), "", "", false)
	if err != nil || len(list.Canvases) != 0 {
		t.Fatalf("starter resurrected: %+v %v", list, err)
	}
}
