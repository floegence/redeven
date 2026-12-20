package documents

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestSheetPivotReview(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "docs.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	actor := Owner{Namespace: "n", Environment: "env", User: "owner"}
	id, tab, table := uuid.NewString(), uuid.NewString(), uuid.NewString()
	source := Worksheet{ID: tab, Name: "Orders", Cells: map[string]string{"B2": "Region", "C2": "Sales", "B3": "East", "C3": "90"}, Tables: map[string]DataTable{table: {Name: "Orders", Range: "B2:C4", Expand: true, Totals: true}}, Numbers: map[string]string{"C3": "$#,##0.00"}}
	book := &Workbook{Version: 1, Sheets: []Worksheet{source}}
	if _, err = s.Save(ctx, actor, id, Change{Content: &Content{Title: "Orders"}, Workbook: book}); err != nil {
		t.Fatal(err)
	}
	scope := WritingScope{ID: uuid.NewString(), Kind: "cells", Revision: 1, Selection: tab + "!B2:C4"}
	good := `{"kind":"pivot","row":1,"column":0,"value":2,"title":"Sales by region","aggregate":"sum","chart":"column"}`
	for _, bad := range []string{strings.Replace(good, "sum", "eval", 1), strings.Replace(good, "column\"}", "custom\"}", 1), strings.Replace(good, "2", "3", 1), strings.Replace(good, "2", "1", 1), strings.Replace(good, "0", "null", 1), strings.Replace(good, "{", `{"range":"E5:F9",`, 1), strings.Replace(good, "{", `{"value":2,`, 1)} {
		if _, e := scope.PivotProposal(book, bad); !errors.Is(e, ErrInvalid) {
			t.Error(bad, e)
		}
	}
	if err = s.AppendWriting(ctx, actor, id, scope, Exchange{Request: "Summary", Reply: good}); err != nil {
		t.Fatal(err)
	}
	review := &CellReview{Thread: scope.ID, Total: 1, Selected: []int{1}}
	if _, err = s.Save(ctx, actor, id, Change{Base: 1, CellReview: review}); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	review.Selected[0] = 0
	doc, err := s.Save(ctx, actor, id, Change{Base: 1, CellReview: review})
	if err != nil {
		t.Fatal(err)
	}
	got := doc.Workbook.Sheets[0]
	if got.Pivots[scope.ID].Range != "B2:C4" || got.Pivots[scope.ID].Aggregate != "sum" || got.Tables[table] != source.Tables[table] || got.Numbers["C3"] != "$#,##0.00" || sameWorkbook(book, doc.Workbook) {
		t.Fatal(got)
	}
	if _, err = s.Save(ctx, actor, id, Change{Base: 2, CellReview: review}); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
	past, err := s.Read(ctx, actor, id, 1)
	if err != nil || !sameWorkbook(past.Workbook, book) {
		t.Fatal(err)
	}
	p := got.Pivots[scope.ID]
	if p.TableID != "" {
		t.Fatal("model proposal escaped selection")
	}
	p.TableID = table
	if !p.valid(source) {
		t.Fatal("exact table range")
	}
	p.Range = "B2:C5"
	if p.valid(source) {
		t.Fatal("table mismatch")
	}
	source.Tables[uuid.NewString()] = DataTable{Name: "Overlap", Range: "C4:F6"}
	if source.validAnalysis() {
		t.Fatal("overlapping tables")
	}
}
func TestSheetNumberPatterns(t *testing.T) {
	for _, s := range []string{"0", "0.0#%", "€#,##0.00", "0.######"} {
		if !validPattern(s) {
			t.Error(s)
		}
	}
	for _, s := range []string{"", "0.", "0.%", "#", "0.0000###", "$0%", "\n0", "0.##0", "=SUM(A1)"} {
		if validPattern(s) {
			t.Error(s)
		}
	}
}
