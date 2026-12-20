package documents

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
)

func migrateCollaboration(tx *sql.Tx) error {
	if err := verifySchema(tx, 4); err != nil {
		return err
	}
	for _, table := range []string{"members", "invites"} {
		if _, err := tx.Exec("ALTER TABLE " + table + " RENAME TO old_" + table); err != nil {
			return err
		}
		if _, err := tx.Exec(accessSchema[table]); err != nil {
			return err
		}
	}
	for _, stmt := range []string{
		`INSERT INTO members(doc,actor,role,since,grant_id) SELECT doc,actor,CASE WHEN editable THEN 'editor' ELSE 'viewer' END,since,lower(hex(randomblob(16))) FROM old_members`,
		`INSERT INTO invites SELECT doc,digest,CASE WHEN editable THEN 'editor' ELSE 'viewer' END,expires FROM old_invites`,
		"DROP TABLE old_members", "DROP TABLE old_invites",
	} {
		if _, err := tx.Exec(stmt); err != nil {
			return err
		}
	}
	if err := createTables(tx, 5); err != nil {
		return err
	}
	_, err := tx.Exec("INSERT INTO live_floor SELECT id,revision FROM documents")
	return err
}

func verifyCollaboration(tx *sql.Tx) error {
	var invalid bool
	err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM documents d LEFT JOIN live_floor f ON f.doc=d.id WHERE f.doc IS NULL OR f.revision>d.revision)
 OR EXISTS(SELECT 1 FROM discussions t JOIN documents d ON t.doc=d.id WHERE t.base>d.revision OR t.version<1 OR t.quote='' OR NOT EXISTS(SELECT 1 FROM comments c WHERE c.discussion=t.id AND c.seq=1))
 OR EXISTS(SELECT 1 FROM doc_names n JOIN documents d ON n.doc=d.id LEFT JOIN members m ON m.doc=n.doc AND m.actor=n.actor WHERE n.actor!=d.owner AND m.actor IS NULL)`).Scan(&invalid)
	if err != nil {
		return err
	}
	if invalid {
		return errors.New("inconsistent document collaboration state")
	}
	return nil
}

func validRole(role string) bool { return role == "viewer" || role == "commenter" || role == "editor" }
func inviteRole(editable bool) string {
	if editable {
		return "editor"
	}
	return "viewer"
}

type Person struct {
	ID    string `json:"id"`
	Name  string `json:"name,omitempty"`
	Owner bool   `json:"owner,omitempty"`
}

// Names are optional labels, never authority. Expose a document-scoped suffix
// even for identical names, without sending the personal owner or login ID.
func person(id, actor, name string, owner bool) Person {
	digest := sha256.Sum256([]byte(id + "/" + actor))
	return Person{ID: hex.EncodeToString(digest[:10]), Name: name, Owner: owner}
}

type Member struct {
	Person
	Role  string `json:"role"`
	Grant string `json:"grant"`
}

func (s *Store) Members(ctx context.Context, o Owner, id string) ([]Member, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	doc, err := read(ctx, tx, key(o), id, 0)
	if err != nil {
		return nil, err
	}
	if !doc.Owner || doc.Archived || doc.Space != "" {
		return nil, ErrMissing
	}
	rows, err := tx.QueryContext(ctx, `SELECT m.actor,m.role,m.grant_id,coalesce(n.name,'') FROM members m LEFT JOIN doc_names n ON n.actor=m.actor AND n.doc=m.doc WHERE m.doc=? ORDER BY m.rowid`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Member{}
	for rows.Next() {
		var actor, name string
		var m Member
		if err := rows.Scan(&actor, &m.Role, &m.Grant, &name); err != nil {
			return nil, err
		}
		m.Person = person(id, actor, name, false)
		out = append(out, m)
	}
	return out, rows.Err()
}
func (s *Store) SetName(ctx context.Context, o Owner, id, name string) error {
	name = strings.TrimSpace(name)
	if utf8.RuneCountInString(name) > 48 || strings.IndexFunc(name, func(r rune) bool { return unicode.IsControl(r) || unicode.In(r, unicode.Bidi_Control) }) >= 0 {
		return ErrInvalid
	}
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	doc, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return err
	}
	if doc.Archived {
		return ErrMissing
	}
	if name == "" {
		_, err = tx.ExecContext(ctx, "DELETE FROM doc_names WHERE doc=? AND actor=?", id, actor)
	} else {
		_, err = tx.ExecContext(ctx, "INSERT INTO doc_names VALUES(?,?,?) ON CONFLICT(doc,actor) DO UPDATE SET name=excluded.name", id, actor, name)
	}
	if err != nil {
		return err
	}
	users, err := audience(ctx, tx, id)
	if err != nil {
		return err
	}
	return s.commit(tx, users)
}

// Losing the right to suggest retires pending edits without erasing their audit trail.
func restrictEditing(ctx context.Context, tx *sql.Tx, id, actor, role string) error {
	if role != "commenter" {
		if err := retireSuggestions(ctx, tx, id, actor); err != nil {
			return err
		}
	}
	if err := invalidateJoint(ctx, tx, id, actor); err != nil {
		return err
	}
	for _, table := range []string{"writing_threads", "proposals"} {
		if _, err := tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE doc=? AND actor=?", id, actor); err != nil {
			return err
		}
	}
	return nil
}

func removeMember(ctx context.Context, tx *sql.Tx, id, actor string) error {
	if err := restrictEditing(ctx, tx, id, actor, "remove"); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM notices WHERE doc=? AND recipient=?", id, actor); err != nil {
		return err
	}
	for _, table := range []string{"placements", "chat_links", "doc_names", "members"} {
		if _, err := tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE doc=? AND actor=?", id, actor); err != nil {
			return err
		}
	}
	return nil
}

// A grant ID identifies exactly one membership generation. Changing a role
// rotates it, so a stale owner panel cannot revoke a replacement grant.
func (s *Store) ChangeMember(ctx context.Context, o Owner, id, grant, role string) error {
	if grant == "" || (!validRole(role) && role != "remove") {
		return ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	doc, err := read(ctx, tx, key(o), id, 0)
	if err != nil {
		return err
	}
	if !doc.Owner || doc.Archived || doc.Space != "" {
		return ErrMissing
	}
	var actor, current string
	err = tx.QueryRowContext(ctx, "SELECT actor,role FROM members WHERE doc=? AND grant_id=?", id, grant).Scan(&actor, &current)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrConflict
	}
	if err != nil {
		return err
	}
	if role == current {
		return nil
	}
	users, err := audience(ctx, tx, id)
	if err != nil {
		return err
	}
	if role != "editor" && role != "remove" {
		if err := restrictEditing(ctx, tx, id, actor, role); err != nil {
			return err
		}
	}
	if role == "remove" {
		if err := removeMember(ctx, tx, id, actor); err != nil {
			return err
		}
	} else if _, err := tx.ExecContext(ctx, "UPDATE members SET role=?,grant_id=? WHERE doc=? AND actor=?", role, uuid.NewString(), id, actor); err != nil {
		return err
	}
	// An older outstanding code must never undo a targeted downgrade.
	if _, err := tx.ExecContext(ctx, "DELETE FROM invites WHERE doc=?", id); err != nil {
		return err
	}
	return s.commit(tx, users)
}
