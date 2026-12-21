package documents

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// Positions are native to the originating editor (ProseMirror or UTF-16).
// Never search by passage text when reattaching a selection on another device.
type WritingScope struct {
	ID        string `json:"id"`
	Revision  int64  `json:"revision"`
	Kind      string `json:"kind"`
	Start     int    `json:"start"`
	End       int    `json:"end"`
	Selection string `json:"selection,omitempty"`
	Total     int    `json:"total"`
}

type WritingSummary struct {
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
	Kind     string `json:"kind"`
	Total    int    `json:"total"`
	Updated  int64  `json:"updated"`
	Preview  string `json:"preview"`
}

type Exchange struct {
	// Recheck a collaborator's grant at commit, after the model round trip.
	Grant   string `json:"-"`
	Request string `json:"request"`
	Reply   string `json:"reply"`
	Ask     bool   `json:"ask"`
}

type WritingPage struct {
	WritingScope
	Passage string       `json:"passage"`
	Turns   []Exchange   `json:"turns"`
	Parts   []ReviewPart `json:"parts,omitempty"`
	First   int          `json:"first"`
}

func (s WritingScope) Valid() bool {
	if !validID(s.ID) || s.Total < 0 || s.Revision < 1 {
		return false
	}
	if s.Kind == "cells" {
		_, ok := selectionRect(s.Selection)
		return ok && s.Start == 0 && s.End == 0
	}
	if s.Kind == "body" || s.Kind == "dashboard" {
		return s.Start == 0 && s.End == 0 && s.Selection == ""
	}
	return (s.Kind == "rich" || s.Kind == "source") && s.Start >= 0 && s.Start < s.End && s.End <= MaxBytes*3 && len(s.Selection) > 0 && len(s.Selection) <= 64<<10
}

func writingDocument(ctx context.Context, tx *sql.Tx, actor, id string) (Document, error) {
	doc, err := read(ctx, tx, actor, id, 0)
	if err == nil && !doc.Editable {
		return Document{}, ErrMissing
	}
	return doc, err
}

func (s *Store) Writings(ctx context.Context, o Owner, id string) ([]WritingSummary, error) {
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err = writingDocument(ctx, tx, actor, id); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT t.id,t.base,t.kind,t.total,t.updated,substr(r.request,1,100) FROM writing_threads t JOIN writing_turns r ON (t.actor,t.doc,t.id)=(r.actor,r.doc,r.thread) AND r.seq=1 WHERE t.actor=? AND t.doc=? ORDER BY t.updated DESC,t.rowid DESC`, actor, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []WritingSummary{}
	for rows.Next() {
		var v WritingSummary
		if err = rows.Scan(&v.ID, &v.Revision, &v.Kind, &v.Total, &v.Updated, &v.Preview); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func scopeFor(ctx context.Context, tx *sql.Tx, actor, id, thread string) (WritingScope, error) {
	v := WritingScope{ID: thread}
	err := tx.QueryRowContext(ctx, "SELECT base,kind,start,end,selection,total FROM writing_threads WHERE actor=? AND doc=? AND id=?", actor, id, thread).Scan(&v.Revision, &v.Kind, &v.Start, &v.End, &v.Selection, &v.Total)
	if errors.Is(err, sql.ErrNoRows) {
		return WritingScope{}, ErrMissing
	}
	return v, err
}

func exchanges(ctx context.Context, tx *sql.Tx, actor, id, thread string, end, count int) ([]Exchange, error) {
	rows, err := tx.QueryContext(ctx, `SELECT request,reply,ask FROM writing_turns WHERE actor=? AND doc=? AND thread=? AND seq>? AND seq<=? ORDER BY seq`, actor, id, thread, end-count, end)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Exchange{}
	for rows.Next() {
		var e Exchange
		if err = rows.Scan(&e.Request, &e.Reply, &e.Ask); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func (s *Store) Writing(ctx context.Context, o Owner, id, thread string, before int) (WritingPage, error) {
	var out WritingPage
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	doc, err := writingDocument(ctx, tx, actor, id)
	if err != nil {
		return out, err
	}
	scope, err := scopeFor(ctx, tx, actor, id, thread)
	if err != nil {
		return out, err
	}
	end := scope.Total
	if before != 0 {
		if before <= 1 || before > scope.Total {
			return out, ErrInvalid
		}
		end = before - 1
	}
	turns, err := exchanges(ctx, tx, actor, id, thread, end, 20)
	if err != nil {
		return out, err
	}
	out = WritingPage{WritingScope: scope, Turns: turns, First: end - len(turns) + 1}
	if before != 0 {
		return out, nil
	}
	out.Passage = scope.Selection
	if scope.Kind == "body" {
		base, err := read(ctx, tx, actor, id, scope.Revision)
		if err != nil {
			return WritingPage{}, err
		}
		out.Passage = base.Markdown
	}
	if !doc.Spreadsheet && !doc.Dashboard && doc.Revision == scope.Revision {
		// The last editable reply may precede the latest page of questions.
		var draft string
		err = tx.QueryRowContext(ctx, "SELECT reply FROM writing_turns WHERE actor=? AND doc=? AND thread=? AND ask=0 ORDER BY seq DESC LIMIT 1", actor, id, thread).Scan(&draft)
		if err == nil {
			out.Parts = ReviewPlan(Content{Markdown: out.Passage}, Content{Markdown: draft})
		} else if !errors.Is(err, sql.ErrNoRows) {
			return WritingPage{}, err
		}
	}
	return out, nil
}

// Check the count twice, never holding the store connection over a model turn.
func checkWriting(ctx context.Context, tx *sql.Tx, actor, id string, scope WritingScope) (Document, error) {
	if !scope.Valid() {
		return Document{}, ErrInvalid
	}
	doc, err := writingDocument(ctx, tx, actor, id)
	if err != nil {
		return Document{}, err
	}
	if doc.Dashboard != (scope.Kind == "dashboard") || doc.Spreadsheet != (scope.Kind == "cells") {
		return Document{}, ErrInvalid
	}
	if doc.Spreadsheet {
		if _, err := scope.SheetContext(doc.Workbook, nil); err != nil {
			return Document{}, err
		}
	}
	if doc.Revision != scope.Revision {
		return Document{}, ErrConflict
	}
	stored, err := scopeFor(ctx, tx, actor, id, scope.ID)
	if errors.Is(err, ErrMissing) {
		if scope.Total == 0 {
			return doc, nil
		}
		return Document{}, ErrConflict
	}
	if err != nil {
		return Document{}, err
	}
	if stored != scope {
		return Document{}, ErrConflict
	}
	return doc, nil
}

func (s *Store) WritingContext(ctx context.Context, o Owner, id string, scope WritingScope) (string, []Exchange, error) {
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", nil, err
	}
	defer tx.Rollback()
	doc, err := checkWriting(ctx, tx, actor, id, scope)
	if err != nil {
		return "", nil, err
	}
	source := scope.Selection
	if scope.Kind == "body" {
		source = doc.Markdown
	}
	turns, err := exchanges(ctx, tx, actor, id, scope.ID, scope.Total, 6)
	if err != nil {
		return "", nil, err
	}
	size := 0
	for i := len(turns) - 1; i >= 0; i-- {
		size += len(turns[i].Request) + len(turns[i].Reply)
		if size > 96<<10 {
			turns = turns[i+1:]
			break
		}
	}
	return source, turns, nil
}

func (s *Store) AppendWriting(ctx context.Context, o Owner, id string, v WritingScope, e Exchange) error {
	if v.Kind == "dashboard" {
		return ErrInvalid
	}
	return s.appendWriting(ctx, o, id, v, e, nil)
}
func (s *Store) appendWriting(ctx context.Context, o Owner, id string, v WritingScope, e Exchange, sources []DashboardStamp) error {
	if len(e.Request) > 4096 || len(e.Reply) > 64<<10 || strings.TrimSpace(e.Request) == "" || strings.TrimSpace(e.Reply) == "" {
		return ErrInvalid
	}
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	doc, err := checkWriting(ctx, tx, actor, id, v)
	if err != nil {
		return err
	}
	if doc.Dashboard {
		if doc.Grant != e.Grant || sources == nil {
			return ErrConflict
		}
		if err = doc.Board.Source.check(ctx, tx, actor, sources); err != nil {
			return err
		}
	}
	if v.Kind == "cells" && doc.Grant != e.Grant {
		return ErrConflict
	}
	if v.Kind == "cells" && !e.Ask && strings.HasPrefix(e.Reply, "{") {
		if isPivotProposal(e.Reply) {
			p, err := v.PivotProposal(doc.Workbook, e.Reply)
			if err != nil {
				return err
			}
			e.Reply = p.Proposal()
		} else {
			c, err := v.ChartProposal(doc.Workbook, e.Reply)
			if err != nil {
				return err
			}
			e.Reply = c.Proposal()
		}
	} else if v.Kind == "cells" && !e.Ask {
		edits, err := v.CellEdits(doc.Workbook, e.Reply, false)
		if err != nil {
			return err
		}
		raw, _ := json.Marshal(edits)
		e.Reply = string(raw)
	}
	now := time.Now().UnixMilli()
	if v.Total == 0 {
		_, err = tx.ExecContext(ctx, `INSERT INTO writing_threads(actor,doc,id,base,kind,start,end,selection,total,updated) VALUES(?,?,?,?,?,?,?,?,1,?)`, actor, id, v.ID, v.Revision, v.Kind, v.Start, v.End, v.Selection, now)
	} else {
		_, err = tx.ExecContext(ctx, `UPDATE writing_threads SET total=total+1,updated=? WHERE actor=? AND doc=? AND id=?`, now, actor, id, v.ID)
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO writing_turns(actor,doc,thread,seq,ask,request,reply) VALUES(?,?,?,?,?,?,?)", actor, id, v.ID, v.Total+1, e.Ask, e.Request, e.Reply); err != nil {
		return err
	}
	return s.commit(tx, map[string]bool{actor: true})
}

func (s *Store) DeleteWriting(ctx context.Context, o Owner, id, thread string, total int) error {
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = writingDocument(ctx, tx, actor, id); err != nil {
		return err
	}
	v, err := scopeFor(ctx, tx, actor, id, thread)
	if err != nil {
		return err
	}
	if v.Total != total {
		return ErrConflict
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM writing_threads WHERE actor=? AND doc=? AND id=?", actor, id, thread); err != nil {
		return err
	}
	return s.commit(tx, map[string]bool{actor: true})
}
