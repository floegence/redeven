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

// Keep the released table definitions for verifying earlier generations.
var accessSchema = map[string]string{
	"members": `CREATE TABLE members (doc TEXT NOT NULL REFERENCES documents(id),actor TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('viewer','commenter','editor')),editable INTEGER GENERATED ALWAYS AS (role='editor') VIRTUAL,since INTEGER NOT NULL,grant_id TEXT NOT NULL UNIQUE,PRIMARY KEY(actor,doc),FOREIGN KEY(doc,since) REFERENCES versions(doc,revision))`,
	"invites": `CREATE TABLE invites (doc TEXT PRIMARY KEY NOT NULL REFERENCES documents(id),digest BLOB NOT NULL UNIQUE,role TEXT NOT NULL CHECK(role IN ('viewer','commenter','editor')),expires INTEGER NOT NULL)`,
}
var schema = map[string]string{
	"dashboard_versions": `CREATE TABLE dashboard_versions(doc TEXT NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL CHECK(json_valid(data) AND json_extract(data,'$.version') IS 1),PRIMARY KEY(doc,revision),FOREIGN KEY(doc,revision) REFERENCES versions(doc,revision))`,
	"workbook_versions":  `CREATE TABLE workbook_versions(doc TEXT NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL CHECK(json_valid(data) AND json_extract(data,'$.version') IS 1),PRIMARY KEY(doc,revision),FOREIGN KEY(doc,revision) REFERENCES versions(doc,revision))`,
	"spaces":             `CREATE TABLE spaces(id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL, UNIQUE(owner,name))`,
	"team_members":       `CREATE TABLE team_members(space TEXT NOT NULL REFERENCES spaces(id),actor TEXT NOT NULL,name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('owner','editor','commenter','viewer')),token TEXT UNIQUE NOT NULL,PRIMARY KEY(space,actor))`,
	"team_invites":       `CREATE TABLE team_invites(space TEXT PRIMARY KEY NOT NULL REFERENCES spaces(id),digest BLOB UNIQUE NOT NULL,role TEXT NOT NULL CHECK(role IN ('editor','commenter','viewer')),expires INTEGER NOT NULL)`,
	"team_folders":       `CREATE TABLE team_folders(id TEXT PRIMARY KEY NOT NULL,space TEXT NOT NULL REFERENCES spaces(id),name TEXT NOT NULL,UNIQUE(space,name))`,
	"team_docs":          `CREATE TABLE team_docs(doc TEXT PRIMARY KEY NOT NULL REFERENCES documents(id),space TEXT NOT NULL REFERENCES spaces(id),folder TEXT REFERENCES team_folders(id))`,
	"team_contents":      `CREATE INDEX team_contents ON team_docs(space,folder)`,
	"team_roles":         `CREATE TABLE team_roles(space TEXT NOT NULL,actor TEXT NOT NULL,scope TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('hidden','viewer','commenter','editor')),PRIMARY KEY(space,actor,scope),FOREIGN KEY(space,actor) REFERENCES team_members(space,actor) ON DELETE CASCADE)`,
	"notices":            `CREATE TABLE notices(seq INTEGER PRIMARY KEY AUTOINCREMENT,recipient TEXT NOT NULL,doc TEXT NOT NULL REFERENCES documents(id),actor TEXT NOT NULL,kind TEXT NOT NULL,target TEXT NOT NULL,created INTEGER NOT NULL,seen INTEGER NOT NULL DEFAULT 0)`,
	"inbox":              `CREATE INDEX inbox ON notices(recipient,seen,seq)`,
	"body_mentions":      `CREATE TABLE body_mentions(doc TEXT NOT NULL REFERENCES documents(id),person TEXT NOT NULL,PRIMARY KEY(doc,person))`,
	"tracked":            `CREATE TABLE tracked(id TEXT UNIQUE NOT NULL,doc TEXT NOT NULL,base INTEGER NOT NULL,author TEXT NOT NULL,title TEXT NOT NULL,markdown TEXT NOT NULL,created INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN ('pending','accepted','rejected','withdrawn','outdated')),reviewer TEXT NOT NULL DEFAULT '',decided INTEGER NOT NULL DEFAULT 0,published INTEGER NOT NULL DEFAULT 0,selection TEXT NOT NULL DEFAULT '',FOREIGN KEY(doc,base) REFERENCES versions(doc,revision))`,
	"tracked_doc":        `CREATE INDEX tracked_doc ON tracked(doc,state,created)`,
	"version_authors":    `CREATE TABLE version_authors(doc TEXT NOT NULL,revision INTEGER NOT NULL,actor TEXT NOT NULL,kind TEXT NOT NULL,PRIMARY KEY(doc,revision),FOREIGN KEY(doc,revision) REFERENCES versions(doc,revision))`,
	"doc_members":        `CREATE INDEX doc_members ON members(doc,actor)`,
	"doc_names":          `CREATE TABLE doc_names (doc TEXT NOT NULL REFERENCES documents(id),actor TEXT NOT NULL,name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 48),PRIMARY KEY(doc,actor))`,
	"live_floor":         `CREATE TABLE live_floor (doc TEXT PRIMARY KEY NOT NULL,revision INTEGER NOT NULL,FOREIGN KEY(doc,revision) REFERENCES versions(doc,revision))`,
	"discussions":        `CREATE TABLE discussions (id TEXT PRIMARY KEY NOT NULL,doc TEXT NOT NULL,base INTEGER NOT NULL,quote TEXT NOT NULL,offset INTEGER NOT NULL CHECK(offset>=-1),resolved INTEGER NOT NULL DEFAULT 0 CHECK(resolved IN (0,1)),version INTEGER NOT NULL DEFAULT 1,updated INTEGER NOT NULL,FOREIGN KEY(doc,base) REFERENCES versions(doc,revision))`,
	"doc_discussions":    `CREATE INDEX doc_discussions ON discussions(doc,updated)`,
	"comments":           `CREATE TABLE comments (id TEXT PRIMARY KEY NOT NULL,discussion TEXT NOT NULL REFERENCES discussions(id),author TEXT NOT NULL,message TEXT NOT NULL,created INTEGER NOT NULL,seq INTEGER NOT NULL,UNIQUE(discussion,seq))`,
	"search_heads":       `CREATE TABLE search_heads (doc TEXT PRIMARY KEY NOT NULL,revision INTEGER NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,folded TEXT NOT NULL,FOREIGN KEY(doc,revision) REFERENCES versions(doc,revision))`,
	"doc_links":          `CREATE TABLE doc_links (source TEXT NOT NULL REFERENCES documents(id),target TEXT NOT NULL,PRIMARY KEY(source,target))`,
	"doc_backlinks":      `CREATE INDEX doc_backlinks ON doc_links(target,source)`,
	"joint_sessions":     `CREATE TABLE joint_sessions (id TEXT PRIMARY KEY NOT NULL,actor TEXT NOT NULL,root TEXT NOT NULL REFERENCES documents(id),request TEXT NOT NULL,answer TEXT NOT NULL,UNIQUE(actor,root))`,
	"joint_sources":      `CREATE TABLE joint_sources (session TEXT NOT NULL REFERENCES joint_sessions(id) ON DELETE CASCADE,position INTEGER NOT NULL,doc TEXT NOT NULL,revision INTEGER NOT NULL,draft TEXT,PRIMARY KEY(session,position),UNIQUE(session,doc),FOREIGN KEY(doc,revision) REFERENCES versions(doc,revision))`,
	"joint_dependencies": `CREATE INDEX joint_dependencies ON joint_sources(doc,session)`,
	"folders":            `CREATE TABLE folders (actor TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 100),PRIMARY KEY(actor,id),UNIQUE(actor,name))`,
	"placements":         `CREATE TABLE placements (actor TEXT NOT NULL,doc TEXT NOT NULL REFERENCES documents(id),folder TEXT,favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1)),pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),visited INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(actor,doc),FOREIGN KEY(actor,folder) REFERENCES folders(actor,id))`,
	"writing_threads":    `CREATE TABLE writing_threads (actor TEXT NOT NULL,doc TEXT NOT NULL,id TEXT NOT NULL,base INTEGER NOT NULL,kind TEXT NOT NULL,start INTEGER NOT NULL,end INTEGER NOT NULL,selection TEXT NOT NULL,total INTEGER NOT NULL CHECK(total>0),updated INTEGER NOT NULL,PRIMARY KEY(actor,doc,id),FOREIGN KEY(doc,base) REFERENCES versions(doc,revision))`,
	"writing_turns":      `CREATE TABLE writing_turns (actor TEXT NOT NULL,doc TEXT NOT NULL,thread TEXT NOT NULL,seq INTEGER NOT NULL CHECK(seq>0),ask INTEGER NOT NULL CHECK(ask IN (0,1)),request TEXT NOT NULL,reply TEXT NOT NULL,PRIMARY KEY(actor,doc,thread,seq),FOREIGN KEY(actor,doc,thread) REFERENCES writing_threads(actor,doc,id) ON DELETE CASCADE)`,
	"chat_links":         `CREATE TABLE chat_links (actor TEXT NOT NULL, thread TEXT NOT NULL, run TEXT NOT NULL, doc TEXT NOT NULL REFERENCES documents(id), proposal TEXT NOT NULL, PRIMARY KEY(actor,thread,run,doc))`,
	"proposals":          `CREATE TABLE proposals (id TEXT PRIMARY KEY NOT NULL, actor TEXT NOT NULL, doc TEXT NOT NULL, base INTEGER NOT NULL, title TEXT NOT NULL, markdown TEXT NOT NULL, UNIQUE(actor,doc), FOREIGN KEY(doc,base) REFERENCES versions(doc,revision))`,
	"documents":          `CREATE TABLE documents (id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), archived INTEGER NOT NULL CHECK(archived IN (0,1)))`,
	"versions":           `CREATE TABLE versions (doc TEXT NOT NULL REFERENCES documents(id), revision INTEGER NOT NULL CHECK(revision>0), title TEXT NOT NULL, markdown TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(doc,revision))`,
	"members":            `CREATE TABLE members (doc TEXT NOT NULL REFERENCES documents(id), actor TEXT NOT NULL, editable INTEGER NOT NULL CHECK(editable IN (0,1)), since INTEGER NOT NULL, PRIMARY KEY(actor,doc), FOREIGN KEY(doc,since) REFERENCES versions(doc,revision))`,
	"invites":            `CREATE TABLE invites (doc TEXT PRIMARY KEY NOT NULL REFERENCES documents(id), digest BLOB NOT NULL UNIQUE, editable INTEGER NOT NULL CHECK(editable IN (0,1)), expires INTEGER NOT NULL)`,
}

type Store struct {
	db        *sql.DB
	mu        sync.Mutex
	observers map[chan struct{}]string
	rooms     map[string]map[*Presence]struct{}
}

var generations = [][]string{{"documents", "versions", "members", "invites"}, {"proposals", "chat_links"}, {"folders", "placements", "writing_threads", "writing_turns"}, {"search_heads", "doc_links", "doc_backlinks", "joint_sessions", "joint_sources", "joint_dependencies"}, {"doc_members", "doc_names", "live_floor", "discussions", "doc_discussions", "comments"}, {"spaces", "team_members", "team_invites", "team_folders", "team_docs", "team_contents", "team_roles", "notices", "inbox", "body_mentions", "tracked", "tracked_doc", "version_authors"}, {"workbook_versions"}, {"dashboard_versions"}}

func createTables(tx *sql.Tx, version int) error {
	for _, name := range generations[version-1] {
		if _, err := tx.Exec(schema[name]); err != nil {
			return err
		}
	}
	return nil
}

func Open(path string) (*Store, error) {
	spec := sqliteutil.Spec{Kind: "documents", MinimumVersion: 1, CurrentVersion: 8,
		ValidateExisting: func(tx *sql.Tx) error {
			var version int
			if err := tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
				return err
			}
			if version < 1 || version > len(generations) {
				return errors.New("unsupported documents version")
			}
			if version < len(generations) {
				return verifySchema(tx, version)
			}
			return nil
		},
		Migrations: []sqliteutil.Migration{
			{FromVersion: 1, ToVersion: 2, Apply: func(tx *sql.Tx) error {
				if err := verifySchema(tx, 1); err != nil {
					return err
				}
				return createTables(tx, 2)
			}},
			{FromVersion: 2, ToVersion: 3, Apply: func(tx *sql.Tx) error {
				if err := verifySchema(tx, 2); err != nil {
					return err
				}
				return createTables(tx, 3)
			}},
			{FromVersion: 3, ToVersion: 4, Apply: migrateKnowledge},
			{FromVersion: 4, ToVersion: 5, Apply: migrateCollaboration},
			{FromVersion: 5, ToVersion: 6, Apply: migrateTeams},
			{FromVersion: 6, ToVersion: 7, Apply: migrateWorkbooks},
			{FromVersion: 7, ToVersion: 8, Apply: migrateDashboards},
		},
		Pragmas: []string{"PRAGMA foreign_keys=ON", "PRAGMA journal_mode=WAL", "PRAGMA busy_timeout=3000"},
		Initialize: func(tx *sql.Tx) error {
			for version := range generations[:4] {
				if err := createTables(tx, version+1); err != nil {
					return err
				}
			}
			if err := migrateCollaboration(tx); err != nil {
				return err
			}
			if err := migrateTeams(tx); err != nil {
				return err
			}
			if err := migrateWorkbooks(tx); err != nil {
				return err
			}
			return migrateDashboards(tx)
		}, Verify: verify}
	if _, err := sqliteutil.Inspect(path, spec); err != nil {
		return nil, err
	}
	db, err := sqliteutil.Open(path, spec)
	if err != nil {
		return nil, err
	}
	return &Store{db: db, observers: make(map[chan struct{}]string), rooms: make(map[string]map[*Presence]struct{})}, nil
}

func verify(tx *sql.Tx) error {
	if err := verifyDocs(tx, 8); err != nil {
		return err
	}
	if err := verifyWorkbooks(tx); err != nil {
		return err
	}
	return verifyDashboards(tx)
}
func verifyDocs(tx *sql.Tx, version int) error {
	if err := verifySchema(tx, version); err != nil {
		return err
	}
	var invalid bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM proposals p JOIN documents d ON p.doc=d.id LEFT JOIN members m ON m.doc=p.doc AND m.actor=p.actor WHERE d.archived=1 OR p.base>d.revision OR (p.actor!=d.owner AND (coalesce(m.editable,0)=0 OR p.base<m.since)))`).Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return errors.New("inconsistent document suggestions")
	}
	// Check each thread against the immutable resource at its base revision.
	kind := "t.kind NOT IN ('body','rich','source','cells','dashboard')"
	if version >= 7 {
		kind += " OR (t.kind='cells')!=EXISTS(SELECT 1 FROM workbook_versions w WHERE w.doc=t.doc AND w.revision=t.base)"
	} else {
		kind += " OR t.kind='cells'"
	}
	if version >= 8 {
		kind += " OR (t.kind='dashboard')!=EXISTS(SELECT 1 FROM dashboard_versions b WHERE b.doc=t.doc AND b.revision=t.base)"
	} else {
		kind += " OR t.kind='dashboard'"
	}
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM placements p JOIN documents d ON d.id=p.doc LEFT JOIN members m ON m.doc=p.doc AND m.actor=p.actor WHERE p.actor!=d.owner AND m.actor IS NULL)
 OR EXISTS(SELECT 1 FROM writing_threads t JOIN documents d ON d.id=t.doc LEFT JOIN members m ON m.doc=t.doc AND m.actor=t.actor WHERE t.base>d.revision OR (t.actor!=d.owner AND (coalesce(m.editable,0)=0 OR t.base<m.since)) OR (` + kind + `) OR t.total!=(SELECT count(*) FROM writing_turns r WHERE (r.actor,r.doc,r.thread)=(t.actor,t.doc,t.id)) OR t.total!=(SELECT max(seq) FROM writing_turns r WHERE (r.actor,r.doc,r.thread)=(t.actor,t.doc,t.id)))`).Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return errors.New("inconsistent private document data")
	}
	if err := verifyKnowledge(tx); err != nil {
		return err
	}
	if err := verifyCollaboration(tx); err != nil {
		return err
	}
	return verifyTeams(tx)
}

func verifySchema(tx *sql.Tx, version int) error {
	expected := map[string]bool{}
	for _, group := range generations[:version] {
		for _, name := range group {
			expected[name] = true
		}
	}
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
		definition := schema[name]
		if version >= 5 && accessSchema[name] != "" {
			definition = accessSchema[name]
		}
		if definition != ddl || !expected[name] {
			return fmt.Errorf("unexpected documents schema object %q", name)
		}
		count++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if count != len(expected) {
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
	Dashboard   bool    `json:"dashboard,omitempty"`
	Spreadsheet bool    `json:"spreadsheet,omitempty"`
	Space       string  `json:"space,omitempty"`
	TeamFolder  string  `json:"team_folder,omitempty"`
	Pending     int     `json:"pending,omitempty"`
	Author      *Person `json:"author,omitempty"`
	Kind        string  `json:"kind,omitempty"`
	Placement
	Role       string `json:"role"`
	Grant      string `json:"grant,omitempty"`
	Floor      int64  `json:"floor,omitempty"`
	Shared     bool   `json:"shared,omitempty"`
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
	Board *Dashboard `json:"board,omitempty"`
	Summary
	Workbook *Workbook `json:"workbook,omitempty"`
	Markdown string    `json:"markdown"`
}

type Content struct {
	Title    string `json:"title"`
	Markdown string `json:"markdown"`
}

// Use the same membership predicate for listings, historical snapshots and writes.
const hasDashboard = `EXISTS(SELECT 1 FROM dashboard_versions dv WHERE dv.doc=d.id AND dv.revision=v.revision)`
const hasWorkbook = `EXISTS(SELECT 1 FROM workbook_versions wb WHERE wb.doc=d.id AND wb.revision=v.revision)`
const fields = hasDashboard + "," + hasWorkbook + `,coalesce(l.folder,''),coalesce(l.favorite,0),coalesce(l.pinned,0),coalesce(l.visited,0),d.id,v.title,v.revision,v.updated,d.owner=?1,(d.owner=?1 OR coalesce(m.editable,0)) AND d.archived=0,d.archived,coalesce((SELECT p.id FROM proposals p WHERE p.actor=?1 AND p.doc=d.id AND v.revision=d.revision),''),CASE WHEN d.owner=?1 THEN 'owner' ELSE m.role END,coalesce(m.grant_id,''),max(coalesce(m.since,1),coalesce((SELECT f.revision FROM live_floor f WHERE f.doc=d.id),d.revision)),EXISTS(SELECT 1 FROM members a WHERE a.doc=d.id),coalesce(team.space,''),coalesce(team.folder,''),(SELECT count(*) FROM tracked tr WHERE tr.doc=d.id AND tr.state='pending' AND tr.base>=coalesce(m.since,1))`
const documentJoins = ` FROM documents d JOIN versions v ON v.doc=d.id LEFT JOIN placements l ON l.doc=d.id AND l.actor=?1 LEFT JOIN members m ON m.actor=?1 AND m.doc=d.id LEFT JOIN team_docs team ON team.doc=d.id`
const membership = ` WHERE (d.owner=?1 OR (d.archived=0 AND v.revision>=m.since))`
const visible = documentJoins + membership

func (v *Summary) fields() []any {
	return []any{&v.Dashboard, &v.Spreadsheet, &v.Folder, &v.Favorite, &v.Pinned, &v.Visited, &v.ID, &v.Title, &v.Revision, &v.Updated, &v.Owner, &v.Editable, &v.Archived, &v.ProposalID, &v.Role, &v.Grant, &v.Floor, &v.Shared, &v.Space, &v.TeamFolder, &v.Pending}
}

// List returns the current library, or a page of versions before an exclusive cursor.
func (s *Store) List(ctx context.Context, o Owner, id string, before int64) ([]Summary, error) {
	return list(ctx, s.db, key(o), id, before)
}
func list(ctx context.Context, q interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}, actor, id string, before int64) ([]Summary, error) {
	if actor == "" || before < 0 {
		return nil, ErrInvalid
	}
	suffix := ` AND v.revision=d.revision ORDER BY v.updated DESC,d.id`
	args := []any{actor}
	if id != "" {
		suffix = ` AND d.id=?2 AND (?3=0 OR v.revision<?3) ORDER BY v.revision DESC LIMIT 50`
		args = append(args, id, before)
	}
	cols, joins := fields, visible
	if id != "" {
		cols += `,coalesce(va.actor,''),coalesce(va.kind,''),coalesce(dn.name,''),coalesce(d.owner=va.actor,0)`
		joins = documentJoins + ` LEFT JOIN version_authors va ON va.doc=d.id AND va.revision=v.revision LEFT JOIN doc_names dn ON dn.doc=d.id AND dn.actor=va.actor` + membership
	}
	rows, err := q.QueryContext(ctx, "SELECT "+cols+joins+suffix, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Summary{}
	for rows.Next() {
		var v Summary
		var who, name string
		var owner bool
		dest := v.fields()
		if id != "" {
			dest = append(dest, &who, &v.Kind, &name, &owner)
		}
		if err := rows.Scan(dest...); err != nil {
			return nil, err
		}
		if who != "" {
			p := person(id, who, name, owner)
			v.Author = &p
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
	var raw string
	err := q.QueryRowContext(ctx, "SELECT "+fields+",v.markdown,coalesce((SELECT dv.data FROM dashboard_versions dv WHERE dv.doc=d.id AND dv.revision=v.revision),(SELECT wb.data FROM workbook_versions wb WHERE wb.doc=d.id AND wb.revision=v.revision),'')"+visible+` AND d.id=?2 AND v.revision=CASE WHEN ?3=0 THEN d.revision ELSE ?3 END`, actor, id, version).Scan(append(doc.fields(), &doc.Markdown, &raw)...)
	if err == nil && doc.Dashboard {
		err = json.Unmarshal([]byte(raw), &doc.Board)
	}
	if err == nil && doc.Spreadsheet {
		err = json.Unmarshal([]byte(raw), &doc.Workbook)
	}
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
	Board           *Dashboard  `json:"board,omitempty"`
	CellReview      *CellReview `json:"cell_review,omitempty"`
	Workbook        *Workbook   `json:"workbook,omitempty"`
	Live            bool        `json:"live,omitempty"`
	Grant           string      `json:"grant,omitempty"`
	Folder          string      `json:"folder,omitempty"`
	SelectedChanges []int       `json:"selected_changes,omitempty"`
	ProposalID      string      `json:"proposal_id,omitempty"`
	Base            int64       `json:"base_revision"`
	Content         *Content    `json:"content,omitempty"`
	Restore         int64       `json:"restore,omitempty"`
	Archived        *bool       `json:"archived,omitempty"`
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
	if c.Board != nil && (c.Content == nil || c.Workbook != nil || c.Content.Markdown != "" || !c.Board.valid()) {
		return empty, ErrInvalid
	}
	if c.Workbook != nil {
		if c.Content == nil || c.Content.Markdown != "" {
			return empty, ErrInvalid
		}
		if _, err := c.Workbook.encode(); err != nil {
			return empty, err
		}
	}
	modes := 0
	if c.CellReview != nil {
		modes++
	}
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
	if c.Live && (c.Base == 0 || c.Content == nil) {
		return empty, ErrInvalid
	}
	if (c.Folder != "" && c.Base != 0) || c.SelectedChanges != nil && c.ProposalID == "" || modes != 1 || c.Base == 0 && c.Content == nil {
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
	} else if (c.Content != nil && (doc.Spreadsheet != (c.Workbook != nil) || doc.Dashboard != (c.Board != nil))) || ((doc.Spreadsheet || doc.Dashboard) && c.ProposalID != "") {
		return empty, ErrInvalid
	} else if (doc.Dashboard || doc.Spreadsheet || c.Live || c.Grant != "") && c.Grant != doc.Grant {
		return empty, ErrConflict
	} else if c.Base == 0 || c.Base != doc.Revision {
		if c.Content != nil && doc.Editable && doc.Revision == c.Base+1 && doc.Title == c.Content.Title && doc.Markdown == c.Content.Markdown && sameWorkbook(doc.Workbook, c.Workbook) && sameBoard(doc.Board, c.Board) && (c.Base != 0 || doc.Owner) {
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
	if c.Base == 0 && c.Folder != "" {
		if err := place(ctx, tx, actor, id, PlacementChange{Folder: &c.Folder}); err != nil {
			return empty, err
		}
	}
	if c.CellReview != nil {
		if err := applyCellReview(ctx, tx, actor, id, doc, *c.CellReview); err != nil {
			return empty, err
		}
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
		doc.Board = source.Board
		doc.Title, doc.Markdown, doc.Workbook = source.Title, source.Markdown, source.Workbook
	}
	if c.Content != nil {
		if !c.Content.valid() {
			return empty, ErrInvalid
		}
		if c.Base != 0 && doc.Title == c.Content.Title && doc.Markdown == c.Content.Markdown && sameWorkbook(doc.Workbook, c.Workbook) && sameBoard(doc.Board, c.Board) {
			return doc, nil
		}
		doc.Board = c.Board
		doc.Title, doc.Markdown, doc.Workbook = c.Content.Title, c.Content.Markdown, c.Workbook
	}
	if doc.Board != nil && (c.Content != nil || c.Restore > 0) {
		if err := doc.Board.Source.check(ctx, tx, actor, nil); err != nil {
			return empty, err
		}
	}
	if c.Archived != nil {
		doc.Archived = *c.Archived
		if _, err := tx.ExecContext(ctx, "DELETE FROM notices WHERE doc=?", id); err != nil {
			return empty, err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM proposals WHERE doc=?", id); err != nil {
			return empty, err
		}
		if err := detachTeam(ctx, tx, id); err != nil {
			return empty, err
		}
		if err := revoke(ctx, tx, id); err != nil {
			return empty, err
		}
	}
	kind := "edited"
	switch {
	case c.Base == 0:
		kind = "createdDoc"
	case c.Restore > 0:
		kind = "restoredDoc"
	case c.Archived != nil:
		kind = "archiveChange"
	case c.ProposalID != "" || c.CellReview != nil || origin.Thread != "":
		kind = "redi"
	}
	if err := appendSnapshot(ctx, tx, id, c.Base+1, doc, c.Live, actor, kind); err != nil {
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

func appendSnapshot(ctx context.Context, tx *sql.Tx, id string, next int64, doc Document, live bool, actor, kind string) error {
	if next > 1 && doc.Workbook == nil && doc.Board == nil {
		if err := moveDiscussions(ctx, tx, id, next-1, doc.Markdown); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO versions(doc,revision,title,markdown,updated) VALUES(?,?,?,?,?)`, id, next, doc.Title, doc.Markdown, time.Now().UnixMilli()); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE documents SET revision=?,archived=? WHERE id=?`, next, doc.Archived, id); err != nil {
		return err
	}
	if !live {
		if _, err := tx.ExecContext(ctx, `INSERT INTO live_floor(doc,revision) VALUES(?,?) ON CONFLICT(doc) DO UPDATE SET revision=excluded.revision`, id, next); err != nil {
			return err
		}
	}
	if err := invalidateJoint(ctx, tx, id, ""); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO version_authors VALUES(?,?,?,?)", id, next, actor, kind); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE tracked SET state='outdated',decided=? WHERE doc=? AND state='pending' AND base<?", time.Now().UnixMilli(), id, next); err != nil {
		return err
	}
	if doc.Board != nil {
		return appendDashboard(ctx, tx, id, next, doc)
	}
	if doc.Workbook != nil {
		return appendWorkbook(ctx, tx, id, next, doc)
	}
	return indexHeadBy(ctx, tx, id, next, doc.Title, doc.Markdown, actor)
}
