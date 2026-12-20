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

func TestDocumentWorkbooks(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "library.sqlite")
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	want := func(e, expected error) {
		t.Helper()
		if !errors.Is(e, expected) {
			t.Fatalf("%v, expected %v", e, expected)
		}
	}
	a := Owner{User: "a", Namespace: "n", Environment: "e"}
	b := a
	b.User = "b"
	old, id := uuid.NewString(), uuid.NewString()
	// Exercise the last released layout with existing user content and indexes.
	db, err := sqliteutil.Open(path, sqliteutil.Spec{Kind: "documents", MinimumVersion: 6, CurrentVersion: 6, Initialize: func(tx *sql.Tx) error {
		for n := 1; n < 5; n++ {
			if err := createTables(tx, n); err != nil {
				return err
			}
		}
		if _, err := tx.Exec("INSERT INTO documents VALUES(?,?,1,0)", old, key(a)); err != nil {
			return err
		}
		if _, err := tx.Exec("INSERT INTO versions VALUES(?,1,'Notes','Earlier',1)", old); err != nil {
			return err
		}
		if err := indexHead(ctx, tx, old, 1, "Notes", "Earlier"); err != nil {
			return err
		}
		if err := migrateCollaboration(tx); err != nil {
			return err
		}
		return migrateTeams(tx)
	}, Verify: func(tx *sql.Tx) error { return verifyDocs(tx, 6) }})
	check(err)
	check(db.Close())
	s, err := Open(path)
	check(err)
	defer func() { check(s.Close()) }()
	doc, err := s.Read(ctx, a, old, 0)
	check(err)
	if doc.Spreadsheet || doc.Workbook != nil || doc.Markdown != "Earlier" {
		t.Fatal(doc)
	}
	book := &Workbook{Version: 1, Sheets: []Worksheet{{ID: uuid.NewString(), Name: "Costs", Cells: map[string]string{"A1": "private value", "B2": "42", "C2": "=SUM(B2:B5)"}, Formats: map[string]int{"B2": 1}}}}
	put := Change{Content: &Content{Title: "Forecast"}, Workbook: book}
	first, err := s.Save(ctx, a, id, put)
	check(err)
	if !first.Spreadsheet || first.Workbook.Sheets[0].Cells["C2"] != "=SUM(B2:B5)" || first.Markdown != "" {
		t.Fatal(first)
	}
	// Empty optional maps disappear during marshaling and must not break a retry.
	book.Sheets[0].Widths = map[string]int{}
	retry, err := s.Save(ctx, a, id, put)
	check(err)
	if retry.Revision != 1 {
		t.Fatal(retry)
	}
	_, err = s.Save(ctx, a, id, Change{Content: &Content{Title: "Text"}, Base: 1})
	want(err, ErrInvalid)
	put.Base = 1
	_, err = s.Save(ctx, a, old, put)
	want(err, ErrInvalid)
	_, err = s.Read(ctx, b, id, 0)
	want(err, ErrMissing)
	_, err = s.Propose(ctx, a, id, 1, "", Content{Title: "bad"}, Origin{Thread: "t", Run: "r"})
	want(err, ErrMissing)
	for _, q := range []struct {
		term  string
		count int
	}{{"fore", 1}, {"private value", 0}, {"Notes", 0}} {
		hits, err := s.Search(ctx, a, SearchQuery{Filter: "sheetView", Query: q.term}, 10)
		check(err)
		if len(hits.Items) != q.count {
			t.Fatal(hits)
		}
	}
	inv, err := s.InviteRole(ctx, a, id, "editor")
	check(err)
	member, err := s.Join(ctx, b, inv.Code)
	check(err)
	if !member.Spreadsheet || !member.Editable {
		t.Fatal(member)
	}
	book.Sheets[0].Cells["B2"] = "75"
	_, err = s.Save(ctx, b, id, put)
	want(err, ErrConflict)
	put.Grant = member.Grant
	put.Live = true
	_, err = s.Save(ctx, b, id, put)
	check(err)
	book.Sheets[0].Cells["B2"] = "90"
	_, err = s.Save(ctx, b, id, put)
	want(err, ErrConflict)
	restored, err := s.Save(ctx, a, id, Change{Base: 2, Restore: 1})
	check(err)
	if restored.Revision != 3 || restored.Workbook.Sheets[0].Cells["B2"] != "42" {
		t.Fatal(restored)
	}
	archived := true
	_, err = s.Save(ctx, a, id, Change{Base: 3, Archived: &archived})
	check(err)
	_, err = s.Read(ctx, b, id, 2)
	want(err, ErrMissing)
	check(s.Close())
	s, err = Open(path)
	check(err)
	history, err := s.List(ctx, a, id, 0)
	check(err)
	if len(history) != 4 || !history[3].Spreadsheet {
		t.Fatal(history)
	}
	earlier, err := s.Read(ctx, a, id, 2)
	check(err)
	if earlier.Workbook.Sheets[0].Cells["B2"] != "75" {
		t.Fatal(earlier)
	}
}
func TestWorkbookBounds(t *testing.T) {
	tab := Worksheet{ID: uuid.NewString(), Name: "Data", Cells: map[string]string{}}
	b := Workbook{Version: 1, Sheets: []Worksheet{tab}}
	if CellAddress(MaxRows, MaxColumns) != "CZ10000" {
		t.Fatal("coordinate bounds")
	}
	for _, key := range []string{"A0", "A01", "AA-3", "@1", "DA1", "A10001", "a1", "constructor"} {
		tab.Cells[key] = "1"
		if _, err := b.encode(); err == nil {
			t.Fatal(key)
		}
		delete(tab.Cells, key)
	}
	tab.Cells["CZ10000"] = strings.Repeat("v", 8193)
	if _, err := b.encode(); err == nil {
		t.Fatal("oversize cell")
	}
	tab.Cells["CZ10000"] = "00123"
	if _, err := b.encode(); err != nil {
		t.Fatal(err)
	}
	b.Sheets = append(b.Sheets, Worksheet{ID: uuid.NewString(), Name: "DATA", Cells: map[string]string{}})
	if _, err := b.encode(); err == nil {
		t.Fatal("duplicate sheet name")
	}
}
