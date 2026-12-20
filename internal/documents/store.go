// Package documents owns Environment documents independently of projects and files.
package documents

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

const MaxBytes = 512 << 10

var (
	ErrInvalid  = errors.New("invalid document request")
	ErrMissing  = errors.New("document unavailable")
	ErrConflict = errors.New("document changed")
)

var schema = map[string]string{
	"chat_links": `CREATE TABLE chat_links (actor TEXT NOT NULL, thread TEXT NOT NULL, run TEXT NOT NULL, doc TEXT NOT NULL REFERENCES documents(id), proposal TEXT NOT NULL, PRIMARY KEY(actor,thread,run,doc))`,
	"proposals":  `CREATE TABLE proposals (id TEXT PRIMARY KEY NOT NULL, actor TEXT NOT NULL, doc TEXT NOT NULL, base INTEGER NOT NULL, title TEXT NOT NULL, markdown TEXT NOT NULL, UNIQUE(actor,doc), FOREIGN KEY(doc,base) REFERENCES versions(doc,revision))`,
	"documents":  `CREATE TABLE documents (id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), archived INTEGER NOT NULL CHECK(archived IN (0,1)))`,
	"versions":   `CREATE TABLE versions (doc TEXT NOT NULL REFERENCES documents(id), revision INTEGER NOT NULL CHECK(revision>0), title TEXT NOT NULL, markdown TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(doc,revision))`,
	"members":    `CREATE TABLE members (doc TEXT NOT NULL REFERENCES documents(id), actor TEXT NOT NULL, editable INTEGER NOT NULL CHECK(editable IN (0,1)), since INTEGER NOT NULL, PRIMARY KEY(actor,doc), FOREIGN KEY(doc,since) REFERENCES versions(doc,revision))`,
	"invites":    `CREATE TABLE invites (doc TEXT PRIMARY KEY NOT NULL REFERENCES documents(id), digest BLOB NOT NULL UNIQUE, editable INTEGER NOT NULL CHECK(editable IN (0,1)), expires INTEGER NOT NULL)`,
}

type Store struct {
	db        *sql.DB
	mu        sync.Mutex
	observers map[chan struct{}]string
}

func Open(path string) (*Store, error) {
	spec := sqliteutil.Spec{Kind: "documents", MinimumVersion: 1, CurrentVersion: 2,
		ValidateExisting: func(tx *sql.Tx) error {
			var version int
			if err := tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
				return err
			}
			if version == 1 {
				return verifySchema(tx, true)
			}
			return nil
		},
		Migrations: []sqliteutil.Migration{{FromVersion: 1, ToVersion: 2, Apply: func(tx *sql.Tx) error {
			if err := verifySchema(tx, true); err != nil {
				return err
			}
			if _, err := tx.Exec(schema["proposals"]); err != nil {
				return err
			}
			_, err := tx.Exec(schema["chat_links"])
			return err
		}}},
		Pragmas: []string{"PRAGMA foreign_keys=ON", "PRAGMA journal_mode=WAL", "PRAGMA busy_timeout=3000"},
		Initialize: func(tx *sql.Tx) error {
			for _, name := range []string{"documents", "versions", "members", "invites", "proposals", "chat_links"} {
				if _, err := tx.Exec(schema[name]); err != nil {
					return err
				}
			}
			return nil
		}, Verify: verify}
	if _, err := sqliteutil.Inspect(path, spec); err != nil {
		return nil, err
	}
	db, err := sqliteutil.Open(path, spec)
	if err != nil {
		return nil, err
	}
	return &Store{db: db, observers: make(map[chan struct{}]string)}, nil
}

func verify(tx *sql.Tx) error {
	if err := verifySchema(tx, false); err != nil {
		return err
	}
	var invalid bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM proposals p JOIN documents d ON p.doc=d.id LEFT JOIN members m ON m.doc=p.doc AND m.actor=p.actor WHERE d.archived=1 OR p.base>d.revision OR (p.actor!=d.owner AND (coalesce(m.editable,0)=0 OR p.base<m.since)))`).Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return errors.New("inconsistent document suggestions")
	}
	return nil
}

func verifySchema(tx *sql.Tx, legacy bool) error {
	rows, err := tx.Query(`SELECT name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' AND name!='__redeven_db_meta'`)
	if err != nil {
		return err
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		var name, ddl string
		if err := rows.Scan(&name, &ddl); err != nil {
			return err
		}
		if schema[name] != ddl || legacy && (name == "proposals" || name == "chat_links") {
			return fmt.Errorf("unexpected documents schema object %q", name)
		}
		count++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	expected := len(schema)
	if legacy {
		expected -= 2
	}
	if count != expected {
		return errors.New("incomplete documents schema")
	}
	var invalid bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check) OR EXISTS(SELECT 1 FROM documents d LEFT JOIN versions v ON v.doc=d.id AND v.revision=d.revision WHERE v.doc IS NULL OR d.owner='' OR NOT json_valid(d.owner))
 OR EXISTS(SELECT 1 FROM members m JOIN documents d ON d.id=m.doc
 WHERE d.archived=1 OR m.since>d.revision OR m.actor=d.owner
 OR json_extract(m.actor,'$.environment') IS NOT json_extract(d.owner,'$.environment')
 OR json_extract(m.actor,'$.namespace') IS NOT json_extract(d.owner,'$.namespace'))`).Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return errors.New("inconsistent document history")
	}
	return nil
}

func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for ch := range s.observers {
		delete(s.observers, ch)
		close(ch)
	}
	return s.db.Close()
}

type Owner = session.PersonalDataOwner

func key(o Owner) string {
	if o.User == "" || o.Environment == "" || o.Namespace == "" {
		return ""
	}
	b, _ := json.Marshal(o)
	return string(b)
}

type Summary struct {
	ProposalID string `json:"proposal_id,omitempty"`
	ID         string `json:"id"`
	Title      string `json:"title"`
	Revision   int64  `json:"revision"`
	Updated    int64  `json:"updated"`
	Owner      bool   `json:"owner"`
	Editable   bool   `json:"editable"`
	Archived   bool   `json:"archived"`
}

type Document struct {
	Summary
	Markdown string `json:"markdown"`
}

type Content struct {
	Title    string `json:"title"`
	Markdown string `json:"markdown"`
}

// Use the same membership predicate for listings, historical snapshots and writes.
const fields = `d.id,v.title,v.revision,v.updated,d.owner=?1,(d.owner=?1 OR coalesce(m.editable,0)) AND d.archived=0,d.archived,coalesce((SELECT p.id FROM proposals p WHERE p.actor=?1 AND p.doc=d.id AND v.revision=d.revision),'')`
const visible = ` FROM documents d JOIN versions v ON v.doc=d.id LEFT JOIN members m ON m.actor=?1 AND m.doc=d.id
 WHERE (d.owner=?1 OR (d.archived=0 AND v.revision>=m.since))`

func (v *Summary) fields() []any {
	return []any{&v.ID, &v.Title, &v.Revision, &v.Updated, &v.Owner, &v.Editable, &v.Archived, &v.ProposalID}
}

// List returns the current library, or a page of versions before an exclusive cursor.
func (s *Store) List(ctx context.Context, o Owner, id string, before int64) ([]Summary, error) {
	actor := key(o)
	if actor == "" || before < 0 {
		return nil, ErrInvalid
	}
	suffix := ` AND v.revision=d.revision ORDER BY v.updated DESC,d.id`
	args := []any{actor}
	if id != "" {
		suffix = ` AND d.id=?2 AND (?3=0 OR v.revision<?3) ORDER BY v.revision DESC LIMIT 50`
		args = append(args, id, before)
	}
	rows, err := s.db.QueryContext(ctx, "SELECT "+fields+visible+suffix, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Summary{}
	for rows.Next() {
		var v Summary
		if err := rows.Scan(v.fields()...); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

type reader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func read(ctx context.Context, q reader, actor, id string, version int64) (Document, error) {
	var doc Document
	if actor == "" || version < 0 {
		return doc, ErrInvalid
	}
	err := q.QueryRowContext(ctx, "SELECT "+fields+",v.markdown"+visible+` AND d.id=?2 AND v.revision=CASE WHEN ?3=0 THEN d.revision ELSE ?3 END`, actor, id, version).Scan(append(doc.fields(), &doc.Markdown)...)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrMissing
	}
	return doc, err
}

func (s *Store) Read(ctx context.Context, o Owner, id string, version int64) (Document, error) {
	return read(ctx, s.db, key(o), id, version)
}

// Changes are hints only. A reconnect always re-reads the authenticated library.
func (s *Store) Subscribe(o Owner) (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	s.mu.Lock()
	s.observers[ch] = key(o)
	s.mu.Unlock()
	return ch, func() { s.mu.Lock(); delete(s.observers, ch); s.mu.Unlock() }
}

func audience(ctx context.Context, tx *sql.Tx, id string) (map[string]bool, error) {
	rows, err := tx.QueryContext(ctx, `SELECT owner FROM documents WHERE id=? UNION ALL SELECT actor FROM members WHERE doc=?`, id, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	users := map[string]bool{}
	for rows.Next() {
		var user string
		if err := rows.Scan(&user); err != nil {
			return nil, err
		}
		users[user] = true
	}
	return users, rows.Err()
}

func (s *Store) commit(tx *sql.Tx, users map[string]bool) error {
	if err := tx.Commit(); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for ch, user := range s.observers {
		if users[user] {
			select {
			case ch <- struct{}{}:
			default:
			}
		}
	}
	return nil
}

func (c Content) valid() bool {
	return utf8.ValidString(c.Title) && utf8.ValidString(c.Markdown) && utf8.RuneCountInString(c.Title) <= 240 && len(c.Markdown) <= MaxBytes && !strings.ContainsAny(c.Title, "\x00\r\n") && !strings.ContainsRune(c.Markdown, 0)
}

type Change struct {
	SelectedChanges []int    `json:"selected_changes,omitempty"`
	ProposalID      string   `json:"proposal_id,omitempty"`
	Base            int64    `json:"base_revision"`
	Content         *Content `json:"content,omitempty"`
	Restore         int64    `json:"restore,omitempty"`
	Archived        *bool    `json:"archived,omitempty"`
}

// Save appends a snapshot. A client-generated document ID makes creation replay-safe.
// A stale edit never reopens an archived document or discards a newer edit.
func (s *Store) Save(ctx context.Context, o Owner, id string, c Change) (Document, error) {
	return s.save(ctx, o, id, c, Origin{})
}

func (s *Store) CreateFromChat(ctx context.Context, o Owner, id string, content Content, origin Origin) (Document, error) {
	return s.save(ctx, o, id, Change{Content: &content}, origin)
}

func (s *Store) save(ctx context.Context, o Owner, id string, c Change, origin Origin) (Document, error) {
	var empty Document
	actor := key(o)
	uid, err := uuid.Parse(id)
	if actor == "" || err != nil || uid.String() != id || uid.Version() != 4 || c.Base < 0 || c.Restore < 0 {
		return empty, ErrInvalid
	}
	modes := 0
	if c.ProposalID != "" {
		modes++
	}
	if c.Content != nil {
		modes++
	}
	if c.Restore > 0 {
		modes++
	}
	if c.Archived != nil {
		modes++
	}
	if c.SelectedChanges != nil && c.ProposalID == "" || modes != 1 || c.Base == 0 && c.Content == nil {
		return empty, ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return empty, err
	}
	defer tx.Rollback()
	doc, err := read(ctx, tx, actor, id, 0)
	if c.Base == 0 && errors.Is(err, ErrMissing) {
		result, err := tx.ExecContext(ctx, `INSERT INTO documents(id,owner,revision,archived) VALUES(?,?,1,0) ON CONFLICT DO NOTHING`, id, actor)
		if err != nil {
			return empty, err
		}
		if n, _ := result.RowsAffected(); n != 1 {
			return empty, ErrConflict
		}
	} else if err != nil {
		return empty, err
	} else if c.Base == 0 || c.Base != doc.Revision {
		if c.Content != nil && doc.Editable && doc.Revision == c.Base+1 && doc.Title == c.Content.Title && doc.Markdown == c.Content.Markdown && (c.Base != 0 || doc.Owner) {
			if origin.Thread != "" {
				if err := linkChat(ctx, tx, actor, id, "", origin); err != nil {
					return empty, err
				}
				return doc, tx.Commit()
			}
			return doc, nil
		}
		return empty, ErrConflict
	} else if c.Archived != nil {
		if !doc.Owner {
			return empty, ErrMissing
		}
		if *c.Archived == doc.Archived {
			return doc, nil
		}
	} else if !doc.Editable {
		return empty, ErrMissing
	}
	users, err := audience(ctx, tx, id)
	if err != nil {
		return empty, err
	}
	if c.ProposalID != "" {
		suggestion, err := proposal(ctx, tx, actor, id, c.ProposalID)
		if err != nil {
			return empty, err
		}
		if suggestion.Base != doc.Revision {
			return empty, ErrConflict
		}
		accepted := suggestion.Content
		if c.SelectedChanges != nil {
			accepted, err = applySelected(Content{Title: doc.Title, Markdown: doc.Markdown}, accepted, c.SelectedChanges)
			if err != nil {
				return empty, err
			}
		}
		doc.Title, doc.Markdown = accepted.Title, accepted.Markdown
		if _, err := tx.ExecContext(ctx, "DELETE FROM proposals WHERE id=?", suggestion.ID); err != nil {
			return empty, err
		}
	}
	if c.Restore > 0 {
		source, err := read(ctx, tx, actor, id, c.Restore)
		if err != nil {
			return empty, err
		}
		doc.Title, doc.Markdown = source.Title, source.Markdown
	}
	if c.Content != nil {
		if !c.Content.valid() {
			return empty, ErrInvalid
		}
		if c.Base != 0 && doc.Title == c.Content.Title && doc.Markdown == c.Content.Markdown {
			return doc, nil
		}
		doc.Title, doc.Markdown = c.Content.Title, c.Content.Markdown
	}
	if c.Archived != nil {
		doc.Archived = *c.Archived
		if _, err := tx.ExecContext(ctx, "DELETE FROM proposals WHERE doc=?", id); err != nil {
			return empty, err
		}
		if err := revoke(ctx, tx, id); err != nil {
			return empty, err
		}
	}
	next := c.Base + 1
	if _, err := tx.ExecContext(ctx, `INSERT INTO versions(doc,revision,title,markdown,updated) VALUES(?,?,?,?,?)`, id, next, doc.Title, doc.Markdown, time.Now().UnixMilli()); err != nil {
		return empty, err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE documents SET revision=?,archived=? WHERE id=?`, next, doc.Archived, id); err != nil {
		return empty, err
	}
	if origin.Thread != "" {
		if err := linkChat(ctx, tx, actor, id, "", origin); err != nil {
			return empty, err
		}
	}
	saved, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return empty, err
	}
	return saved, s.commit(tx, users)
}
