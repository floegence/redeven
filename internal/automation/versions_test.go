package automation

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"
	"time"
)

func TestVersionHistoryRestoreAndUndoPreservePublications(t *testing.T) {
	path := filepath.Join(t.TempDir(), "workflows.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	d := Definition{Format: FlowFormat, Title: "Original", Goal: "Retain evidence", Model: "test/model", WorkingDirectory: "/work", Nodes: []Node{{ID: "task", Title: "Work", Kind: "task", Instruction: "Original instruction", Parameters: json.RawMessage(`{"exact":9007199254740993}`)}}, MaxConcurrent: 1, TimeoutSeconds: 60}
	w, err := s.Create(ctx, testOwner, "versions", d)
	if err != nil {
		t.Fatal(err)
	}
	g := Grant{Model: d.Model, WorkingDirectory: d.WorkingDirectory, Enabled: true, Authority: GrantAuthority{Namespace: "n", App: "a", Read: true, Write: true, Execute: true}, ExpiresAt: time.Now().Add(time.Hour)}
	p, err := s.Publish(ctx, testOwner, w.ID, w.Revision, g)
	if err != nil {
		t.Fatal(err)
	}
	w, _ = s.Get(ctx, testOwner, w.ID)
	d.Title = "Current draft"
	d.Nodes[0].Instruction = "Revised instruction"
	w, err = s.Save(ctx, testOwner, w.ID, w.Revision, d)
	if err != nil {
		t.Fatal(err)
	}
	request := RestoreVersionRequest{RequestID: "restore", ExpectedRevision: w.Revision, Version: 1}
	if _, err = s.db.Exec(`CREATE TRIGGER reject_restore BEFORE INSERT ON workflow_edits BEGIN SELECT RAISE(ABORT,'reject receipt'); END`); err != nil {
		t.Fatal(err)
	}
	if _, err = s.RestoreVersion(ctx, testOwner, w.ID, request); err == nil {
		t.Fatal("partial restore accepted")
	}
	unchanged, _ := s.Get(ctx, testOwner, w.ID)
	if jsonText(unchanged) != jsonText(w) {
		t.Fatal("failed restore mutated draft")
	}
	if _, err = s.db.Exec(`DROP TRIGGER reject_restore`); err != nil {
		t.Fatal(err)
	}
	receipt, err := s.RestoreVersion(ctx, testOwner, w.ID, request)
	if err != nil {
		t.Fatal(err)
	}
	restored, _ := s.Get(ctx, testOwner, w.ID)
	if restored.PublishedVersion != 1 || restored.PublishedRevision == restored.Revision || jsonText(restored.Definition) != jsonText(p.Definition) {
		t.Fatal("restore changed publication or lost content", restored)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	again, err := s.RestoreVersion(ctx, testOwner, w.ID, request)
	if err != nil || jsonText(again) != jsonText(receipt) {
		t.Fatal("retry lost receipt", err)
	}
	changed := request
	changed.Version = 2
	if _, err = s.RestoreVersion(ctx, testOwner, w.ID, changed); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	stale := request
	stale.RequestID = "stale"
	if _, err = s.RestoreVersion(ctx, testOwner, w.ID, stale); !errors.Is(err, ErrConflict) {
		t.Fatal("stale restore accepted", err)
	}
	independent := restored.Definition
	independent.Goal = "Independent later change"
	newer, err := s.Save(ctx, testOwner, w.ID, restored.Revision, independent)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.UndoEdit(ctx, testOwner, w.ID, UndoEditRequest{RequestID: "undo", ExpectedRevision: newer.Revision, EditRequestID: receipt.RequestID}); err != nil {
		t.Fatal(err)
	}
	undone, _ := s.Get(ctx, testOwner, w.ID)
	d.Goal = independent.Goal
	if jsonText(undone.Definition) != jsonText(d.withNodeArray()) {
		t.Fatal("prior draft lost", undone.Definition)
	}
	kept, _ := s.Publication(ctx, testOwner, w.ID, 1)
	if jsonText(kept) != jsonText(p) {
		t.Fatal("publication changed")
	}
	grant, _ := s.GrantVersion(ctx, testOwner, w.ID, 1)
	if !grant.Enabled {
		t.Fatal("grant changed")
	}
	for range 32 {
		w, _ = s.Get(ctx, testOwner, w.ID)
		if _, err = s.Publish(ctx, testOwner, w.ID, w.Revision, g); err != nil {
			t.Fatal(err)
		}
	}
	changed.Version = 2
	if _, err = s.RestoreVersion(ctx, testOwner, w.ID, changed); !errors.Is(err, ErrConflict) {
		t.Fatal("changed restore identity accepted", err)
	}
	page, err := s.Versions(ctx, testOwner, w.ID, 0)
	if err != nil || len(page.Items) != 30 || page.Items[0].Version != 33 || page.NextBefore != 4 {
		t.Fatal(page, err)
	}
	tail, err := s.Versions(ctx, testOwner, w.ID, page.NextBefore)
	if err != nil || len(tail.Items) != 3 || tail.Items[2].Version != 1 || tail.NextBefore != 0 {
		t.Fatal(tail, err)
	}
	for _, owner := range []Owner{{User: "foreign", Environment: testOwner.Environment}, {User: testOwner.User, Environment: "foreign"}} {
		if _, err = s.Versions(ctx, owner, w.ID, 0); !errors.Is(err, ErrNotFound) {
			t.Fatal("foreign history", err)
		}
		if _, err = s.RestoreVersion(ctx, owner, w.ID, request); !errors.Is(err, ErrNotFound) {
			t.Fatal("foreign restore", err)
		}
	}
}
