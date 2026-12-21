package documents

import (
	"context"
	"database/sql"
	"encoding/json"
	"slices"
)

// A read is enough for local analysis. Sending headers to a model requires
// every affected workbook to be editable under its exact grant and revision.
type DashboardStamp struct {
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
	Grant    string `json:"grant,omitempty"`
}

func (s DashboardSource) check(ctx context.Context, tx *sql.Tx, actor string, expected []DashboardStamp) error {
	if len(s.Links) > 3 || !validID(s.Book) {
		return ErrInvalid
	}
	ids := []string{s.Book}
	for _, r := range s.relations() {
		if !validID(r.Book) {
			return ErrInvalid
		}
		if !slices.Contains(ids, r.Book) {
			ids = append(ids, r.Book)
		}
	}
	if expected != nil && len(expected) != len(ids) {
		return ErrConflict
	}
	books := map[string]*Workbook{}
	for i, id := range ids {
		doc, e := read(ctx, tx, actor, id, 0)
		if e != nil {
			return e
		}
		if doc.Archived || doc.Workbook == nil || expected != nil && !doc.Editable {
			return ErrMissing
		}
		if expected != nil && expected[i] != (DashboardStamp{id, doc.Revision, doc.Grant}) {
			return ErrConflict
		}
		books[id] = doc.Workbook
	}
	if !s.matches(books) {
		return ErrConflict
	}
	return nil
}

type DashboardRequest struct {
	Revision int64            `json:"revision"`
	Grant    string           `json:"grant"`
	Request  string           `json:"request"`
	Source   *DashboardSource `json:"source,omitempty"`
	Sources  []DashboardStamp `json:"sources,omitempty"`
	Thread   *WritingScope    `json:"thread,omitempty"`
}

// Deliberately excludes source IDs, grants, cells, filters and drill state.
type DashboardDesign struct {
	Date    int         `json:"date"`
	Metrics []Indicator `json:"metrics"`
	Cards   []Tile      `json:"cards"`
	Slicers []int       `json:"slicers"`
}

func (b Dashboard) Design() DashboardDesign {
	return DashboardDesign{b.Date, b.Metrics, b.Cards, b.Slicers}
}

type DashboardContext struct {
	Source  DashboardSource
	Design  *DashboardDesign
	History []Exchange
}

func (s *Store) DashboardContext(ctx context.Context, owner Owner, id string, r DashboardRequest) (out DashboardContext, err error) {
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	actor := key(owner)
	refs := r.Sources
	if r.Thread == nil {
		if r.Source == nil || r.Source.Book != id {
			return out, ErrInvalid
		}
		expected := DashboardStamp{id, r.Revision, r.Grant}
		if refs == nil {
			refs = []DashboardStamp{expected}
		}
		if len(refs) == 0 || refs[0] != expected {
			return out, ErrConflict
		}
		out.Source = *r.Source
	} else {
		v := *r.Thread
		if r.Source != nil || v.Kind != "dashboard" || v.Revision != r.Revision || len(refs) == 0 {
			return out, ErrInvalid
		}
		d, e := checkWriting(ctx, tx, actor, id, v)
		if e != nil {
			return out, e
		}
		if d.Board == nil || d.Grant != r.Grant {
			return out, ErrConflict
		}
		out.Source = d.Board.Source
		layout := d.Board.Design()
		out.Design = &layout
		out.History, e = exchanges(ctx, tx, actor, id, v.ID, v.Total, 6)
		if e != nil {
			return out, e
		}
	}
	return out, out.Source.check(ctx, tx, actor, refs)
}

// Record only a validated private preview. Publishing uses a separate ordinary CAS write.
func (s *Store) AppendDashboard(ctx context.Context, owner Owner, id string, r DashboardRequest, proposal DashboardProposal) error {
	if r.Thread == nil || r.Thread.Kind != "dashboard" || r.Thread.Revision != r.Revision || !proposal.Board.valid() {
		return ErrInvalid
	}
	raw, err := json.Marshal(proposal.Board.Design())
	if err != nil {
		return err
	}
	return s.appendWriting(ctx, owner, id, *r.Thread, Exchange{Grant: r.Grant, Request: r.Request, Reply: string(raw)}, r.Sources)
}
