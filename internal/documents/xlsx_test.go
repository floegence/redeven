package documents

import (
	"bytes"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"
)

func TestWorkbookExcelRoundTrip(t *testing.T) {
	book := &Workbook{Version: 1, Sheets: []Worksheet{
		{ID: uuid.NewString(), Name: "Costs", Cells: map[string]string{"A1": "Product", "B2": "12.5", "B3": "23", "C1": "'=2+3", "C2": "'00127", "C3": "TRUE", "D3": "=SUM(B2:B3)"}, Formats: map[string]int{"A1": 7, "B2": 16, "B3": 8, "E4": 2, "F3": 32 | 64 | 128 | 2<<8 | 3<<10 | 6<<13}, Frozen: true, Widths: map[string]int{"C": 130}},
		{ID: uuid.NewString(), Name: "Total", FreezeRows: 2, FreezeCols: 2, Merges: map[string]bool{"A1:B1": true}, Cells: map[string]string{"A1": "=Costs!D3"}},
	}}
	file, err := book.ExportExcel()
	if err != nil {
		t.Fatal(err)
	}
	f, err := excelize.OpenReader(bytes.NewReader(file))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if ty, e := f.GetCellType("Costs", "C1"); e != nil || ty != excelize.CellTypeSharedString {
		t.Fatal(ty, e)
	}
	if result, e := f.CalcCellValue("Total", "A1"); e != nil || result != "35.5" {
		t.Fatal(result, e)
	}
	next, err := ImportExcel(file)
	if err != nil {
		t.Fatal(err)
	}
	for i := range next.Sheets {
		next.Sheets[i].ID = book.Sheets[i].ID
	}
	if !sameWorkbook(book, next) {
		t.Fatalf("%+v", next)
	}
	for _, input := range []string{"=WEBSERVICE(A1)", "=cmd|'x'!A1", "=[remote]Tab!D1"} {
		book.Sheets[0].Cells["A1"] = input
		if _, err = book.ExportExcel(); err == nil {
			t.Fatal(input)
		}
	}
	if _, err = ImportExcel([]byte("invalid")); err == nil {
		t.Fatal("invalid input")
	}
}
func TestExcelNumberPatterns(t *testing.T) {
	book := &Workbook{Version: 1, Sheets: []Worksheet{{ID: uuid.NewString(), Name: "Orders", Cells: map[string]string{"A1": "-12.5", "A2": "0.245", "A3": "=A1+A2"}, Formats: map[string]int{"A1": 1}, Numbers: map[string]string{"A1": "$#,##0.00", "A2": "0.0#%", "A3": "#,##0.000", "B5": "0.###"}}}}
	data, err := book.ExportExcel()
	if err != nil {
		t.Fatal(err)
	}
	loaded, err := ImportExcel(data)
	if err != nil {
		t.Fatal(err)
	}
	loaded.Sheets[0].ID = book.Sheets[0].ID
	if !sameWorkbook(book, loaded) {
		t.Fatalf("unexpected format conversion: %+v", loaded)
	}
}

func TestExcelMergePreflight(t *testing.T) {
	for _, refs := range []string{`<mergeCell ref="A1:A3"/><mergeCell ref="A2:C2"/>`, `<mergeCell ref="A1:CZ9999"/>`, `<mergeCell ref="D1:C1"/>`} {
		var count int
		if _, err := worksheetCells(strings.NewReader("<worksheet><mergeCells>"+refs+"</mergeCells></worksheet>"), &count); err == nil {
			t.Errorf("accepted %s", refs)
		}
	}
}

func TestWorkbookHiddenSheet(t *testing.T) {
	f := excelize.NewFile()
	defer f.Close()
	if _, err := f.NewSheet("Hidden"); err != nil {
		t.Fatal(err)
	}
	if err := f.SetSheetVisible("Hidden", false); err != nil {
		t.Fatal(err)
	}
	b, err := f.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ImportExcel(b.Bytes()); err == nil {
		t.Fatal("hidden content should not become visible")
	}
}

func TestWorkbookExcelBounds(t *testing.T) {
	for _, a := range []string{"DA1", "A10001", "A1"} {
		f := excelize.NewFile()
		if a == "A1" {
			if err := f.SetCellFormula("Sheet1", a, "WEBSERVICE(D1)"); err != nil {
				t.Fatal(err)
			}
		} else if err := f.SetCellStr("Sheet1", a, "past boundary"); err != nil {
			t.Fatal(err)
		}
		buf, err := f.WriteToBuffer()
		if err != nil {
			t.Fatal(err)
		}
		f.Close()
		if _, err = ImportExcel(buf.Bytes()); err == nil {
			t.Fatal(a)
		}
	}
}
