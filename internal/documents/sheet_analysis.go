package documents

import (
	"encoding/json"
	"maps"
	"regexp"
	"strings"
)

// Only the view definitions are persisted. Field indices are one-based and
// relative to the source, so moving a source preserves its interpretation.
type DataTable struct {
	Name   string `json:"name"`
	Range  string `json:"range"`
	Banded bool   `json:"banded"`
	Totals bool   `json:"totals"`
	Expand bool   `json:"expand"`
}
type PivotSpec struct {
	Title     string `json:"title"`
	Row       int    `json:"row"`
	Column    int    `json:"column"`
	Value     int    `json:"value"`
	Aggregate string `json:"aggregate"`
	Chart     string `json:"chart"`
}
type Pivot struct {
	PivotSpec
	TableID string `json:"table_id,omitempty"`
	Range   string `json:"range"`
}

const maxPivots = 12

var numberPattern = regexp.MustCompile(`^[$€£¥₹]?(#,##)?0(\.0{0,6}#{0,6})?%?$`)

func validPattern(code string) bool {
	if len(code) > 24 || !numberPattern.MatchString(code) || strings.Contains(code, ".%") || strings.HasSuffix(code, ".") {
		return false
	}
	if strings.HasSuffix(code, "%") && code[0] != '#' && code[0] != '0' {
		return false
	}
	_, decimals, _ := strings.Cut(strings.TrimSuffix(code, "%"), ".")
	return len(decimals) <= 6
}
func sameAnalysis(a, b Worksheet) bool {
	return maps.Equal(a.Tables, b.Tables) && maps.Equal(a.Pivots, b.Pivots) && maps.Equal(a.Numbers, b.Numbers)
}
func sourceRect(s Worksheet, area string) (rectangle, bool) {
	r, ok := sheetRect(s.ID + "!" + area)
	if !ok || r.top == r.bottom || (r.right-r.left+1)*(r.bottom-r.top+1) > MaxWorkbookCells {
		return rectangle{}, false
	}
	for key := range s.Merges {
		m, valid := sheetRect(s.ID + "!" + key)
		if !valid || r.overlaps(m) {
			return rectangle{}, false
		}
	}
	return r, true
}
func (p Pivot) valid(s Worksheet) bool {
	if p.TableID != "" && s.Tables[p.TableID].Range != p.Range {
		return false
	}
	r, ok := sourceRect(s, p.Range)
	w := r.right - r.left + 1
	if !ok || w < 2 || p.Row < 1 || p.Row > w || p.Value < 1 || p.Value > w || p.Row == p.Value || p.Column < 0 || p.Column > w || p.Column == p.Row || p.Column == p.Value || !validName(p.Title, 80) || strings.TrimSpace(p.Title) != p.Title {
		return false
	}
	switch p.Aggregate {
	case "sum", "count", "average", "min", "max":
	default:
		return false
	}
	return p.Chart == "none" || p.Chart == "column" || p.Chart == "line"
}
func (s Worksheet) validAnalysis() bool {
	if len(s.Pivots) > maxPivots || len(s.Tables) > 32 || len(s.Numbers) > MaxWorkbookCells {
		return false
	}
	for a, pattern := range s.Numbers {
		if !validAddress(a) || s.Formats[a]&24 != 0 || !validPattern(pattern) {
			return false
		}
	}
	for id, p := range s.Pivots {
		if !validID(id) || !p.valid(s) {
			return false
		}
	}
	var used []rectangle
	names := map[string]bool{}
	for id, table := range s.Tables {
		r, ok := sourceRect(s, table.Range)
		name := strings.ToLower(table.Name)
		if !validID(id) || !ok || !validName(table.Name, 64) || strings.TrimSpace(table.Name) != table.Name || names[name] {
			return false
		}
		names[name] = true
		for _, other := range used {
			if r.overlaps(other) {
				return false
			}
		}
		used = append(used, r)
	}
	return true
}

// Require the exact keys once each. In particular neither chart nor pivot
// responses may specify a source range or supply calculated values.
func proposalObject(reply string, fields map[string]any) bool {
	if len(reply) > 2048 || !json.Valid([]byte(reply)) {
		return false
	}
	dec := json.NewDecoder(strings.NewReader(reply))
	if first, _ := dec.Token(); first != json.Delim('{') {
		return false
	}
	for dec.More() {
		key, _ := dec.Token()
		name, _ := key.(string)
		target, ok := fields[name]
		var raw json.RawMessage
		if !ok || dec.Decode(&raw) != nil || string(raw) == "null" || json.Unmarshal(raw, target) != nil {
			return false
		}
		delete(fields, name)
	}
	return len(fields) == 0
}
func (scope WritingScope) PivotProposal(book *Workbook, reply string) (Pivot, error) {
	r, ok := selectionRect(scope.Selection)
	s := r.sheet(book)
	var p Pivot
	var kind string
	if !ok || scope.Kind != "cells" || s == nil || len(s.Pivots) >= maxPivots || !proposalObject(reply, map[string]any{"kind": &kind, "title": &p.Title, "row": &p.Row, "column": &p.Column, "value": &p.Value, "aggregate": &p.Aggregate, "chart": &p.Chart}) || kind != "pivot" {
		return Pivot{}, ErrInvalid
	}
	_, p.Range, _ = strings.Cut(scope.Selection, "!")
	if !p.valid(*s) {
		return Pivot{}, ErrInvalid
	}
	return p, nil
}
func (p Pivot) Proposal() string {
	raw, _ := json.Marshal(struct {
		Kind string `json:"kind"`
		PivotSpec
	}{"pivot", p.PivotSpec})
	return string(raw)
}
func isPivotProposal(reply string) bool {
	var item struct {
		Kind string `json:"kind"`
	}
	return json.Unmarshal([]byte(reply), &item) == nil && item.Kind == "pivot"
}
