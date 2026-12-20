package documents

import (
	"encoding/json"
	"strings"
)

const MaxCharts = 12

// A chart references its own tab. Data, colors and calculated results are
// deliberately absent from both the proposal and the saved chart.
type Chart struct {
	Kind   string `json:"kind"`
	Title  string `json:"title"`
	Header bool   `json:"header"`
	Range  string `json:"range"`
}

func (c Chart) valid(tab string) bool {
	r, ok := sheetRect(tab + "!" + c.Range)
	if !ok || r.right-r.left < 1 || r.right-r.left > 6 || r.bottom-r.top > 200 || r.bottom == r.top || !validName(c.Title, 80) || strings.TrimSpace(c.Title) != c.Title {
		return false
	}
	return c.Kind == "column" || c.Kind == "line" || c.Kind == "donut" && r.right == r.left+1
}

// The model controls presentation only. Pin the data source to the selected
// rectangle on generation, storage and application. Reject extra fields.
func (scope WritingScope) ChartProposal(book *Workbook, reply string) (Chart, error) {
	var c Chart
	r, ok := selectionRect(scope.Selection)
	tab := r.sheet(book)
	if scope.Kind != "cells" || !ok || tab == nil || len(tab.Charts) >= MaxCharts || len(reply) > 2048 || !json.Valid([]byte(reply)) {
		return Chart{}, ErrInvalid
	}
	dec := json.NewDecoder(strings.NewReader(reply))
	if first, _ := dec.Token(); first != json.Delim('{') {
		return Chart{}, ErrInvalid
	}
	var header *bool
	fields := map[string]any{"kind": &c.Kind, "title": &c.Title, "header": &header}
	for dec.More() {
		key, _ := dec.Token()
		name, _ := key.(string)
		dest, ok := fields[name]
		if !ok || dec.Decode(dest) != nil {
			return Chart{}, ErrInvalid
		}
		delete(fields, name)
	}
	if len(fields) > 0 || header == nil {
		return Chart{}, ErrInvalid
	}
	c.Header = *header
	_, c.Range, _ = strings.Cut(scope.Selection, "!")
	if !c.valid(tab.ID) {
		return Chart{}, ErrInvalid
	}
	return c, nil
}
func (c Chart) Proposal() string {
	b, _ := json.Marshal(map[string]any{"kind": c.Kind, "title": c.Title, "header": c.Header})
	return string(b)
}
