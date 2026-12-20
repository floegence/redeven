package documents

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Persist sparse input, never a client-supplied calculated cache. Each nonempty
// sheet is bounded independently of the rectangular extent of its cells.
const MaxWorkbookBytes = 2 << 20
const MaxWorkbookCells = 50000
const MaxSheets = 16
const MaxRows = 10000
const MaxColumns = 104

type Workbook struct {
	Version int         `json:"version"`
	Sheets  []Worksheet `json:"sheets"`
}
type Worksheet struct {
	Tables  map[string]DataTable `json:"tables,omitempty"`
	Pivots  map[string]Pivot     `json:"pivots,omitempty"`
	Numbers map[string]string    `json:"numbers,omitempty"`
	ID      string               `json:"id"`
	Name    string               `json:"name"`
	Cells   map[string]string    `json:"cells"`
	// Bit flags for emphasis, fill and presentation of numeric values.
	Formats    map[string]int      `json:"formats,omitempty"`
	Widths     map[string]int      `json:"widths,omitempty"`
	Charts     map[string]Chart    `json:"charts,omitempty"`
	Frozen     bool                `json:"frozen,omitempty"` // Legacy one-row freeze.
	FreezeRows int                 `json:"freeze_rows,omitempty"`
	FreezeCols int                 `json:"freeze_cols,omitempty"`
	Merges     map[string]bool     `json:"merges,omitempty"`
	Validation map[string]GridRule `json:"validation,omitempty"`
	Conditions map[string]GridRule `json:"conditions,omitempty"`
}

// Optional maps can round-trip through JSON as either nil or empty.
func sameWorkbook(a, b *Workbook) bool {
	if a == b {
		return true
	}
	if a == nil || b == nil || a.Version != b.Version || len(a.Sheets) != len(b.Sheets) {
		return false
	}
	for i, x := range a.Sheets {
		y := b.Sheets[i]
		if x.ID != y.ID || x.Name != y.Name || !sameAnalysis(x, y) || !sameLayout(x, y) || !maps.Equal(x.Charts, y.Charts) || !maps.Equal(x.Cells, y.Cells) || !maps.Equal(x.Formats, y.Formats) || !maps.Equal(x.Widths, y.Widths) {
			return false
		}
	}
	return true
}

var coord = regexp.MustCompile(`^([A-Z]{1,2})([1-9][0-9]{0,4})$`)

func validAddress(a string) bool {
	p := coord.FindStringSubmatch(a)
	if p == nil {
		return false
	}
	n, _ := strconv.Atoi(p[2])
	return n <= MaxRows && (len(p[1]) == 1 || p[1][0] <= 'C')
}
func CellAddress(row, column int) string {
	col := ""
	for column > 0 {
		column--
		col = string(rune('A'+column%26)) + col
		column /= 26
	}
	return col + strconv.Itoa(row)
}
func (w *Workbook) encode() ([]byte, error) {
	if w == nil || w.Version != 1 || len(w.Sheets) < 1 || len(w.Sheets) > MaxSheets {
		return nil, ErrInvalid
	}
	numbers := 0
	ids, names := map[string]bool{}, map[string]bool{}
	cells, formats := 0, 0
	for _, s := range w.Sheets {
		k := strings.ToLower(s.Name)
		if !validID(s.ID) || ids[s.ID] || names[k] || !validName(s.Name, 31) || strings.TrimSpace(s.Name) != s.Name || strings.ContainsAny(s.Name, "[]:*?/\\") || strings.Trim(s.Name, "'") != s.Name || s.Cells == nil {
			return nil, ErrInvalid
		}
		ids[s.ID], names[k] = true, true
		cells += len(s.Cells)
		formats += len(s.Formats)
		if cells > MaxWorkbookCells || formats > MaxWorkbookCells {
			return nil, ErrInvalid
		}
		for a, v := range s.Cells {
			if !validAddress(a) || v == "" || !utf8.ValidString(v) || len(v) > 8192 || strings.ContainsRune(v, 0) {
				return nil, ErrInvalid
			}
		}
		numbers += len(s.Numbers)
		if numbers > MaxWorkbookCells {
			return nil, ErrInvalid
		}
		if !s.validLayout() || !s.validAnalysis() || len(s.Charts) > MaxCharts {
			return nil, ErrInvalid
		}
		for id, c := range s.Charts {
			if !validID(id) || !c.valid(s.ID) {
				return nil, ErrInvalid
			}
		}
		for a, v := range s.Formats {
			if !validAddress(a) || v < 1 || v > 65535 {
				return nil, ErrInvalid
			}
		}
		for col, width := range s.Widths {
			if strings.ContainsAny(col, "0123456789") || !validAddress(col+"1") || width < 56 || width > 480 {
				return nil, ErrInvalid
			}
		}
	}
	b, err := json.Marshal(w)
	if err != nil || len(b) > MaxWorkbookBytes {
		return nil, ErrInvalid
	}
	return b, nil
}

func migrateWorkbooks(tx *sql.Tx) error {
	if err := verifyDocs(tx, 6); err != nil {
		return err
	}
	return createTables(tx, 7)
}
func verifyWorkbooks(tx *sql.Tx) error {
	var invalid bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM versions v LEFT JOIN workbook_versions w ON w.doc=v.doc AND w.revision=v.revision WHERE (w.doc IS NOT NULL AND v.markdown!='') OR (w.doc IS NOT NULL)!=EXISTS(SELECT 1 FROM workbook_versions b WHERE b.doc=v.doc AND b.revision=1))`).Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return errors.New("inconsistent workbook history")
	}
	return nil
}
func (s *Store) CreateWorkbookFromChat(ctx context.Context, o Owner, id, title string, book *Workbook, origin Origin) (Document, error) {
	if book == nil {
		return Document{}, ErrInvalid
	}
	return s.save(ctx, o, id, Change{Content: &Content{Title: title}, Workbook: book}, origin)
}
func appendWorkbook(ctx context.Context, tx *sql.Tx, id string, next int64, doc Document) error {
	data, err := doc.Workbook.encode()
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO workbook_versions VALUES(?,?,?)", id, next, string(data)); err != nil {
		return err
	}
	// The title is searchable. Keep formulas and private cell data out of Markdown and chat snippets.
	return indexHead(ctx, tx, id, next, doc.Title, "")
}
