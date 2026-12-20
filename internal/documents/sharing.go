package documents

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"time"

	"github.com/google/uuid"
)

type Invitation struct {
	Code    string `json:"code"`
	Expires int64  `json:"expires"`
}

// Each new invitation replaces the previous outstanding one for this document.
// Only the short-lived digest is stored. A code never travels in the URL.
func (s *Store) Invite(ctx context.Context, o Owner, id string, editable bool) (Invitation, error) {
	return s.InviteRole(ctx, o, id, inviteRole(editable))
}
func (s *Store) InviteRole(ctx context.Context, o Owner, id, role string) (Invitation, error) {
	if !validRole(role) {
		return Invitation{}, ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Invitation{}, err
	}
	defer tx.Rollback()
	doc, err := read(ctx, tx, key(o), id, 0)
	if err != nil {
		return Invitation{}, err
	}
	if !doc.Owner || doc.Archived || doc.Space != "" {
		return Invitation{}, ErrMissing
	}
	invite := Invitation{Code: uuid.NewString(), Expires: time.Now().Add(5 * time.Minute).UnixMilli()}
	digest := sha256.Sum256([]byte(invite.Code))
	_, err = tx.ExecContext(ctx, `INSERT INTO invites(doc,digest,role,expires) VALUES(?,?,?,?) ON CONFLICT(doc) DO UPDATE SET digest=excluded.digest,role=excluded.role,expires=excluded.expires`, id, digest[:], role, invite.Expires)
	if err != nil {
		return Invitation{}, err
	}
	return invite, tx.Commit()
}

func (s *Store) Join(ctx context.Context, o Owner, code string) (Document, error) {
	actor := key(o)
	if actor == "" || len(code) != 36 {
		return Document{}, ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Document{}, err
	}
	defer tx.Rollback()
	digest := sha256.Sum256([]byte(code))
	var id string
	var role string
	err = tx.QueryRowContext(ctx, `DELETE FROM invites WHERE digest=? AND expires>? RETURNING doc,role`, digest[:], time.Now().UnixMilli()).Scan(&id, &role)
	if errors.Is(err, sql.ErrNoRows) {
		return Document{}, ErrMissing
	}
	if err != nil {
		return Document{}, err
	}
	// History starts at redemption. Re-granting access cannot recover revoked history.
	_, err = tx.ExecContext(ctx, `INSERT INTO members(doc,actor,role,grant_id,since) SELECT id,?,?,?,revision FROM documents
 WHERE id=? AND archived=0 AND owner!=?
 AND json_extract(owner,'$.environment')=? AND json_extract(owner,'$.namespace')=?
 ON CONFLICT(actor,doc) DO UPDATE SET role=excluded.role,grant_id=excluded.grant_id`, actor, role, uuid.NewString(), id, actor, o.Environment, o.Namespace)
	if err != nil {
		return Document{}, err
	}
	if role != "editor" {
		if err := restrictEditing(ctx, tx, id, actor, role); err != nil {
			return Document{}, err
		}
	}
	doc, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return Document{}, err
	}
	if doc.Owner {
		return Document{}, ErrInvalid
	}
	users, err := audience(ctx, tx, id)
	if err != nil {
		return Document{}, err
	}
	return doc, s.commit(tx, users)
}

func revoke(ctx context.Context, tx *sql.Tx, id string) error {
	if err := retireSuggestions(ctx, tx, id, ""); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM notices WHERE doc=? AND (recipient IN (SELECT actor FROM members WHERE doc=?) OR EXISTS(SELECT 1 FROM documents WHERE id=? AND archived=1))", id, id, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM joint_sessions WHERE id IN (SELECT session FROM joint_sources WHERE doc=?1) AND actor IN (SELECT actor FROM members WHERE doc=?1)`, id); err != nil {
		return err
	}
	for _, table := range []string{"placements", "writing_threads", "doc_names"} {
		if _, err := tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE doc=? AND actor IN (SELECT actor FROM members WHERE doc=?)", id, id); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM invites WHERE doc=?", id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM chat_links WHERE doc=? AND actor IN (SELECT actor FROM members WHERE doc=?)", id, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM proposals WHERE doc=? AND actor IN (SELECT actor FROM members WHERE doc=?)", id, id); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, "DELETE FROM members WHERE doc=?", id)
	return err
}

func (s *Store) Revoke(ctx context.Context, o Owner, id string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	doc, err := read(ctx, tx, key(o), id, 0)
	if err != nil {
		return err
	}
	if !doc.Owner || doc.Space != "" {
		return ErrMissing
	}
	users, err := audience(ctx, tx, id)
	if err != nil {
		return err
	}
	if err := revoke(ctx, tx, id); err != nil {
		return err
	}
	return s.commit(tx, users)
}
