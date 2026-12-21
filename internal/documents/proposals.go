package documents

import (
	"context"
	"database/sql"
	"errors"

	"github.com/google/uuid"
)

// A suggestion belongs only to its requester, including on shared documents.
// A newer head makes it inapplicable but keeps the work available for comparison.
type Proposal struct {
	ID   string `json:"id"`
	Base int64  `json:"base_revision"`
	Content
}

func proposal(ctx context.Context, q reader, actor, id, expected string) (Proposal, error) {
	var p Proposal
	err := q.QueryRowContext(ctx, `SELECT p.id,p.base,p.title,p.markdown FROM proposals p
 JOIN documents d ON d.id=p.doc LEFT JOIN members m ON m.actor=p.actor AND m.doc=p.doc
 WHERE p.actor=? AND p.doc=? AND p.id=? AND d.archived=0 AND (d.owner=p.actor OR (m.editable=1 AND m.since<=p.base))`, actor, id, expected).Scan(&p.ID, &p.Base, &p.Title, &p.Markdown)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrMissing
	}
	return p, err
}

func (s *Store) Proposal(ctx context.Context, o Owner, id, expected string) (Proposal, error) {
	return proposal(ctx, s.db, key(o), id, expected)
}

// Replacing a pending review requires its exact identity. Older chat actions
// cannot accept, dismiss or silently select its replacement.
func (s *Store) Propose(ctx context.Context, o Owner, id string, base int64, expected string, content Content, origin Origin) (Proposal, error) {
	if base < 1 || !content.valid() {
		return Proposal{}, ErrInvalid
	}
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Proposal{}, err
	}
	defer tx.Rollback()
	doc, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return Proposal{}, err
	}
	if doc.Dashboard || doc.Spreadsheet || !doc.Editable {
		return Proposal{}, ErrMissing
	}
	if doc.Revision != base || doc.ProposalID != expected {
		return Proposal{}, ErrConflict
	}
	if doc.Title == content.Title && doc.Markdown == content.Markdown {
		return Proposal{}, ErrInvalid
	}
	p := Proposal{ID: uuid.NewString(), Base: base, Content: content}
	_, err = tx.ExecContext(ctx, `INSERT INTO proposals(id,actor,doc,base,title,markdown) VALUES(?,?,?,?,?,?)
 ON CONFLICT(actor,doc) DO UPDATE SET id=excluded.id,base=excluded.base,title=excluded.title,markdown=excluded.markdown`, p.ID, actor, id, base, p.Title, p.Markdown)
	if err != nil {
		return Proposal{}, err
	}
	if err := linkChat(ctx, tx, actor, id, p.ID, origin); err != nil {
		return Proposal{}, err
	}
	return p, s.commit(tx, map[string]bool{actor: true})
}

func (s *Store) Dismiss(ctx context.Context, o Owner, id, expected string) (Document, error) {
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Document{}, err
	}
	defer tx.Rollback()
	if _, err := proposal(ctx, tx, actor, id, expected); err != nil {
		return Document{}, err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM proposals WHERE id=?", expected); err != nil {
		return Document{}, err
	}
	doc, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return Document{}, err
	}
	return doc, s.commit(tx, map[string]bool{actor: true})
}
