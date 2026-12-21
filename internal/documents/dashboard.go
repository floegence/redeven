package documents

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
)

// Only design metadata is shared. Each reader computes values with their own workbook grant.
type DashboardRange struct {
	Tab     string   `json:"tab"`
	Range   string   `json:"range"`
	Headers []string `json:"headers"`
}
type DashboardSource struct {
	Book   string          `json:"book"`
	From   DashboardRange  `json:"from"`
	Lookup *DashboardRange `json:"lookup,omitempty"`
	Left   int             `json:"left,omitempty"`
	Right  int             `json:"right,omitempty"`
}
type Indicator struct {
	Name      string `json:"name"`
	Field     int    `json:"field"`
	Aggregate string `json:"aggregate"`
}
type Tile struct {
	Kind   string `json:"kind"`
	Metric int    `json:"metric"`
	By     int    `json:"by"`
	X      int    `json:"x"`
	Y      int    `json:"y"`
	W      int    `json:"w"`
	H      int    `json:"h"`
}
type Dashboard struct {
	Version int             `json:"version"`
	Source  DashboardSource `json:"source"`
	Metrics []Indicator     `json:"metrics"`
	Slicers []int           `json:"slicers"`
	Cards   []Tile          `json:"cards"`
}

func (d DashboardRange) matches(book *Workbook) bool {
	r, ok := sheetRect(d.Tab + "!" + d.Range)
	tab := r.sheet(book)
	if !ok || tab == nil || r.top == r.bottom || len(d.Headers) != r.right-r.left+1 || len(d.Headers)*(r.bottom-r.top+1) > MaxWorkbookCells {
		return false
	}
	for i, h := range d.Headers {
		if !validName(h, 120) || strings.TrimSpace(h) == "" || strings.HasPrefix(h, "=") || tab.Cells[CellAddress(r.top, r.left+i)] != h {
			return false
		}
	}
	return true
}
func (s DashboardSource) Matches(book *Workbook) bool {
	if !validID(s.Book) || !s.From.matches(book) {
		return false
	}
	if s.Lookup == nil {
		return s.Left == 0 && s.Right == 0
	}
	return s.Lookup.Tab != s.From.Tab && s.Lookup.matches(book) && s.Left > 0 && s.Left <= len(s.From.Headers) && s.Right > 0 && s.Right <= len(s.Lookup.Headers)
}
func (s DashboardSource) Headers() []string {
	out := slices.Clone(s.From.Headers)
	if s.Lookup != nil {
		out = append(out, s.Lookup.Headers...)
	}
	return out
}
func (d *Dashboard) valid() bool {
	if d.Version != 1 || len(d.Metrics) < 1 || len(d.Metrics) > 12 || d.Slicers == nil || len(d.Slicers) > 4 || len(d.Cards) < 1 || len(d.Cards) > 16 {
		return false
	}
	fields := len(d.Source.Headers())
	seen := map[string]bool{}
	for _, m := range d.Metrics {
		key := strings.ToLower(m.Name)
		if !validName(m.Name, 80) || strings.TrimSpace(m.Name) != m.Name || seen[key] || m.Field < 1 || m.Field > fields {
			return false
		}
		seen[key] = true
		switch m.Aggregate {
		case "sum", "count", "average", "max", "min", "distinct":
		default:
			return false
		}
	}
	for i, f := range d.Slicers {
		if f < 1 || f > fields || slices.Contains(d.Slicers[:i], f) {
			return false
		}
	}
	for i, c := range d.Cards {
		if c.Metric < 1 || c.Metric > len(d.Metrics) || c.X < 0 || c.Y < 0 || c.W < 3 || c.H < 2 || c.W > 12 || c.H > 8 || c.X > 12-c.W || c.Y > 128-c.H {
			return false
		}
		switch c.Kind {
		case "kpi":
			if c.By != 0 {
				return false
			}
		case "column", "line", "donut", "bar":
			if c.By < 1 || c.By > fields || c.H < 4 || c.W < 4 {
				return false
			}
		default:
			return false
		}
		for _, other := range d.Cards[:i] {
			if c.X < other.X+other.W && other.X < c.X+c.W && c.Y < other.Y+other.H && other.Y < c.Y+c.H {
				return false
			}
		}
	}
	return true
}
func sameBoard(a, b *Dashboard) bool {
	if a == nil || b == nil {
		return a == b
	}
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}
func migrateDashboards(tx *sql.Tx) error {
	if err := verifyDocs(tx, 7); err != nil {
		return err
	}
	if err := verifyWorkbooks(tx); err != nil {
		return err
	}
	return createTables(tx, 8)
}
func verifyDashboards(tx *sql.Tx) error {
	var invalid bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM versions v LEFT JOIN dashboard_versions a ON a.doc=v.doc AND a.revision=v.revision WHERE (a.doc IS NOT NULL AND (v.markdown!='' OR EXISTS(SELECT 1 FROM workbook_versions b WHERE b.doc=v.doc AND b.revision=v.revision))) OR (a.doc IS NOT NULL)!=EXISTS(SELECT 1 FROM dashboard_versions b WHERE b.doc=v.doc AND b.revision=1))`).Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return errors.New("inconsistent dashboard history")
	}
	return nil
}
func appendDashboard(ctx context.Context, tx *sql.Tx, id string, next int64, doc Document) error {
	raw, err := json.Marshal(doc.Board)
	if err != nil || len(raw) > 128<<10 || !doc.Board.valid() {
		return ErrInvalid
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO dashboard_versions VALUES(?,?,?)", id, next, string(raw)); err != nil {
		return err
	}
	return indexHead(ctx, tx, id, next, doc.Title, "")
}

// Model output is limited to 1-based field and metric positions. The host owns source binding and packing.
type DashboardProposal struct {
	Title string    `json:"title"`
	Board Dashboard `json:"board"`
}

func (s DashboardSource) Propose(reply string) (DashboardProposal, error) {
	var out DashboardProposal
	var cards, metrics []json.RawMessage
	var slicers []int
	if !proposalObject(reply, map[string]any{"title": &out.Title, "cards": &cards, "metrics": &metrics, "slicers": &slicers}) || !validName(out.Title, 120) || strings.TrimSpace(out.Title) != out.Title {
		return out, ErrInvalid
	}
	d := Dashboard{Version: 1, Source: s, Slicers: slicers}
	for _, raw := range metrics {
		var m Indicator
		if !proposalObject(string(raw), map[string]any{"name": &m.Name, "field": &m.Field, "aggregate": &m.Aggregate}) {
			return out, ErrInvalid
		}
		d.Metrics = append(d.Metrics, m)
	}
	x, y, height := 0, 0, 0
	for _, raw := range cards {
		var c Tile
		if !proposalObject(string(raw), map[string]any{"metric": &c.Metric, "by": &c.By, "kind": &c.Kind}) {
			return out, ErrInvalid
		}
		c.W, c.H = 6, 5
		if c.Kind == "kpi" {
			c.W, c.H = 4, 2
		}
		if x+c.W > 12 || height != 0 && height != c.H {
			y += height
			x = 0
		}
		c.X, c.Y = x, y
		x += c.W
		height = c.H
		d.Cards = append(d.Cards, c)
	}
	if !d.valid() {
		return out, ErrInvalid
	}
	out.Board = d
	return out, nil
}
