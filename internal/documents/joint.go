package documents

import (
	"context"
	"database/sql"
	"errors"
	"maps"
	"strings"

	"github.com/google/uuid"
)

var ErrContextLimit = errors.New("document context too large")

type Reference struct {
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
	Edit     bool   `json:"edit"`
}

type JointRequest struct {
	Previous string      `json:"previous"`
	Request  string      `json:"request"`
	Sources  []Reference `json:"sources"`
}

type Passage struct {
	Position int    `json:"position"`
	Title    string `json:"title"`
	Markdown string `json:"markdown"`
	Edit     bool   `json:"edit"`
}

type JointPart struct {
	Reference
	Title string       `json:"title"`
	Parts []ReviewPart `json:"parts,omitempty"`
}
type JointReview struct {
	ID      string      `json:"id"`
	Request string      `json:"request"`
	Answer  string      `json:"answer"`
	Sources []JointPart `json:"sources"`
}

// A multi-document answer or proposal belongs to one exact set of saved
// revisions. It must not outlive any dependency or enter a single-doc chat.
func invalidateJoint(ctx context.Context, tx *sql.Tx, id, actor string) error {
	_, err := tx.ExecContext(ctx, `DELETE FROM joint_sessions WHERE id IN (SELECT session FROM joint_sources WHERE doc=?1) AND (?2='' OR actor=?2)`, id, actor)
	return err
}

func jointContext(ctx context.Context, tx *sql.Tx, actor, id string, in JointRequest) ([]Passage, error) {
	if actor == "" || len(in.Sources) < 2 || len(in.Sources) > 5 || in.Sources[0].ID != id || strings.TrimSpace(in.Request) == "" || len(in.Request) > 4096 {
		return nil, ErrInvalid
	}
	var previous string
	if err := tx.QueryRowContext(ctx, "SELECT coalesce((SELECT id FROM joint_sessions WHERE actor=? AND root=?),'')", actor, id).Scan(&previous); err != nil {
		return nil, err
	}
	if previous != in.Previous {
		return nil, ErrConflict
	}
	seen := map[string]bool{}
	var passages []Passage
	size := 0
	for i, r := range in.Sources {
		if seen[r.ID] || r.Revision <= 0 {
			return nil, ErrInvalid
		}
		seen[r.ID] = true
		d, err := read(ctx, tx, actor, r.ID, 0)
		if err != nil {
			return nil, err
		}
		if d.Dashboard || d.Spreadsheet || d.Archived || (r.Edit || i == 0) && !d.Editable {
			return nil, ErrMissing
		}
		if d.Revision != r.Revision {
			return nil, ErrConflict
		}
		size += len(d.Title) + len(d.Markdown)
		if size > 96<<10 {
			return nil, ErrContextLimit
		}
		passages = append(passages, Passage{Position: i, Title: d.Title, Markdown: d.Markdown, Edit: r.Edit})
	}
	return passages, nil
}
func (s *Store) JointContext(ctx context.Context, o Owner, id string, in JointRequest) ([]Passage, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	return jointContext(ctx, tx, key(o), id, in)
}

func (s *Store) StageJoint(ctx context.Context, o Owner, id string, in JointRequest, answer string, drafts map[int]string) (JointReview, error) {
	var out JointReview
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	passages, err := jointContext(ctx, tx, actor, id, in)
	if err != nil {
		return out, err
	}
	if in.Previous != "" {
		if _, err := tx.ExecContext(ctx, "DELETE FROM joint_sessions WHERE id=? AND actor=?", in.Previous, actor); err != nil {
			return out, err
		}
	}
	out = JointReview{ID: uuid.NewString(), Request: in.Request, Answer: answer}
	if _, err := tx.ExecContext(ctx, "INSERT INTO joint_sessions VALUES(?,?,?,?,?)", out.ID, actor, id, in.Request, answer); err != nil {
		return JointReview{}, err
	}
	count, size := 0, len(answer)
	for i, p := range passages {
		r := in.Sources[i]
		part := JointPart{Reference: r, Title: p.Title}
		var draft *string
		if p.Edit {
			value, ok := drafts[i]
			if !ok || strings.TrimSpace(value) == "" || !(Content{Markdown: value}).valid() {
				return JointReview{}, ErrInvalid
			}
			size += len(value)
			count++
			draft = &value
			part.Parts = ReviewPlan(Content{Markdown: p.Markdown}, Content{Markdown: value})
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO joint_sources VALUES(?,?,?,?,?)", out.ID, i, r.ID, r.Revision, draft); err != nil {
			return JointReview{}, err
		}
		out.Sources = append(out.Sources, part)
	}
	if size > 96<<10 || count != len(drafts) || (count == 0) != (strings.TrimSpace(answer) != "") {
		return JointReview{}, ErrInvalid
	}
	return out, s.commit(tx, map[string]bool{actor: true})
}

func loadJoint(ctx context.Context, tx *sql.Tx, actor, id string) (JointReview, error) {
	var out JointReview
	root, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return out, err
	}
	if !root.Editable {
		return out, ErrMissing
	}
	err = tx.QueryRowContext(ctx, "SELECT id,request,answer FROM joint_sessions WHERE actor=? AND root=?", actor, id).Scan(&out.ID, &out.Request, &out.Answer)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT doc,revision,draft FROM joint_sources WHERE session=? ORDER BY position", out.ID)
	if err != nil {
		return JointReview{}, err
	}
	defer rows.Close()
	var drafts []*string
	for rows.Next() {
		var part JointPart
		var draft *string
		if err := rows.Scan(&part.ID, &part.Revision, &draft); err != nil {
			return JointReview{}, err
		}
		part.Edit = draft != nil
		out.Sources = append(out.Sources, part)
		drafts = append(drafts, draft)
	}
	if err := rows.Err(); err != nil {
		return JointReview{}, err
	}
	for i, part := range out.Sources {
		doc, err := read(ctx, tx, actor, part.ID, 0)
		if err != nil {
			return JointReview{}, err
		}
		if doc.Archived || part.Edit && !doc.Editable {
			return JointReview{}, ErrMissing
		}
		if doc.Revision != part.Revision {
			return JointReview{}, ErrConflict
		}
		out.Sources[i].Title = doc.Title
		if draft := drafts[i]; draft != nil {
			out.Sources[i].Parts = ReviewPlan(Content{Markdown: doc.Markdown}, Content{Markdown: *draft})
		}
	}
	return out, nil
}
func (s *Store) Joint(ctx context.Context, o Owner, id string) (JointReview, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return JointReview{}, err
	}
	defer tx.Rollback()
	return loadJoint(ctx, tx, key(o), id)
}

func (s *Store) DismissJoint(ctx context.Context, o Owner, id, expected string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, "DELETE FROM joint_sessions WHERE actor=? AND root=? AND id=?", key(o), id, expected)
	if err != nil {
		return err
	}
	if n, _ := result.RowsAffected(); n != 1 {
		return ErrConflict
	}
	return s.commit(tx, map[string]bool{key(o): true})
}

// The caller names only approved indices. Build every revision from the
// private plan before appending any of them, including its derived indexes.
func (s *Store) ApplyJoint(ctx context.Context, o Owner, id, expected string, selected map[string][]int) (Document, error) {
	var empty Document
	if expected == "" || len(selected) < 1 || len(selected) > 5 {
		return empty, ErrInvalid
	}
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return empty, err
	}
	defer tx.Rollback()
	review, err := loadJoint(ctx, tx, actor, id)
	if err != nil {
		return empty, err
	}
	if review.ID != expected {
		return empty, ErrConflict
	}
	var changes []Document
	users := map[string]bool{actor: true}
	for _, part := range review.Sources {
		indices, ok := selected[part.ID]
		if !ok {
			continue
		}
		if !part.Edit {
			return empty, ErrInvalid
		}
		d, err := read(ctx, tx, actor, part.ID, 0)
		if err != nil {
			return empty, err
		}
		accepted, err := selectParts(Content{Title: d.Title, Markdown: d.Markdown}, part.Parts, indices)
		if err != nil {
			return empty, err
		}
		d.Markdown = accepted.Markdown
		changes = append(changes, d)
		audience, err := audience(ctx, tx, d.ID)
		if err != nil {
			return empty, err
		}
		maps.Copy(users, audience)
	}
	if len(changes) != len(selected) {
		return empty, ErrInvalid
	}
	for _, d := range changes {
		if err := appendSnapshot(ctx, tx, d.ID, d.Revision+1, d, false, actor, "redi"); err != nil {
			return empty, err
		}
	}
	saved, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return empty, err
	}
	return saved, s.commit(tx, users)
}
