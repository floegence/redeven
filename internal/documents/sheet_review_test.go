package documents

import (
	"errors"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
)

func TestWorkbookPrivateCellReview(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "library.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	author := Owner{Namespace: "n", Environment: "env", User: "owner"}
	other := author
	other.User = "other"
	id, tab := uuid.NewString(), uuid.NewString()
	book := &Workbook{Version: 1, Sheets: []Worksheet{{ID: tab, Name: "Costs", Cells: map[string]string{"A1": "100", "B1": "=A1*2", "D1": "outside"}}}}
	_, err = s.Save(ctx, author, id, Change{Content: &Content{Title: "Budget"}, Workbook: book})
	if err != nil {
		t.Fatal(err)
	}
	invitation, err := s.InviteRole(ctx, author, id, "editor")
	if err != nil {
		t.Fatal(err)
	}
	peer, err := s.Join(ctx, other, invitation.Code)
	if err != nil {
		t.Fatal(err)
	}
	scope := WritingScope{ID: uuid.NewString(), Kind: "cells", Revision: 1, Selection: tab + "!A1:C2"}
	source, err := scope.SheetContext(book, map[string]string{"B1": "200"})
	if err != nil || source.Inputs["B1"] != "=A1*2" || len(source.Inputs) != 2 || source.Results["B1"] != "200" {
		t.Fatal(source, err)
	}
	if _, err = scope.SheetContext(book, map[string]string{"D1": "outside"}); err == nil {
		t.Fatal("unscoped result")
	}
	for _, sel := range []string{tab + "!A1:A1001", tab + "!A1:DA1", tab + "!Z5:B2", uuid.NewString() + "!A1:C2"} {
		bad := scope
		bad.Selection = sel
		if _, _, err = s.WritingContext(ctx, author, id, bad); err == nil {
			t.Fatal(sel)
		}
	}
	for _, reply := range []string{`[["D1","1"]]`, `[["A1","one"],["A1","two"]]`, `[["A1",null]]`, `[["B2",9]]`, `[["A1","=WEBSERVICE(C3)"]]`, `[["A1","100"]]`, `[["C2","new",0]]`, `[]`} {
		if err = s.AppendWriting(ctx, author, id, scope, Exchange{Request: "Edit", Reply: reply}); !errors.Is(err, ErrInvalid) {
			t.Fatal(reply, err)
		}
	}
	if _, err = scope.CellEdits(book, `[["C1","text"]]`, true); err == nil {
		t.Fatal("non-formula")
	}
	if err = s.AppendWriting(ctx, author, id, scope, Exchange{Request: "Margins", Reply: `[["C1","=B1-A1"],["A1",""]]`}); err != nil {
		t.Fatal(err)
	}
	if err = s.AppendWriting(ctx, other, id, scope, Exchange{Request: "Check", Ask: true, Reply: "Valid"}); !errors.Is(err, ErrConflict) {
		t.Fatal("stale grant", err)
	}
	scope.Total++
	review := &CellReview{Thread: scope.ID, Total: 1, Selected: []int{0}}
	change := Change{Base: 1, CellReview: review}
	if _, err = s.Writing(ctx, other, id, scope.ID, 0); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	if _, err = s.Save(ctx, other, id, Change{Base: 1, Grant: peer.Grant, CellReview: review}); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	if err = s.AppendWriting(ctx, author, id, scope, Exchange{Ask: true, Request: "Why?", Reply: "Check C1"}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Save(ctx, author, id, change); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	review.Total = 2
	for _, pick := range [][]int{nil, {1, 1}, {1, 3}, {-1}} {
		review.Selected = pick
		if _, err = s.Save(ctx, author, id, change); !errors.Is(err, ErrInvalid) {
			t.Fatal(pick, err)
		}
	}
	review.Selected = []int{0}
	doc, err := s.Save(ctx, author, id, change)
	if err != nil || doc.Revision != 2 || doc.Workbook.Sheets[0].Cells["C1"] != "=B1-A1" || doc.Workbook.Sheets[0].Cells["A1"] != "100" {
		t.Fatal(doc, err)
	}
	if _, err = s.Save(ctx, author, id, change); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	change.Base = 2
	if _, err = s.Save(ctx, author, id, change); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	page, err := s.Writing(ctx, author, id, scope.ID, 0)
	if err != nil || len(page.Turns) != 2 || len(page.Parts) != 0 {
		t.Fatal(page, err)
	}
}
