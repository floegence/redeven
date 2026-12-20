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

func TestAdvancedPivotProposal(t *testing.T) {
	tab := uuid.NewString()
	source := Worksheet{ID: tab, Name: "Ledger", Cells: map[string]string{"A1": "Date", "B1": "Sales", "C1": "Cost", "D1": "Market"}}
	book := &Workbook{Version: 1, Sheets: []Worksheet{source}}
	scope := WritingScope{ID: uuid.NewString(), Kind: "cells", Selection: tab + "!A1:D9"}
	good := `{"kind":"pivot","title":"Profit","row":1,"column":0,"value":2,"aggregate":"sum","chart":"line","levels":[4],"slicer":4,"date":"quarter","measures":[{"field":2,"aggregate":"sum","op":"-","operand":3}]}`
	pivot, err := scope.PivotProposal(book, good)
	if err != nil {
		t.Fatal(err)
	}
	from, err := scope.PivotProposal(book, pivot.Proposal())
	if err != nil || from.Range != "A1:D9" || from.Measures[0].Op != "-" || from.Date != "quarter" || from.Slicer != 4 || from.Levels[0] != 4 {
		t.Fatal(from, err)
	}
	for _, pair := range [][2]string{{"[4]", "[4,4]"}, {"[4]", "[1]"}, {"[4]", "[5]"}, {"quarter", "fiscal"}, {`"slicer":4`, `"slicer":5`}, {`"operand":3`, `"operand":0`}, {`"op":"-"`, `"op":"eval"`}, {`"field":2`, `"field":2,"field":2`}, {`"field":2`, `"field":2,"formula":"=A1"`}, {`"levels":[4]`, `"range":"A1:L9"`}, {`"measures":[`, `"measures":[null,`}} {
		if _, err = scope.PivotProposal(book, strings.Replace(good, pair[0], pair[1], 1)); !errors.Is(err, ErrInvalid) {
			t.Error(pair, err)
		}
	}
}
func TestCleanEditsScopeAndEmptyResult(t *testing.T) {
	tab := uuid.NewString()
	scope := WritingScope{Kind: "cells", Selection: tab + "!A1:B3"}
	book := &Workbook{Version: 1, Sheets: []Worksheet{{ID: tab, Name: "Ledger", Cells: map[string]string{"A1": " jo ", "A2": "=B3+1", "C1": "Outside"}}}}
	for _, reply := range []string{`[["C1","x"]]`, `[["B1","x"]]`, `[["A2","x"]]`, `[["A1"," =B3"]]`, `[["A1",""]]`, `null`} {
		if _, err := scope.CleanEdits(book, reply); !errors.Is(err, ErrInvalid) {
			t.Error(reply, err)
		}
	}
	for _, reply := range []string{`[["A1","Jo"]]`, `[]`} {
		if _, err := scope.CleanEdits(book, reply); err != nil {
			t.Fatal(reply, err)
		}
	}
}
func TestLiveSheetBacklink(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "docs.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	actor := Owner{Namespace: "n", Environment: "env", User: "owner"}
	source, doc, tab := uuid.NewString(), uuid.NewString(), uuid.NewString()
	book := &Workbook{Version: 1, Sheets: []Worksheet{{ID: tab, Name: "Sales", Cells: map[string]string{"B2": "Private value"}}}}
	if _, err = s.Save(ctx, actor, source, Change{Content: &Content{Title: "Workbook"}, Workbook: book}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Save(ctx, actor, doc, Change{Content: &Content{Title: "Report", Markdown: "[Live](#docs/" + source + "/sheet/" + tab + "/range/A1:B2)"}}); err != nil {
		t.Fatal(err)
	}
	links, err := s.Connections(ctx, actor, doc)
	if err != nil || len(links.Outgoing) != 1 || links.Outgoing[0].ID != source {
		t.Fatal(links, err)
	}
	if validSheetLink(tab+"/pivot/../../") || validSheetLink(tab+"/range/A1:CZ10000") {
		t.Fatal("malformed link")
	}
}

func TestSelectionSignalHints(t *testing.T) {
	s := &SheetContext{Range: "B2:C7", Inputs: map[string]string{"B2": "Price", "B3": "10", "B4": "20", "B5": "30", "B6": "500"}}
	good := SeriesHint{Next: []float64{2, 3, 4}, R2: .6, Outliers: []string{"B6"}}
	for _, bad := range []map[string]SeriesHint{
		{"D": good}, {"C": good}, {"B2": good},
		{"B": {Next: good.Next, R2: 2}}, {"B": {Next: good.Next[:2]}},
		{"B": {Next: good.Next, Outliers: []string{"B2"}}},
		{"B": {Next: good.Next, Outliers: []string{"C3"}}},
		{"B": {Next: good.Next, Outliers: []string{"B7"}}},
		{"B": {Next: good.Next, Outliers: []string{"B6", "B6"}}},
	} {
		if err := s.WithSignals(bad); !errors.Is(err, ErrInvalid) || s.Signals != nil {
			t.Fatal(bad, err)
		}
	}
	if err := s.WithSignals(map[string]SeriesHint{"B": good}); err != nil || s.Signals["B"].Next[2] != 4 {
		t.Fatal(err)
	}
	s.Inputs["C3"] = strings.Repeat("a", 64<<10)
	if err := s.WithSignals(map[string]SeriesHint{"B": good}); !errors.Is(err, ErrContextLimit) {
		t.Fatal(err)
	}
}
