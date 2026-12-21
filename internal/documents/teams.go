package documents

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
)

func migrateTeams(tx *sql.Tx) error {
	if err := verifySchema(tx, 5); err != nil {
		return err
	}
	if err := verifyCollaboration(tx); err != nil {
		return err
	}
	return createTables(tx, 6)
}

// Materialize inherited access into members in the same transaction. Reads,
// search, history, Redi and presence continue to use one access predicate.
const inherited = `SELECT t.doc,m.actor,m.name,d.revision,
 CASE WHEN f.role='hidden' THEN 'hidden' ELSE coalesce(r.role,f.role,m.role) END role
 FROM team_docs t JOIN documents d ON d.id=t.doc JOIN team_members m ON m.space=t.space AND m.actor!=d.owner
 LEFT JOIN team_roles f ON f.space=t.space AND f.actor=m.actor AND f.scope='f:'||t.folder
 LEFT JOIN team_roles r ON r.space=t.space AND r.actor=m.actor AND r.scope='d:'||t.doc`

func verifyTeams(tx *sql.Tx) error {
	var invalid bool
	err := tx.QueryRow(`WITH expected AS (` + inherited + `)
 SELECT EXISTS(SELECT 1 FROM spaces s LEFT JOIN team_members m ON m.space=s.id AND m.actor=s.owner WHERE m.role IS NOT 'owner')
 OR EXISTS(SELECT 1 FROM team_members m JOIN spaces s ON s.id=m.space WHERE (m.role='owner')!=(m.actor=s.owner) OR json_extract(m.actor,'$.environment') IS NOT json_extract(s.owner,'$.environment') OR json_extract(m.actor,'$.namespace') IS NOT json_extract(s.owner,'$.namespace'))
 OR EXISTS(SELECT 1 FROM team_docs t JOIN spaces s ON s.id=t.space JOIN documents d ON d.id=t.doc LEFT JOIN team_folders f ON f.id=t.folder WHERE d.owner!=s.owner OR d.archived=1 OR (t.folder IS NOT NULL AND t.space IS NOT f.space))
 OR EXISTS(SELECT 1 FROM members m JOIN team_docs t ON t.doc=m.doc LEFT JOIN expected e ON e.doc=m.doc AND e.actor=m.actor WHERE m.role IS NOT e.role)
 OR EXISTS(SELECT 1 FROM expected e LEFT JOIN members m ON m.doc=e.doc AND m.actor=e.actor WHERE e.role!='hidden' AND e.role IS NOT m.role)
 OR EXISTS(SELECT 1 FROM tracked r JOIN documents d ON d.id=r.doc LEFT JOIN members m ON m.doc=d.id AND m.actor=r.author WHERE r.base>d.revision OR (r.state='pending' AND (r.base!=d.revision OR d.archived OR (r.author!=d.owner AND coalesce(m.role,'') NOT IN ('editor','commenter')))))`).Scan(&invalid)
	if err != nil {
		return err
	}
	if invalid {
		return errors.New("inconsistent team access or tracked changes")
	}
	return nil
}

type TeamFolder struct {
	Folder
	Role string `json:"role"`
}
type Space struct {
	ID      string       `json:"id"`
	Name    string       `json:"name"`
	Role    string       `json:"role"`
	Version int64        `json:"version"`
	Folders []TeamFolder `json:"folders"`
}

func spaces(ctx context.Context, tx *sql.Tx, actor string) ([]Space, error) {
	rows, err := tx.QueryContext(ctx, `SELECT s.id,s.name,s.version,m.role,coalesce(f.id,''),coalesce(f.name,''),coalesce(r.role,m.role) FROM team_members m JOIN spaces s ON s.id=m.space LEFT JOIN team_folders f ON f.space=s.id LEFT JOIN team_roles r ON r.space=s.id AND r.actor=m.actor AND r.scope='f:'||f.id WHERE m.actor=? ORDER BY s.name,s.id,f.name`, actor)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Space{}
	for rows.Next() {
		var s Space
		var f TeamFolder
		if err := rows.Scan(&s.ID, &s.Name, &s.Version, &s.Role, &f.ID, &f.Name, &f.Role); err != nil {
			return nil, err
		}
		if len(out) == 0 || out[len(out)-1].ID != s.ID {
			s.Folders = []TeamFolder{}
			out = append(out, s)
		}
		if f.ID != "" && f.Role != "hidden" {
			last := &out[len(out)-1]
			last.Folders = append(last.Folders, f)
		}
	}
	return out, rows.Err()
}

type TeamMember struct {
	Member
	Overrides map[string]string `json:"overrides"`
}

func (s *Store) TeamMembers(ctx context.Context, o Owner, id string) ([]TeamMember, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT m.actor,m.name,m.token,m.role,coalesce(r.scope,''),coalesce(r.role,'') FROM team_members m JOIN spaces s ON s.id=m.space LEFT JOIN team_roles r ON r.space=m.space AND r.actor=m.actor WHERE s.id=? AND s.owner=? ORDER BY m.rowid`, id, key(o))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TeamMember{}
	for rows.Next() {
		var actor, name, scope, role string
		var m TeamMember
		if err := rows.Scan(&actor, &name, &m.Grant, &m.Role, &scope, &role); err != nil {
			return nil, err
		}
		if len(out) == 0 || out[len(out)-1].Grant != m.Grant {
			m.Person = person(id, actor, name, m.Role == "owner")
			m.Overrides = map[string]string{}
			out = append(out, m)
		}
		if scope != "" {
			out[len(out)-1].Overrides[scope] = role
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return nil, ErrMissing
	}
	return out, nil
}

func detachTeam(ctx context.Context, tx *sql.Tx, doc string) error {
	for _, q := range []string{`DELETE FROM team_roles WHERE scope='d:'||?`, `DELETE FROM team_docs WHERE doc=?`} {
		if _, err := tx.ExecContext(ctx, q, doc); err != nil {
			return err
		}
	}
	return nil
}

// A membership change affects one person. Placing a document affects one
// document. Restrict both sides of the comparison before joining them.
func syncTeam(ctx context.Context, tx *sql.Tx, space, member, document string, users map[string]bool) error {
	filter, target := " WHERE t.space=?1 AND m.actor=?2", member
	if member == "" {
		filter, target = " WHERE t.space=?1 AND t.doc=?2", document
	}
	rows, err := tx.QueryContext(ctx, `WITH expected AS (`+inherited+filter+`),
 people AS (SELECT doc,actor FROM expected UNION SELECT m.doc,m.actor FROM members m JOIN team_docs t ON t.doc=m.doc`+filter+`)
 SELECT p.doc,p.actor,coalesce(m.role,''),coalesce(e.role,'hidden'),coalesce(e.name,''),coalesce(e.revision,0)
 FROM people p LEFT JOIN members m ON m.doc=p.doc AND m.actor=p.actor LEFT JOIN expected e ON e.doc=p.doc AND e.actor=p.actor
 WHERE coalesce(m.role,'hidden')!=coalesce(e.role,'hidden')`, space, target)
	if err != nil {
		return err
	}
	defer rows.Close()
	type delta struct {
		doc, actor, old, role, name string
		rev                         int64
	}
	var changes []delta
	for rows.Next() {
		var d delta
		if err := rows.Scan(&d.doc, &d.actor, &d.old, &d.role, &d.name, &d.rev); err != nil {
			return err
		}
		changes = append(changes, d)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, d := range changes {
		users[d.actor] = true
		if d.role == "hidden" {
			if err := removeMember(ctx, tx, d.doc, d.actor); err != nil {
				return err
			}
			continue
		}
		if d.old != "" && d.role != "editor" {
			if err := restrictEditing(ctx, tx, d.doc, d.actor, d.role); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO members(doc,actor,role,since,grant_id) VALUES(?,?,?,?,?) ON CONFLICT(actor,doc) DO UPDATE SET role=excluded.role,grant_id=excluded.grant_id`, d.doc, d.actor, d.role, d.rev, uuid.NewString()); err != nil {
			return err
		}
		if d.old == "" && d.name != "" {
			if _, err := tx.ExecContext(ctx, "INSERT INTO doc_names VALUES(?,?,?)", d.doc, d.actor, d.name); err != nil {
				return err
			}
		}
	}
	return nil
}

type SpaceChange struct {
	Board    *Dashboard `json:"board,omitempty"`
	Workbook *Workbook  `json:"workbook,omitempty"`
	Action   string     `json:"action"`
	ID       string     `json:"id"`
	Version  int64      `json:"version"`
	Name     string     `json:"name"`
	Folder   string     `json:"folder"`
	Role     string     `json:"role"`
	Grant    string     `json:"grant"`
	Code     string     `json:"code"`
	Document string     `json:"document"`
	Scope    string     `json:"scope"`
	Base     int64      `json:"base"`
}
type SpaceResult struct {
	ID         string      `json:"id"`
	Invitation *Invitation `json:"invitation,omitempty"`
}

func validName(name string, limit int) bool {
	return name != "" && utf8.RuneCountInString(name) <= limit && strings.IndexFunc(name, func(r rune) bool { return unicode.IsControl(r) || unicode.In(r, unicode.Bidi_Control) }) < 0
}

func (s *Store) ChangeSpace(ctx context.Context, o Owner, c SpaceChange) (SpaceResult, error) {
	var out SpaceResult
	actor := key(o)
	if (c.Workbook != nil || c.Board != nil) && c.Action != "new" {
		return out, ErrInvalid
	}
	c.Name = strings.TrimSpace(c.Name)
	if actor == "" {
		return out, ErrMissing
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	var member string
	users := map[string]bool{actor: true}
	exec := func(q string, args ...any) error {
		r, err := tx.ExecContext(ctx, q, args...)
		if err != nil {
			return err
		}
		if n, _ := r.RowsAffected(); n != 1 {
			return ErrConflict
		}
		return nil
	}
	switch c.Action {
	case "create":
		if !validID(c.ID) || !validName(c.Name, 100) {
			return out, ErrInvalid
		}
		if err := exec("INSERT INTO spaces VALUES(?,?,?,1) ON CONFLICT DO NOTHING", c.ID, actor, c.Name); err != nil {
			return out, err
		}
		if err := exec("INSERT INTO team_members VALUES(?,?,'','owner',?)", c.ID, actor, uuid.NewString()); err != nil {
			return out, err
		}
		return SpaceResult{ID: c.ID}, s.commit(tx, users)
	case "join":
		member = actor
		if !validName(c.Name, 48) || !validID(c.Code) {
			return out, ErrInvalid
		}
		digest := sha256.Sum256([]byte(c.Code))
		var role string
		err = tx.QueryRowContext(ctx, `DELETE FROM team_invites WHERE digest=? AND expires>? AND space IN (SELECT id FROM spaces WHERE json_extract(owner,'$.environment')=? AND json_extract(owner,'$.namespace')=?) RETURNING space,role`, digest[:], time.Now().UnixMilli(), o.Environment, o.Namespace).Scan(&c.ID, &role)
		if errors.Is(err, sql.ErrNoRows) {
			return out, ErrMissing
		}
		if err != nil {
			return out, err
		}
		if err := exec("INSERT INTO team_members VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING", c.ID, actor, c.Name, role, uuid.NewString()); err != nil {
			return out, err
		}
	default:
		var owner, role string
		var version int64
		err = tx.QueryRowContext(ctx, `SELECT s.owner,s.version,coalesce(r.role,m.role) FROM spaces s JOIN team_members m ON m.space=s.id AND m.actor=? LEFT JOIN team_roles r ON r.space=m.space AND r.actor=m.actor AND r.scope='f:'||? WHERE s.id=? AND (?='' OR EXISTS(SELECT 1 FROM team_folders f WHERE f.id=? AND f.space=s.id))`, actor, c.Folder, c.ID, c.Folder, c.Folder).Scan(&owner, &version, &role)
		if errors.Is(err, sql.ErrNoRows) {
			return out, ErrMissing
		}
		if err != nil {
			return out, err
		}
		if owner != actor && (c.Action != "new" || role != "editor") {
			return out, ErrMissing
		}
		if version != c.Version {
			return out, ErrConflict
		}
		switch c.Action {
		case "invite":
			if !validRole(c.Role) {
				return out, ErrInvalid
			}
			inv := Invitation{Code: uuid.NewString(), Expires: time.Now().Add(5 * time.Minute).UnixMilli()}
			digest := sha256.Sum256([]byte(inv.Code))
			if err := exec("INSERT INTO team_invites VALUES(?,?,?,?) ON CONFLICT(space) DO UPDATE SET digest=excluded.digest,role=excluded.role,expires=excluded.expires", c.ID, digest[:], c.Role, inv.Expires); err != nil {
				return out, err
			}
			out.Invitation = &inv
		case "cancelInvite":
			if _, err := tx.ExecContext(ctx, "DELETE FROM team_invites WHERE space=?", c.ID); err != nil {
				return out, err
			}
		case "folder", "rename":
			if !validName(c.Name, 100) {
				return out, ErrInvalid
			}
			if c.Action == "folder" {
				err = exec("INSERT INTO team_folders VALUES(?,?,?) ON CONFLICT DO NOTHING", uuid.NewString(), c.ID, c.Name)
			} else if c.Folder != "" {
				err = exec("UPDATE OR IGNORE team_folders SET name=? WHERE id=? AND space=?", c.Name, c.Folder, c.ID)
			} else {
				err = exec("UPDATE OR IGNORE spaces SET name=? WHERE id=?", c.Name, c.ID)
			}
		case "deleteFolder":
			if err := exec("DELETE FROM team_folders WHERE id=? AND space=? AND NOT EXISTS(SELECT 1 FROM team_docs WHERE folder=?)", c.Folder, c.ID, c.Folder); err != nil {
				return out, err
			}
			_, err = tx.ExecContext(ctx, "DELETE FROM team_roles WHERE space=? AND scope='f:'||?", c.ID, c.Folder)
		case "role":
			if !validRole(c.Role) && !((c.Scope != "" && (c.Role == "inherit" || c.Role == "hidden")) || (c.Scope == "" && c.Role == "remove")) {
				return out, ErrInvalid
			}
			err = tx.QueryRowContext(ctx, "SELECT actor FROM team_members WHERE space=? AND token=? AND role!='owner'", c.ID, c.Grant).Scan(&member)
			if errors.Is(err, sql.ErrNoRows) {
				return out, ErrConflict
			}
			if err != nil {
				return out, err
			}
			users[member] = true
			if c.Scope == "" {
				if c.Role == "remove" {
					err = exec("DELETE FROM team_members WHERE space=? AND actor=?", c.ID, member)
				} else {
					err = exec("UPDATE team_members SET role=? WHERE space=? AND actor=?", c.Role, c.ID, member)
				}
			} else {
				var found bool
				if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM team_folders WHERE space=?1 AND 'f:'||id=?2 UNION ALL SELECT 1 FROM team_docs WHERE space=?1 AND 'd:'||doc=?2)`, c.ID, c.Scope).Scan(&found); err != nil {
					return out, err
				}
				if !found {
					return out, ErrMissing
				}
				if c.Role == "inherit" {
					_, err = tx.ExecContext(ctx, "DELETE FROM team_roles WHERE space=? AND actor=? AND scope=?", c.ID, member, c.Scope)
				} else {
					err = exec("INSERT INTO team_roles VALUES(?,?,?,?) ON CONFLICT(space,actor,scope) DO UPDATE SET role=excluded.role", c.ID, member, c.Scope, c.Role)
				}
			}
			if err == nil {
				_, err = tx.ExecContext(ctx, "DELETE FROM team_invites WHERE space=?", c.ID)
			}
		case "new", "place", "detach":
			if !validID(c.Document) {
				return out, ErrInvalid
			}
			if c.Action == "new" {
				if !(Content{Title: c.Name}).valid() {
					return out, ErrInvalid
				}
				if c.Board != nil {
					if c.Workbook != nil || !c.Board.valid() {
						return out, ErrInvalid
					}
					if err := c.Board.Source.check(ctx, tx, actor, nil); err != nil {
						return out, err
					}
				}
				if err := exec("INSERT INTO documents VALUES(?,?,1,0) ON CONFLICT DO NOTHING", c.Document, owner); err != nil {
					return out, err
				}
				if err := appendSnapshot(ctx, tx, c.Document, 1, Document{Summary: Summary{Title: c.Name}, Workbook: c.Workbook, Board: c.Board}, false, actor, "createdDoc"); err != nil {
					return out, err
				}
			} else {
				doc, e := read(ctx, tx, actor, c.Document, 0)
				if e != nil {
					return out, e
				}
				if !doc.Owner || doc.Archived {
					return out, ErrMissing
				}
				if c.Action == "detach" && doc.Space != c.ID {
					return out, ErrConflict
				}
				if doc.Revision != c.Base || (doc.Space != "" && doc.Space != c.ID) || (doc.Space == "" && doc.Shared) {
					return out, ErrConflict
				}
			}
			if c.Action == "detach" {
				if err := detachTeam(ctx, tx, c.Document); err != nil {
					return out, err
				}
				err = revoke(ctx, tx, c.Document)
			} else {
				if _, err := tx.ExecContext(ctx, "DELETE FROM invites WHERE doc=?", c.Document); err != nil {
					return out, err
				}
				err = exec(`INSERT INTO team_docs VALUES(?,?,nullif(?,'')) ON CONFLICT(doc) DO UPDATE SET folder=excluded.folder`, c.Document, c.ID, c.Folder)
			}
		default:
			return out, ErrInvalid
		}
		if err != nil {
			return out, err
		}
	}
	if err := exec("UPDATE spaces SET version=version+1 WHERE id=?", c.ID); err != nil {
		return out, err
	}
	switch c.Action {
	case "join", "role", "new", "place":
		if err := syncTeam(ctx, tx, c.ID, member, c.Document, users); err != nil {
			return out, err
		}
	}
	rows, err := tx.QueryContext(ctx, "SELECT actor FROM team_members WHERE space=?", c.ID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var a string
		if err := rows.Scan(&a); err != nil {
			return out, err
		}
		users[a] = true
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.ID = c.ID
	return out, s.commit(tx, users)
}
