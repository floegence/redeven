package documents

import (
	"context"
	"database/sql"
	"encoding/json"
	"strconv"
	"strings"
)

// A cell conversation is attached to one immutable revision and rectangle.
// Only the server projects inputs from that version. Calculated display text
// is an optional, untrusted hint for formulas inside the same rectangle.
type SheetContext struct {
	Signals map[string]SeriesHint `json:"signals,omitempty"`
	Sheet   string                `json:"sheet"`
	Range   string                `json:"range"`
	Inputs  map[string]string     `json:"inputs"`
	Results map[string]string     `json:"results,omitempty"`
}

// SeriesHint carries numeric, selection-only client observations. They are
// advisory in analysis turns and never participate in applying an edit.
type SeriesHint struct {
	Next     []float64 `json:"next"`
	R2       float64   `json:"r2"`
	Outliers []string  `json:"outliers"`
}

func (s *SheetContext) WithSignals(signals map[string]SeriesHint) error {
	if len(signals) == 0 {
		return nil
	}
	first, last, _ := strings.Cut(s.Range, ":")
	left, top := coordinate(first)
	right, bottom := coordinate(last)
	for col, h := range signals {
		x, _ := coordinate(col + "1")
		if x < left || x > right || CellAddress(1, x) != col+"1" || len(h.Next) != 3 || h.R2 < 0 || h.R2 > 1 || len(h.Outliers) > 8 {
			return ErrInvalid
		}
		present := 0
		for row := top + 1; row <= bottom; row++ {
			if s.Inputs[CellAddress(row, x)] != "" {
				present++
			}
		}
		if present < 4 {
			return ErrInvalid
		}
		seen := map[string]bool{}
		for _, a := range h.Outliers {
			ax, y := coordinate(a)
			if ax != x || y <= top || y > bottom || s.Inputs[a] == "" || seen[a] {
				return ErrInvalid
			}
			seen[a] = true
		}
	}
	next := *s
	next.Signals = signals
	raw, err := json.Marshal(next)
	if err != nil {
		return ErrInvalid
	}
	if len(raw) > 64<<10 {
		return ErrContextLimit
	}
	s.Signals = signals
	return nil
}

type CellReview struct {
	Thread   string `json:"thread"`
	Total    int    `json:"total"`
	Selected []int  `json:"selected"`
}

type rectangle struct {
	tab                      string
	left, top, right, bottom int
}

func coordinate(a string) (int, int) {
	p := coord.FindStringSubmatch(a)
	if p == nil {
		return 0, 0
	}
	x := 0
	for _, c := range p[1] {
		x = x*26 + int(c-'A') + 1
	}
	y, _ := strconv.Atoi(p[2])
	return x, y
}
func selectionRect(selection string) (rectangle, bool) {
	r, ok := sheetRect(selection)
	return r, ok && (r.right-r.left+1)*(r.bottom-r.top+1) <= 1000
}
func sheetRect(selection string) (rectangle, bool) {
	id, area, _ := strings.Cut(selection, "!")
	first, last, _ := strings.Cut(area, ":")
	x, y := coordinate(first)
	r, b := coordinate(last)
	return rectangle{id, x, y, r, b}, validID(id) && x >= 1 && y >= 1 && x <= r && y <= b && r <= MaxColumns && b <= MaxRows
}
func (r rectangle) contains(a string) bool {
	x, y := coordinate(a)
	return x >= r.left && y >= r.top && x <= r.right && y <= r.bottom
}
func (r rectangle) sheet(book *Workbook) *Worksheet {
	if book != nil {
		for i := range book.Sheets {
			if book.Sheets[i].ID == r.tab {
				return &book.Sheets[i]
			}
		}
	}
	return nil
}
func (scope WritingScope) SheetContext(book *Workbook, results map[string]string) (*SheetContext, error) {
	r, ok := selectionRect(scope.Selection)
	tab := r.sheet(book)
	if !ok || scope.Kind != "cells" || tab == nil {
		return nil, ErrInvalid
	}
	_, area, _ := strings.Cut(scope.Selection, "!")
	out := &SheetContext{Sheet: tab.Name, Range: area, Inputs: map[string]string{}, Results: results}
	for y := r.top; y <= r.bottom; y++ {
		for x := r.left; x <= r.right; x++ {
			a := CellAddress(y, x)
			if v := tab.Cells[a]; v != "" {
				out.Inputs[a] = v
			}
		}
	}
	for a := range results {
		if !strings.HasPrefix(out.Inputs[a], "=") {
			return nil, ErrInvalid
		}
	}
	raw, _ := json.Marshal(out)
	if len(raw) > 64<<10 {
		return nil, ErrContextLimit
	}
	return out, nil
}

// Review positions refer to one ordered response. Reject the whole response
// on malformed, repeated or out-of-scope addresses, including empty edits.
func (scope WritingScope) CellEdits(book *Workbook, reply string, formulas bool) ([][2]string, error) {
	r, ok := selectionRect(scope.Selection)
	tab := r.sheet(book)
	var input [][]*string
	if scope.Kind != "cells" || !ok || tab == nil || len(reply) > 64<<10 || json.Unmarshal([]byte(reply), &input) != nil || len(input) < 1 || len(input) > 128 {
		return nil, ErrInvalid
	}
	seen := map[string]bool{}
	out := make([][2]string, 0, len(input))
	for _, p := range input {
		if len(p) != 2 || p[0] == nil || p[1] == nil {
			return nil, ErrInvalid
		}
		a, v := *p[0], *p[1]
		if !portableFormula(v) || !r.contains(a) || !tab.accepts(a, v) || seen[a] || len(v) > 8192 || strings.ContainsRune(v, 0) || formulas && (!strings.HasPrefix(v, "=") || len(strings.TrimSpace(v[1:])) == 0) {
			return nil, ErrInvalid
		}
		seen[a] = true
		if tab.Cells[a] != v {
			out = append(out, [2]string{a, v})
		}
	}
	raw, _ := json.Marshal(out)
	if len(out) == 0 || len(raw) > 64<<10 {
		return nil, ErrInvalid
	}
	return out, nil
}

// Cleaning may correct literal values but cannot remove records, replace a
// formula or turn untrusted text into an executable spreadsheet expression.
func (scope WritingScope) CleanEdits(book *Workbook, reply string) ([][2]string, error) {
	var list []json.RawMessage
	if json.Unmarshal([]byte(reply), &list) == nil && list != nil && len(list) == 0 {
		if _, err := scope.SheetContext(book, nil); err != nil {
			return nil, err
		}
		return [][2]string{}, nil
	}
	edits, err := scope.CellEdits(book, reply, false)
	if err != nil {
		return nil, err
	}
	r, _ := selectionRect(scope.Selection)
	tab := r.sheet(book)
	for _, pair := range edits {
		old, value := tab.Cells[pair[0]], strings.TrimSpace(pair[1])
		if old == "" || value == "" || strings.HasPrefix(old, "=") || strings.HasPrefix(value, "=") {
			return nil, ErrInvalid
		}
	}
	return edits, nil
}

func applyCellReview(ctx context.Context, tx *sql.Tx, actor, id string, doc Document, review CellReview) error {
	if doc.Workbook == nil || len(review.Selected) < 1 || len(review.Selected) > 128 {
		return ErrInvalid
	}
	scope, err := scopeFor(ctx, tx, actor, id, review.Thread)
	if err != nil {
		return err
	}
	if scope.Kind != "cells" || scope.Total != review.Total || scope.Revision != doc.Revision {
		return ErrConflict
	}
	var reply string
	err = tx.QueryRowContext(ctx, "SELECT reply FROM writing_turns WHERE actor=? AND doc=? AND thread=? AND ask=0 ORDER BY seq DESC LIMIT 1", actor, id, review.Thread).Scan(&reply)
	if err == sql.ErrNoRows {
		return ErrConflict
	}
	if err != nil {
		return err
	}
	if strings.HasPrefix(reply, "{") {
		if isPivotProposal(reply) {
			p, e := scope.PivotProposal(doc.Workbook, reply)
			if e != nil || len(review.Selected) != 1 || review.Selected[0] != 0 {
				return ErrInvalid
			}
			r, _ := selectionRect(scope.Selection)
			s := r.sheet(doc.Workbook)
			if s.Pivots == nil {
				s.Pivots = map[string]Pivot{}
			}
			if _, used := s.Pivots[scope.ID]; used {
				return ErrConflict
			}
			s.Pivots[scope.ID] = p
			return nil
		}
		c, err := scope.ChartProposal(doc.Workbook, reply)
		if err != nil || len(review.Selected) != 1 || review.Selected[0] != 0 {
			return ErrInvalid
		}
		rect, _ := selectionRect(scope.Selection)
		tab := rect.sheet(doc.Workbook)
		if tab.Charts == nil {
			tab.Charts = map[string]Chart{}
		}
		if _, exists := tab.Charts[scope.ID]; exists {
			return ErrConflict
		}
		tab.Charts[scope.ID] = c
		return nil
	}
	changes, err := scope.CellEdits(doc.Workbook, reply, false)
	if err != nil {
		return err
	}
	rect, _ := selectionRect(scope.Selection)
	tab := rect.sheet(doc.Workbook)
	seen := map[int]bool{}
	for _, i := range review.Selected {
		if i < 0 || i >= len(changes) || seen[i] {
			return ErrInvalid
		}
		seen[i] = true
		pair := changes[i]
		if pair[1] == "" {
			delete(tab.Cells, pair[0])
		} else {
			tab.Cells[pair[0]] = pair[1]
		}
	}
	return nil
}
