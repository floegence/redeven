package documents

import (
	"errors"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
)

func TestRangeRulesHistoryAndReview(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "store.db")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	o := Owner{User: "owner", Namespace: "test", Environment: "env"}
	id := uuid.NewString()
	tab := Worksheet{ID: uuid.NewString(), Name: "Plan", Cells: map[string]string{"A1": "Plan", "A2": "Doing", "B2": "FALSE", "C2": "2.5"}, Frozen: true}
	book := &Workbook{Version: 1, Sheets: []Worksheet{tab}}
	save := func(base int64) (Document, error) {
		return s.Save(ctx, o, id, Change{Base: base, Workbook: book, Content: &Content{Title: "Plan"}})
	}
	if _, err = save(0); err != nil {
		t.Fatal(err)
	}
	tab.Frozen = false
	tab.FreezeRows = 1
	book.Sheets[0] = tab
	if doc, e := save(1); e != nil || doc.Revision != 1 {
		t.Fatal("legacy pane normalization created a revision", doc.Revision, e)
	}
	tab.FreezeRows = 2
	tab.FreezeCols = 2
	tab.Merges = map[string]bool{"A1:B1": true}
	tab.Validation = map[string]GridRule{"A2:A30": {Kind: "list", Args: []string{"Doing", "Done"}}, "B2:B30": {Kind: "check"}, "C2:C30": {Kind: "between", Args: []string{"0", "10"}}}
	tab.Conditions = map[string]GridRule{"C2:C30": {Kind: "above", Color: 2, Args: []string{"1"}}}
	book.Sheets[0] = tab
	if doc, e := save(1); e != nil || doc.Revision != 2 {
		t.Fatal(doc.Revision, e)
	}
	scope := WritingScope{Kind: "cells", Selection: tab.ID + "!A1:C4"}
	if _, err = scope.CellEdits(book, `[["A2","Done"],["C3","1e1"],["B3","TRUE"]]`, false); err != nil {
		t.Fatal(err)
	}
	for _, reply := range []string{`[["A2","Other"]]`, `[["B1","Hidden"]]`, `[["B2","1"]]`, `[["C2","=1"]]`, `[["C2","10.01"]]`} {
		if _, err = scope.CellEdits(book, reply, false); !errors.Is(err, ErrInvalid) {
			t.Fatalf("accepted %s", reply)
		}
	}
	tab.Cells["C2"] = "100"
	if _, err = save(2); !errors.Is(err, ErrInvalid) {
		t.Fatal("invalid value saved", err)
	}
	tab.Cells["C2"] = "2.5"
	if _, err = s.Save(ctx, o, id, Change{Base: 2, Restore: 1}); err != nil {
		t.Fatal(err)
	}
	old, e := s.Read(ctx, o, id, 2)
	if e != nil || !sameWorkbook(book, old.Workbook) {
		t.Fatal("history did not preserve range metadata", e)
	}
	current, e := s.Read(ctx, o, id, 0)
	if e != nil || current.Workbook.Sheets[0].frozenRows() != 1 || len(current.Workbook.Sheets[0].Validation) != 0 {
		t.Fatal("restore lost legacy layout", e)
	}
}
func TestMalformedRangeMetadata(t *testing.T) {
	for name, tab := range map[string]Worksheet{
		"pane":          {FreezeRows: 21},
		"ambiguous":     {Frozen: true, FreezeRows: 1},
		"crossing":      {FreezeCols: 1, Merges: map[string]bool{"A1:C3": true}},
		"hidden":        {Cells: map[string]string{"B1": "hidden"}, Merges: map[string]bool{"A1:C1": true}},
		"overlap":       {Merges: map[string]bool{"A1:B3": true, "B3:C3": true}},
		"large":         {Merges: map[string]bool{"A1:F10000": true}},
		"bounds":        {Merges: map[string]bool{"A1:DA1": true}},
		"check":         {Validation: map[string]GridRule{"A1:A1": {Kind: "check"}}, Merges: map[string]bool{"A1:A2": true}},
		"rule overlap":  {Validation: map[string]GridRule{"C1:C2": {Kind: "check"}, "C2:C4": {Kind: "check"}}},
		"duplicate":     {Validation: map[string]GridRule{"A1:A2": {Kind: "list", Args: []string{"x", "x"}}}},
		"invalid color": {Conditions: map[string]GridRule{"A1:A2": {Kind: "contains", Color: 8, Args: []string{"ok"}}}},
		"not a number":  {Validation: map[string]GridRule{"A1:A2": {Kind: "between", Args: []string{"0", "NaN"}}}},
	} {
		tab.ID = uuid.NewString()
		if tab.validLayout() {
			t.Error(name)
		}
	}
}
