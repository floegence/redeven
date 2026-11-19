// Package pluginflower owns plugin business bindings and canonical thread
// membership. Floret remains the sole owner of messages, turns and execution.
package pluginflower

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

var (
	ErrUnavailable = errors.New("plugin conversation is unavailable")
	ErrConflict    = errors.New("plugin conversation revision conflicts")
	ErrInvalid     = errors.New("invalid plugin conversation request")
)

type Owner struct{ User, Environment, Installation string }

func (o Owner) valid() bool {
	for _, value := range []string{o.User, o.Environment, o.Installation} {
		if strings.TrimSpace(value) == "" || len(value) > 512 || strings.ContainsRune(value, 0) {
			return false
		}
	}
	return true
}

type Binding struct {
	ID                                string
	Owner                             Owner
	ObjectKey, ProfileID, Fingerprint string
	Profile, Context, Grants          json.RawMessage
	Revision                          int64
	Lifecycle                         string
	CreatedAt, UpdatedAt              int64
}

type Conversation struct {
	Creation                                    json.RawMessage
	ID, BindingID, Key, ThreadID, RequestKey    string
	SourceThreadID, SourceItemID, ForkRequestID string
	Revision                                    int64
	Lifecycle                                   string
	CreatedAt, UpdatedAt                        int64
}

type Store struct {
	db         *sql.DB
	bindings   *Store // live binding authority for a temporary conversation store
	mu         sync.Mutex
	operations map[string]*bindingLock
}

var schemaStatements = []string{
	`CREATE TABLE conversation_preferences (binding_id TEXT PRIMARY KEY REFERENCES bindings(id),revision INTEGER NOT NULL,value_json TEXT NOT NULL)`,
	`CREATE TABLE installation_lifecycle_receipts (event_id TEXT PRIMARY KEY,installation TEXT NOT NULL,source_installation TEXT NOT NULL DEFAULT '',plan_hash TEXT NOT NULL DEFAULT '',operation TEXT NOT NULL,outcome TEXT NOT NULL,payload_digest TEXT NOT NULL,created_at INTEGER NOT NULL)`,
	`CREATE TABLE installation_recovery_resolutions (plan_hash TEXT PRIMARY KEY,installation TEXT NOT NULL,source_installation TEXT NOT NULL,state TEXT NOT NULL CHECK(state='applied'))`,
	`CREATE TABLE bindings (id TEXT PRIMARY KEY,owner_user TEXT NOT NULL,owner_env TEXT NOT NULL,installation TEXT NOT NULL,object_key TEXT NOT NULL,profile_id TEXT NOT NULL,fingerprint TEXT NOT NULL,profile_json TEXT NOT NULL,context_json TEXT NOT NULL DEFAULT '{}',grants_json TEXT NOT NULL DEFAULT '{}',revision INTEGER NOT NULL CHECK(revision>0),lifecycle TEXT NOT NULL CHECK(lifecycle IN ('active','suspended','deleting','deleted')),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL)`,
	`CREATE TABLE installation_lifecycle_holds (binding_id TEXT NOT NULL REFERENCES bindings(id),event_id TEXT NOT NULL REFERENCES installation_lifecycle_receipts(event_id),PRIMARY KEY(binding_id,event_id))`,
	`CREATE UNIQUE INDEX binding_identity ON bindings(owner_user,owner_env,installation,object_key,profile_id) WHERE lifecycle<>'deleted'`,
	`CREATE TABLE conversations (id TEXT PRIMARY KEY,binding_id TEXT NOT NULL REFERENCES bindings(id),conversation_key TEXT NOT NULL,thread_id TEXT NOT NULL DEFAULT '',request_key TEXT NOT NULL UNIQUE,source_thread_id TEXT NOT NULL DEFAULT '',source_item_id TEXT NOT NULL DEFAULT '',fork_request_id TEXT NOT NULL DEFAULT '',creation_json TEXT NOT NULL DEFAULT '{}',revision INTEGER NOT NULL CHECK(revision>0),lifecycle TEXT NOT NULL CHECK(lifecycle IN ('active','archived','deleting','deleted')),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL)`,
	`CREATE UNIQUE INDEX conversation_key ON conversations(binding_id,conversation_key) WHERE lifecycle<>'deleted'`,
	`CREATE UNIQUE INDEX conversation_thread ON conversations(thread_id) WHERE thread_id<>''`,
	`CREATE TABLE deletion_threads (conversation_id TEXT NOT NULL REFERENCES conversations(id),thread_id TEXT NOT NULL UNIQUE,PRIMARY KEY(conversation_id,thread_id))`,
	`CREATE TABLE transport_outbox (binding_id TEXT NOT NULL REFERENCES bindings(id),request_id TEXT NOT NULL,thread_id TEXT NOT NULL,revision INTEGER NOT NULL,value_json TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(binding_id,request_id))`,
	`CREATE TABLE composer_drafts (binding_id TEXT NOT NULL REFERENCES bindings(id),scope_id TEXT NOT NULL,thread_id TEXT NOT NULL,revision INTEGER NOT NULL,value_json TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(binding_id,scope_id))`,
	`CREATE TABLE composer_files (binding_id TEXT NOT NULL REFERENCES bindings(id),scope_id TEXT NOT NULL,file_id TEXT NOT NULL,digest TEXT NOT NULL,size INTEGER NOT NULL,content BLOB NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(binding_id,scope_id,file_id))`,
	`CREATE TABLE directory_preferences (binding_id TEXT PRIMARY KEY REFERENCES bindings(id),revision INTEGER NOT NULL,paths_json TEXT NOT NULL)`,
}

const bindingColumns = `id,owner_user,owner_env,installation,object_key,profile_id,fingerprint,profile_json,context_json,grants_json,revision,lifecycle,created_at,updated_at`
const conversationColumns = `id,binding_id,conversation_key,thread_id,request_key,source_thread_id,source_item_id,fork_request_id,creation_json,revision,lifecycle,created_at,updated_at`

func storeSchema() sqliteutil.Spec {
	return sqliteutil.Spec{Kind: "redeven_plugin_flower", CurrentVersion: 1, MinimumVersion: 1, Pragmas: []string{"PRAGMA journal_mode=WAL", "PRAGMA busy_timeout=3000", "PRAGMA foreign_keys=ON"}, ValidateExisting: verifySchema, Verify: verifySchema, Initialize: func(tx *sql.Tx) error {
		for _, statement := range schemaStatements {
			if _, err := tx.Exec(statement); err != nil {
				return err
			}
		}
		return nil
	}}
}

// Temporary keeps conversation membership, drafts and the outbox private to
// this store. The foreign-key anchor never owns or authorizes a binding.
func (s *Store) Temporary(ctx context.Context, owner Owner, binding string) (*Store, error) {
	b, err := s.Get(ctx, owner, binding)
	if err != nil {
		return nil, err
	}
	db, err := sqliteutil.OpenMemory(storeSchema())
	if err != nil {
		return nil, err
	}
	_, err = db.ExecContext(ctx, `INSERT INTO bindings(id,owner_user,owner_env,installation,object_key,profile_id,fingerprint,profile_json,revision,lifecycle,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'{}',1,'active',0,0)`, b.ID, owner.User, owner.Environment, owner.Installation, b.ObjectKey, b.ProfileID, b.Fingerprint)
	if err != nil {
		_ = db.Close()
		return nil, err
	}
	return &Store{db: db, bindings: s, operations: map[string]*bindingLock{}}, nil
}

func Open(path string) (*Store, error) {
	spec := storeSchema()
	if _, err := sqliteutil.Inspect(path, spec); err != nil {
		return nil, err
	}
	db, err := sqliteutil.Open(path, spec)
	if err != nil {
		return nil, err
	}
	return &Store{db: db, operations: make(map[string]*bindingLock)}, nil
}

func verifySchema(tx *sql.Tx) error {
	expected := make(map[string]bool, len(schemaStatements))
	for _, s := range schemaStatements {
		expected[s] = true
	}
	rows, err := tx.Query(`SELECT sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name<>'__redeven_db_meta'`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var statement string
		if err := rows.Scan(&statement); err != nil {
			return err
		}
		if !expected[statement] {
			return errors.New("unsupported plugin Flower schema")
		}
		delete(expected, statement)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(expected) != 0 {
		return errors.New("incomplete plugin Flower schema")
	}
	return nil
}

func (s *Store) Close() error { return s.db.Close() }

func requireChange(result sql.Result, err error) error {
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if count != 1 {
		return ErrConflict
	}
	return nil
}

type scanner interface{ Scan(...any) error }

func scanBinding(row scanner) (Binding, error) {
	var b Binding
	var profile, context, grants string
	err := row.Scan(&b.ID, &b.Owner.User, &b.Owner.Environment, &b.Owner.Installation, &b.ObjectKey, &b.ProfileID, &b.Fingerprint, &profile, &context, &grants, &b.Revision, &b.Lifecycle, &b.CreatedAt, &b.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrUnavailable
	}
	b.Profile, b.Context, b.Grants = json.RawMessage(profile), json.RawMessage(context), json.RawMessage(grants)
	return b, err
}
func scanConversation(row scanner) (Conversation, error) {
	var c Conversation
	var creation string
	err := row.Scan(&c.ID, &c.BindingID, &c.Key, &c.ThreadID, &c.RequestKey, &c.SourceThreadID, &c.SourceItemID, &c.ForkRequestID, &creation, &c.Revision, &c.Lifecycle, &c.CreatedAt, &c.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrUnavailable
	}
	c.Creation = json.RawMessage(creation)
	return c, err
}
func newID(prefix string) (string, error) {
	var raw [24]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return prefix + hex.EncodeToString(raw[:]), nil
}
func canonicalObject(raw json.RawMessage, maximum int) ([]byte, error) {
	if len(raw) == 0 || len(raw) > maximum {
		return nil, ErrInvalid
	}
	var value map[string]any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&value); err != nil || value == nil || !json.Valid(raw) {
		return nil, ErrInvalid
	}
	return json.Marshal(value)
}

func (s *Store) Get(ctx context.Context, owner Owner, id string) (Binding, error) {
	if s.bindings != nil {
		return s.bindings.Get(ctx, owner, id)
	}
	if !owner.valid() {
		return Binding{}, ErrUnavailable
	}
	return scanBinding(s.db.QueryRowContext(ctx, `SELECT `+bindingColumns+` FROM bindings WHERE id=? AND owner_user=? AND owner_env=? AND installation=?`, id, owner.User, owner.Environment, owner.Installation))
}

// Bind restores an unchanged profile. Every edit requires the current revision;
// edits retain only still-declared grants and never authorize added capabilities.
func (s *Store) Bind(ctx context.Context, owner Owner, objectKey, profileID, fingerprint string, profile json.RawMessage, expected int64) (Binding, error) {
	return s.openProfile(ctx, owner, objectKey, profileID, fingerprint, profile, &expected, nil)
}

// OpenProfile validates current package authority inside the binding write lock.
// Only a host-resolved package declaration has no caller revision. For dynamic
// profiles a zero expected revision means open/create, never overwrite an edit.
func (s *Store) OpenProfile(ctx context.Context, owner Owner, objectKey, profileID, fingerprint string, profile json.RawMessage, revision *int64, validate func() error) (Binding, error) {
	if validate == nil {
		return Binding{}, ErrInvalid
	}
	return s.openProfile(ctx, owner, objectKey, profileID, fingerprint, profile, revision, validate)
}

func (s *Store) openProfile(ctx context.Context, owner Owner, objectKey, profileID, fingerprint string, profile json.RawMessage, revision *int64, validate func() error) (Binding, error) {
	var expected int64
	if revision != nil {
		expected = *revision
	}
	if !owner.valid() || objectKey == "" || len(objectKey) > 512 || profileID == "" || len(profileID) > 128 || fingerprint == "" {
		return Binding{}, ErrInvalid
	}
	canonical, err := canonicalObject(profile, 1<<20)
	if err != nil {
		return Binding{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if validate != nil {
		if err := validate(); err != nil {
			return Binding{}, err
		}
	}
	b, err := scanBinding(s.db.QueryRowContext(ctx, `SELECT `+bindingColumns+` FROM bindings WHERE owner_user=? AND owner_env=? AND installation=? AND object_key=? AND profile_id=? AND lifecycle<>'deleted'`, owner.User, owner.Environment, owner.Installation, objectKey, profileID))
	if err == nil {
		if b.Lifecycle != "active" {
			return Binding{}, ErrUnavailable
		}
		if revision == nil {
			expected = b.Revision
		}
		if bytes.Equal(b.Profile, canonical) {
			if b.Fingerprint == fingerprint {
				return b, nil
			}
			// A fresh surface has no cached revision. An unchanged profile is
			// still an open, but package-bound grants cannot cross the update.
			if expected == 0 {
				expected = b.Revision
			}
		}
		if b.Revision != expected {
			return Binding{}, ErrConflict
		}
		grants := json.RawMessage(`{}`)
		if b.Fingerprint == fingerprint {
			grants = retainedProfileGrants(b.Profile, canonical, b.Grants)
		}
		err = requireChange(s.db.ExecContext(ctx, `UPDATE bindings SET profile_json=?,fingerprint=?,grants_json=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND lifecycle='active'`, string(canonical), fingerprint, string(grants), time.Now().UnixMilli(), b.ID, expected))
		if err != nil {
			return Binding{}, err
		}
		return s.Get(ctx, owner, b.ID)
	}
	if !errors.Is(err, ErrUnavailable) {
		return Binding{}, err
	}
	if expected != 0 {
		return Binding{}, ErrConflict
	}
	id, err := newID("pfa_")
	if err != nil {
		return Binding{}, err
	}
	now := time.Now().UnixMilli()
	_, err = s.db.ExecContext(ctx, `INSERT INTO bindings(id,owner_user,owner_env,installation,object_key,profile_id,fingerprint,profile_json,revision,lifecycle,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,'active',?,?) ON CONFLICT DO NOTHING`, id, owner.User, owner.Environment, owner.Installation, objectKey, profileID, fingerprint, string(canonical), now, now)
	if err != nil {
		return Binding{}, err
	}
	b, err = scanBinding(s.db.QueryRowContext(ctx, `SELECT `+bindingColumns+` FROM bindings WHERE owner_user=? AND owner_env=? AND installation=? AND object_key=? AND profile_id=? AND lifecycle<>'deleted'`, owner.User, owner.Environment, owner.Installation, objectKey, profileID))
	if err != nil {
		return b, err
	}
	if b.Lifecycle != "active" {
		return Binding{}, ErrUnavailable
	}
	if b.Fingerprint != fingerprint || !bytes.Equal(b.Profile, canonical) {
		return Binding{}, ErrConflict
	}
	return b, nil
}

func (s *Store) SetContext(ctx context.Context, owner Owner, id string, expected int64, value json.RawMessage) (Binding, error) {
	return s.updateJSON(ctx, owner, id, expected, "context_json", value)
}

// SetGrants is called only after trusted host configuration. Plugin-provided
// profile data never reaches this method as an authorization decision.
func (s *Store) SetGrants(ctx context.Context, owner Owner, id string, expected int64, value json.RawMessage) (Binding, error) {
	if s.bindings != nil {
		return s.bindings.SetGrants(ctx, owner, id, expected, value)
	}
	return s.updateJSON(ctx, owner, id, expected, "grants_json", value)
}
func (s *Store) updateJSON(ctx context.Context, owner Owner, id string, expected int64, column string, value json.RawMessage) (Binding, error) {
	canonical, err := canonicalObject(value, 128000)
	if err != nil {
		return Binding{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	b, err := s.Get(ctx, owner, id)
	if err != nil {
		return Binding{}, err
	}
	if b.Lifecycle != "active" {
		return Binding{}, ErrUnavailable
	}
	if b.Revision != expected {
		return Binding{}, ErrConflict
	}
	if column != "context_json" && column != "grants_json" {
		return Binding{}, ErrInvalid
	}
	err = requireChange(s.db.ExecContext(ctx, `UPDATE bindings SET `+column+`=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND lifecycle='active'`, string(canonical), time.Now().UnixMilli(), id, expected))
	if err != nil {
		return Binding{}, err
	}
	return s.Get(ctx, owner, id)
}

// Open reserves a canonical creation request before any engine creation. The
// reservation survives restart and prevents a retry creating another thread.
func (s *Store) Open(ctx context.Context, owner Owner, bindingID, key string) (Conversation, error) {
	return s.reserveConversation(ctx, owner, bindingID, key, "", "", "", "{}")
}

// FreezeCreation records launch preferences before creating a canonical thread.
// A retry uses the original intent even if binding defaults changed meanwhile.
func (s *Store) FreezeCreation(ctx context.Context, owner Owner, bindingID, id string, raw json.RawMessage) (Conversation, error) {
	value, err := canonicalObject(raw, 32768)
	if err != nil {
		return Conversation{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.Conversation(ctx, owner, bindingID, id)
	if err != nil {
		return c, err
	}
	if c.Lifecycle != "active" {
		return c, ErrUnavailable
	}
	if string(c.Creation) != "{}" {
		return c, nil
	}
	if c.ThreadID != "" {
		return c, ErrConflict
	}
	if err = requireChange(s.db.ExecContext(ctx, `UPDATE conversations SET creation_json=? WHERE id=? AND creation_json='{}' AND thread_id=''`, string(value), id)); err != nil {
		return c, err
	}
	c.Creation = value
	return c, nil
}

func (s *Store) ReserveFork(ctx context.Context, owner Owner, bindingID, key, source, item, request string) (Conversation, error) {
	if source == "" || request == "" || len(request) > 128 {
		return Conversation{}, ErrInvalid
	}
	b, c, err := s.ThreadOwner(ctx, source)
	if err != nil || b.Owner != owner || b.ID != bindingID || c.Lifecycle != "active" {
		return Conversation{}, ErrUnavailable
	}
	// A window fork keeps the source persona, even after the source closes.
	creation := "{}"
	if s.bindings != nil {
		creation = string(c.Creation)
	}
	return s.reserveConversation(ctx, owner, bindingID, key, source, item, request, creation)
}

func (s *Store) reserveConversation(ctx context.Context, owner Owner, bindingID, key, source, item, request, creation string) (Conversation, error) {
	if key == "" || len(key) > 128 {
		return Conversation{}, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	b, err := s.Get(ctx, owner, bindingID)
	if err != nil {
		return Conversation{}, err
	}
	if b.Lifecycle != "active" {
		return Conversation{}, ErrUnavailable
	}
	c, err := scanConversation(s.db.QueryRowContext(ctx, `SELECT `+conversationColumns+` FROM conversations WHERE binding_id=? AND conversation_key=? AND lifecycle<>'deleted'`, bindingID, key))
	if err == nil {
		if c.Lifecycle == "deleting" {
			return Conversation{}, ErrUnavailable
		}
		if source != "" && (c.SourceThreadID != source || c.SourceItemID != item || c.ForkRequestID != request) {
			return Conversation{}, ErrConflict
		}
		return c, nil
	}
	if !errors.Is(err, ErrUnavailable) {
		return Conversation{}, err
	}
	prefix := "pfc_"
	if s.bindings != nil {
		prefix = "pft_"
	}
	id, err := newID(prefix)
	if err != nil {
		return Conversation{}, err
	}
	now := time.Now().UnixMilli()
	_, err = s.db.ExecContext(ctx, `INSERT INTO conversations(id,binding_id,conversation_key,request_key,source_thread_id,source_item_id,fork_request_id,creation_json,revision,lifecycle,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,1,'active',?,? WHERE EXISTS(SELECT 1 FROM bindings WHERE id=? AND lifecycle='active') ON CONFLICT DO NOTHING`, id, bindingID, key, "plugin_flower_"+id, source, item, request, creation, now, now, bindingID)
	if err != nil {
		return Conversation{}, err
	}
	c, err = scanConversation(s.db.QueryRowContext(ctx, `SELECT `+conversationColumns+` FROM conversations WHERE binding_id=? AND conversation_key=? AND lifecycle<>'deleted'`, bindingID, key))
	if err != nil {
		return c, err
	}
	if c.Lifecycle == "deleting" {
		return Conversation{}, ErrUnavailable
	}
	if source != "" && (c.SourceThreadID != source || c.SourceItemID != item || c.ForkRequestID != request) {
		return Conversation{}, ErrConflict
	}
	return c, nil
}
func (s *Store) Conversation(ctx context.Context, owner Owner, bindingID, id string) (Conversation, error) {
	if _, err := s.Get(ctx, owner, bindingID); err != nil {
		return Conversation{}, err
	}
	return scanConversation(s.db.QueryRowContext(ctx, `SELECT `+conversationColumns+` FROM conversations WHERE binding_id=? AND id=?`, bindingID, id))
}
func (s *Store) Conversations(ctx context.Context, owner Owner, bindingID string) ([]Conversation, error) {
	if _, err := s.Get(ctx, owner, bindingID); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+conversationColumns+` FROM conversations WHERE binding_id=? AND lifecycle<>'deleted' ORDER BY created_at,id`, bindingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Conversation{}
	for rows.Next() {
		c, err := scanConversation(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// AdmitThread is called before thread settings or live projections are
// published. A canonical thread can never be adopted by another business owner.
func (s *Store) AdmitThread(ctx context.Context, owner Owner, bindingID, id, requestKey, thread string) (Conversation, error) {
	return s.admitThread(ctx, owner, bindingID, id, requestKey, thread, false)
}

// ResolveDeletionThread records a reserved canonical identity during cleanup,
// including a crash between engine creation and metadata publication.
func (s *Store) ResolveDeletionThread(ctx context.Context, owner Owner, bindingID, id, requestKey, thread string) (Conversation, error) {
	return s.admitThread(ctx, owner, bindingID, id, requestKey, thread, true)
}

func (s *Store) admitThread(ctx context.Context, owner Owner, bindingID, id, requestKey, thread string, cleanup bool) (Conversation, error) {
	if thread == "" {
		return Conversation{}, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.Conversation(ctx, owner, bindingID, id)
	if err != nil {
		return Conversation{}, err
	}
	b, err := s.Get(ctx, owner, bindingID)
	if err != nil {
		return Conversation{}, err
	}
	if !cleanup && (b.Lifecycle != "active" || c.Lifecycle != "active") || cleanup && (c.Lifecycle != "deleting" || b.Lifecycle == "deleted") {
		return Conversation{}, ErrUnavailable
	}
	if c.RequestKey != requestKey || c.ThreadID != "" && c.ThreadID != thread {
		return Conversation{}, ErrConflict
	}
	if c.ThreadID == thread {
		return c, nil
	}
	var existing string
	if err = s.db.QueryRowContext(ctx, `SELECT id FROM conversations WHERE thread_id=?`, thread).Scan(&existing); err == nil {
		return Conversation{}, ErrConflict
	} else if !errors.Is(err, sql.ErrNoRows) {
		return Conversation{}, err
	}
	err = requireChange(s.db.ExecContext(ctx, `UPDATE conversations SET thread_id=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND lifecycle=? AND EXISTS(SELECT 1 FROM bindings WHERE id=? AND lifecycle=?)`, thread, time.Now().UnixMilli(), id, c.Revision, c.Lifecycle, bindingID, b.Lifecycle))
	if err != nil {
		return Conversation{}, err
	}
	return s.Conversation(ctx, owner, bindingID, id)
}

// ThreadOwner is an internal ownership lookup, including deletion tombstones.
// Callers must compare the returned owner before exposing any content.
func (s *Store) ThreadOwner(ctx context.Context, thread string) (Binding, Conversation, error) {
	c, err := scanConversation(s.db.QueryRowContext(ctx, `SELECT `+conversationColumns+` FROM conversations WHERE thread_id=? AND thread_id<>''`, thread))
	if errors.Is(err, ErrUnavailable) {
		return s.DeletionThreadOwner(ctx, thread)
	}
	if err != nil {
		return Binding{}, Conversation{}, err
	}
	b, err := scanBinding(s.db.QueryRowContext(ctx, `SELECT `+bindingColumns+` FROM bindings WHERE id=?`, c.BindingID))
	if err == nil && s.bindings != nil {
		b, err = s.bindings.Get(ctx, b.Owner, b.ID)
	}
	return b, c, err
}

// ManagedThreadIDs is a bounded metadata projection for root inventories. It
// includes tombstones so deletion can never expose a formerly private root.
func (s *Store) ManagedThreadIDs(ctx context.Context, ids []string) (map[string]bool, error) {
	managed := make(map[string]bool)
	for offset := 0; offset < len(ids); offset += 200 {
		batch := ids[offset:min(offset+200, len(ids))]
		args := make([]any, len(batch))
		for i, id := range batch {
			args[i] = id
		}
		rows, err := s.db.QueryContext(ctx, `SELECT thread_id FROM conversations WHERE thread_id<>'' AND thread_id IN (`+strings.TrimSuffix(strings.Repeat("?,", len(batch)), ",")+`)`, args...)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return nil, err
			}
			managed[id] = true
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
	}
	return managed, nil
}

func (s *Store) SetArchived(ctx context.Context, owner Owner, bindingID, id string, expected int64, archived bool) (Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.Conversation(ctx, owner, bindingID, id)
	if err != nil {
		return Conversation{}, err
	}
	b, err := s.Get(ctx, owner, bindingID)
	if err != nil {
		return Conversation{}, err
	}
	if b.Lifecycle != "active" || c.Lifecycle == "deleting" || c.Lifecycle == "deleted" {
		return Conversation{}, ErrUnavailable
	}
	if c.Revision != expected {
		return Conversation{}, ErrConflict
	}
	state := "active"
	if archived {
		state = "archived"
	}
	err = requireChange(s.db.ExecContext(ctx, `UPDATE conversations SET lifecycle=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND lifecycle IN ('active','archived') AND EXISTS(SELECT 1 FROM bindings WHERE id=? AND lifecycle='active')`, state, time.Now().UnixMilli(), id, expected, bindingID))
	if err != nil {
		return Conversation{}, err
	}
	return s.Conversation(ctx, owner, bindingID, id)
}

func (s *Store) BeginDeleteConversation(ctx context.Context, owner Owner, bindingID, id string, expected int64) (Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.Conversation(ctx, owner, bindingID, id)
	if err != nil {
		return c, err
	}
	if c.Lifecycle == "deleting" || c.Lifecycle == "deleted" {
		return c, nil
	}
	if c.Revision != expected {
		return c, ErrConflict
	}
	err = requireChange(s.db.ExecContext(ctx, `UPDATE conversations SET lifecycle='deleting',revision=revision+1,updated_at=? WHERE id=? AND revision=? AND lifecycle IN ('active','archived')`, time.Now().UnixMilli(), id, expected))
	if err != nil {
		return c, err
	}
	return s.Conversation(ctx, owner, bindingID, id)
}
func (s *Store) FinishDeleteConversation(ctx context.Context, owner Owner, bindingID, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.Conversation(ctx, owner, bindingID, id)
	if err != nil {
		return err
	}
	if c.Lifecycle == "deleted" {
		return nil
	}
	if c.Lifecycle != "deleting" {
		return ErrConflict
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `UPDATE transport_outbox SET value_json='{}',revision=revision+1 WHERE binding_id=? AND (thread_id=? OR (thread_id='' AND request_id=?)) AND value_json<>'{}'`, bindingID, c.ThreadID, c.Key); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM composer_files WHERE binding_id=? AND scope_id IN (SELECT scope_id FROM composer_drafts WHERE binding_id=? AND thread_id=?)`, bindingID, bindingID, c.ThreadID); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM composer_drafts WHERE binding_id=? AND thread_id=?`, bindingID, c.ThreadID); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE conversations SET lifecycle='deleted',revision=revision+1,updated_at=? WHERE id=?`, time.Now().UnixMilli(), id); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) BeginDeleteBinding(ctx context.Context, owner Owner, id string, expected int64) (Binding, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, err := s.Get(ctx, owner, id)
	if err != nil {
		return b, err
	}
	if b.Lifecycle == "deleting" || b.Lifecycle == "deleted" {
		return b, nil
	}
	if b.Revision != expected {
		return b, ErrConflict
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return b, err
	}
	defer tx.Rollback()
	now := time.Now().UnixMilli()
	if err = requireChange(tx.ExecContext(ctx, `UPDATE bindings SET lifecycle='deleting',grants_json='{}',revision=revision+1,updated_at=? WHERE id=? AND revision=? AND lifecycle IN ('active','suspended')`, now, id, expected)); err != nil {
		return b, err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE conversations SET lifecycle='deleting',revision=revision+1,updated_at=? WHERE binding_id=? AND lifecycle NOT IN ('deleted','deleting')`, now, id); err != nil {
		return b, err
	}
	if err = tx.Commit(); err != nil {
		return b, err
	}
	return s.Get(ctx, owner, id)
}
func (s *Store) FinishDeleteBinding(ctx context.Context, owner Owner, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, err := s.Get(ctx, owner, id)
	if err != nil {
		return err
	}
	if b.Lifecycle == "deleted" {
		return nil
	}
	if b.Lifecycle != "deleting" {
		return ErrConflict
	}
	var pending int
	if err = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM conversations WHERE binding_id=? AND lifecycle<>'deleted'`, id).Scan(&pending); err != nil {
		return err
	}
	if pending > 0 {
		return ErrConflict
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `DELETE FROM transport_outbox WHERE binding_id=?`, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM composer_files WHERE binding_id=?`, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM composer_drafts WHERE binding_id=?`, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM conversation_preferences WHERE binding_id=?`, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM directory_preferences WHERE binding_id=?`, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE bindings SET lifecycle='deleted',profile_json='{}',context_json='{}',grants_json='{}',revision=revision+1,updated_at=? WHERE id=?`, time.Now().UnixMilli(), id); err != nil {
		return err
	}
	return tx.Commit()
}

// PendingDeletion returns only metadata needed to resume the canonical engine's
// deletion protocol. It does not retry a tool, turn or provider request.
func (s *Store) PendingDeletion(ctx context.Context) ([]Binding, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+bindingColumns+` FROM bindings WHERE lifecycle='deleting' OR id IN (SELECT binding_id FROM conversations WHERE lifecycle='deleting') ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Binding{}
	for rows.Next() {
		b, err := scanBinding(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

func (s *Store) InstallationBindings(ctx context.Context, environment, installation string) ([]Binding, error) {
	if environment == "" || installation == "" {
		return nil, ErrInvalid
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+bindingColumns+` FROM bindings WHERE owner_env=? AND installation=? AND lifecycle<>'deleted' ORDER BY id`, environment, installation)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Binding{}
	for rows.Next() {
		b, err := scanBinding(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

func (s *Store) Suspend(ctx context.Context, owner Owner, id string, expected int64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, err := s.Get(ctx, owner, id)
	if err != nil {
		return err
	}
	if b.Lifecycle == "suspended" {
		return nil
	}
	if b.Lifecycle != "active" || b.Revision != expected {
		return ErrConflict
	}
	err = requireChange(s.db.ExecContext(ctx, `UPDATE bindings SET lifecycle='suspended',grants_json='{}',revision=revision+1,updated_at=? WHERE id=? AND revision=? AND lifecycle='active'`, time.Now().UnixMilli(), id, expected))
	return err
}
