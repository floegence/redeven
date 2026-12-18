package automation

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
	"github.com/floegence/redeven/internal/automation/worksource"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/lockfile"
	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

type Store struct {
	sourceScope   *filesystemscope.Registry
	processLock   *lockfile.Lock
	pluginMu      sync.RWMutex
	pluginPolicy  worksource.Policy
	db            *sql.DB
	workspaceRoot string
	mu            sync.Mutex
}

const editTable = `CREATE TABLE workflow_edits(workflow_id TEXT NOT NULL, request_id TEXT NOT NULL, request_hash TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(workflow_id,request_id))`

const activeRunExpression = `(json_extract(body,'$.status') NOT IN ('completed','partial','failed','canceled','skipped'))`
const activeRunPredicate = activeRunExpression + `=1`
const activeRunIndex = `CREATE INDEX runs_active ON runs(` + activeRunExpression + `) WHERE ` + activeRunPredicate
const activeRunsQuery = `SELECT owner_user,owner_env,body FROM runs WHERE ` + activeRunPredicate + ` ORDER BY rowid`

var tables = []string{
	`CREATE TABLE workflows(id TEXT PRIMARY KEY, owner_user TEXT NOT NULL, owner_env TEXT NOT NULL, request_id TEXT NOT NULL, request_hash TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(owner_user,owner_env,request_id))`,
	`CREATE TABLE publications(workflow_id TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(workflow_id,version))`,
	`CREATE TABLE grants(workflow_id TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(workflow_id,version))`,
	`CREATE TABLE runs(id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL, owner_user TEXT NOT NULL, owner_env TEXT NOT NULL, request_id TEXT NOT NULL, request_hash TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(owner_user,owner_env,request_id))`,
	`CREATE TABLE work_threads(thread_id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL, run_id TEXT NOT NULL, attempt_id TEXT NOT NULL, owner_user TEXT NOT NULL, owner_env TEXT NOT NULL, UNIQUE(workflow_id,run_id,attempt_id))`,
	editTable,
}

func Open(path string) (*Store, error) {
	return OpenWithSourceScope(path, nil)
}

func OpenWithSourceScope(path string, scope *filesystemscope.Registry) (*Store, error) {
	return OpenWorkflowStore(path, scope, nil)
}
func OpenWorkflowStore(path string, scope *filesystemscope.Registry, previous schedule.PreviousLedger) (*Store, error) {
	timerFile := filepath.Join(filepath.Dir(path), "schedules.sqlite")
	layout := append(schedule.Layout(), recordTable, queueIndex, closedRequests)
	initialize := func(tx *sql.Tx) error {
		for _, q := range layout {
			if _, err := tx.Exec(q); err != nil {
				return err
			}
		}
		return nil
	}
	if !filepath.IsAbs(path) {
		return nil, ErrInvalid
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	processLock, err := lockfile.Acquire(path + ".lock")
	if err != nil {
		return nil, err
	}
	var timerLock *lockfile.Lock
	defer func() {
		if timerLock != nil {
			_ = timerLock.Release()
		}
	}()
	transferred := false
	defer func() {
		if !transferred {
			_ = processLock.Release()
		}
	}()

	if err := checkWorkspaceRelocation(filepath.Dir(path)); err != nil {
		return nil, err
	}

	verify := func(tx *sql.Tx) error {
		var version int
		if err := tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
			return err
		}
		expected := map[string]bool{}
		for _, s := range tables {
			if s != editTable || version >= 6 {
				expected[s] = true
			}
		}
		if version >= 10 {
			for _, q := range layout {
				expected[q] = true
			}
		}
		if version >= 9 {
			expected[activeRunIndex] = true
		}
		rows, e := tx.Query(`SELECT sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name<>'__redeven_db_meta'`)
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			var sql string
			if e = rows.Scan(&sql); e != nil {
				return e
			}
			if version == 1 && sql == `CREATE TABLE grants(workflow_id TEXT PRIMARY KEY, body TEXT NOT NULL)` {
				sql = tables[2]
			}
			if !expected[sql] {
				return fmt.Errorf("%w: automation schema drift", ErrInvalid)
			}
			delete(expected, sql)
		}
		if e = rows.Err(); e != nil {
			return e
		}
		if len(expected) > 0 {
			return ErrInvalid
		}
		if version >= 8 {
			var invalid int
			if err := tx.QueryRow(`SELECT count(*) FROM workflows WHERE json_extract(body,'$.definition.format')=2 AND coalesce(json_extract(body,'$.definition.working_directory'),'')<>''`).Scan(&invalid); err != nil {
				return err
			}
			if invalid != 0 {
				return ErrInvalid
			}
		}
		if version >= 7 {
			var invalid int
			if err := tx.QueryRow("SELECT count(*) FROM workflows WHERE json_type(body,'$.definition.output_directory') IS NOT NULL").Scan(&invalid); err != nil {
				return err
			}
			if invalid != 0 {
				return fmt.Errorf("%w: physical run roots are not draft configuration", ErrInvalid)
			}
		}
		if version >= 5 {
			var invalid int
			if err := tx.QueryRow("SELECT count(*) FROM workflows WHERE json_type(body,'$.definition.nodes') IS NULL OR json_type(body,'$.definition.nodes')='null'").Scan(&invalid); err != nil {
				return err
			}
			if invalid != 0 {
				return fmt.Errorf("%w: workflow nodes must be an array", ErrInvalid)
			}
		}
		return nil
	}
	spec := sqliteutil.Spec{Kind: "redeven_automation", CurrentVersion: 10, MinimumVersion: 1, Pragmas: []string{"PRAGMA journal_mode=WAL", "PRAGMA busy_timeout=3000"}, ValidateExisting: verify, Verify: verify, Migrations: []sqliteutil.Migration{{FromVersion: 1, ToVersion: 2, Apply: func(tx *sql.Tx) error {
		for _, q := range []string{"ALTER TABLE grants RENAME TO grants_old", tables[2], "INSERT INTO grants(workflow_id,version,body) SELECT workflow_id,json_extract(body,'$.revision'),body FROM grants_old", "DROP TABLE grants_old"} {
			if _, err := tx.Exec(q); err != nil {
				return err
			}
		}
		return nil
	}}, {FromVersion: 2, ToVersion: 3, Apply: migratePublishedRevision}, {FromVersion: 3, ToVersion: 4, Apply: migrateGenericFlows}, {FromVersion: 4, ToVersion: 5, Apply: func(tx *sql.Tx) error {
		// Repair empty editable drafts produced by the format migration. Keep
		// revisions, creation request hashes, publications and runtime facts intact.
		_, err := tx.Exec("UPDATE workflows SET body=json_set(body,'$.definition.nodes',json('[]')) WHERE json_type(body,'$.definition.nodes') IS NULL OR json_type(body,'$.definition.nodes')='null'")
		return err
	}}, {FromVersion: 5, ToVersion: 6, Apply: func(tx *sql.Tx) error { _, err := tx.Exec(editTable); return err }}, {FromVersion: 6, ToVersion: 7, Apply: func(tx *sql.Tx) error {
		// Storage placement is host policy. Retain publications, admitted runs,
		// edit receipts and request hashes as historical evidence.
		_, err := tx.Exec("UPDATE workflows SET body=json_remove(body,'$.definition.output_directory') WHERE json_type(body,'$.definition.output_directory') IS NOT NULL")
		return err
	}}, {FromVersion: 7, ToVersion: 8, Apply: func(tx *sql.Tx) error {
		// Mark old directory-bearing publications for review without rewriting any
		// historical grant, snapshot, run, or idempotency receipt.
		_, err := tx.Exec(`UPDATE workflows SET body=json_set(body,'$.published_revision',0) WHERE EXISTS (SELECT 1 FROM publications p WHERE p.workflow_id=workflows.id AND p.version=json_extract(workflows.body,'$.published_version') AND json_extract(p.body,'$.definition.format')=2 AND coalesce(json_extract(p.body,'$.definition.working_directory'),'')<>'')`)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE workflows SET body=json_remove(body,'$.definition.working_directory') WHERE json_extract(body,'$.definition.format')=2`)
		return err
	}}, {FromVersion: 8, ToVersion: 9, Apply: func(tx *sql.Tx) error {
		_, err := tx.Exec(activeRunIndex)
		return err
	}}, {FromVersion: 9, ToVersion: 10, Apply: func(tx *sql.Tx) error {
		if err := initialize(tx); err != nil {
			return err
		}
		// Hold both sources until publication or rollback is complete.
		timerLock, err = lockfile.Acquire(timerFile + ".lock")
		if err != nil {
			return err
		}
		if err := schedule.Import(tx, timerFile, previous); err != nil {
			return err
		}
		if err := migratePlans(tx); err != nil {
			return err
		}
		return migrateRuns(tx)
	}}}, Initialize: func(tx *sql.Tx) error {
		if _, err := os.Stat(timerFile); !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("%w: workflow database missing for existing timer ledger", ErrInvalid)
		}
		for _, s := range tables {
			if _, e := tx.Exec(s); e != nil {
				return e
			}
		}
		if err := initialize(tx); err != nil {
			return err
		}
		_, err := tx.Exec(activeRunIndex)
		return err
	}}
	db, e := sqliteutil.Open(path, spec)
	if e != nil {
		return nil, e
	}
	directory, e := filepath.EvalSymlinks(filepath.Dir(path))
	if e != nil {
		_ = db.Close()
		return nil, e
	}
	store := &Store{db: db, processLock: processLock, workspaceRoot: filepath.Join(directory, "runs"), sourceScope: scope}
	rows, err := db.Query(`SELECT id, json_extract(body, '$.directory') FROM runs WHERE coalesce(json_extract(body, '$.directory'), '') <> ''`)
	if err == nil {
		for rows.Next() {
			var run Run
			if err = rows.Scan(&run.ID, &run.Directory); err != nil {
				break
			}
			if err = store.checkWorkspacePath(run); err != nil {
				break
			}
		}
		err = errors.Join(err, rows.Err(), rows.Close())
	}
	if err != nil {
		_ = db.Close()
		return nil, err
	}
	transferred = true
	return store, nil
}

// Recover the editable/published relationship from the retained definitions,
// without granting a changed draft or rewriting private plugin authority.
func migratePublishedRevision(tx *sql.Tx) error {
	rows, err := tx.Query("SELECT body FROM workflows")
	if err != nil {
		return err
	}
	var workflows []Workflow
	for rows.Next() {
		w, e := decodeRow[Workflow](rows)
		if e != nil {
			_ = rows.Close()
			return e
		}
		workflows = append(workflows, w)
	}
	err = rows.Err()
	if closeErr := rows.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	for _, w := range workflows {
		revision := int64(0)
		if w.PublishedVersion > 0 {
			p, e := decodeRow[Published](tx.QueryRow("SELECT body FROM publications WHERE workflow_id=? AND version=?", w.ID, w.PublishedVersion))
			if e != nil {
				return e
			}
			if jsonText(w.Definition) == jsonText(p.Definition) {
				revision = w.Revision
			}
		}
		if _, err = tx.Exec("UPDATE workflows SET body=json_set(body,'$.published_revision',?) WHERE id=?", revision, w.ID); err != nil {
			return err
		}
	}
	return nil
}
func (s *Store) Close() error { return errors.Join(s.db.Close(), s.processLock.Release()) }
func workflowInScope(workflow Workflow, owner Owner) bool {
	return workflow.ProjectID == owner.ProjectID && workflow.ProjectNamespace == owner.Namespace
}
func runInScope(run Run, owner Owner) bool {
	return run.ProjectID == owner.ProjectID && run.ProjectNamespace == owner.Namespace
}
func workflowID(owner Owner, request string) string {
	if owner.ProjectID == "" {
		return stableID("flow_", owner.User, owner.Environment, request)
	}
	return stableID("flow_", owner.User, owner.Environment, owner.Namespace, owner.ProjectID, request)
}
func runIDForOwner(owner Owner, request string) string {
	if owner.ProjectID == "" {
		return stableID("run_", owner.User, owner.Environment, request)
	}
	return stableID("run_", owner.User, owner.Environment, owner.Namespace, owner.ProjectID, request)
}
func scopedRequestID(owner Owner, request string) string {
	if owner.ProjectID == "" {
		return request
	}
	return owner.Namespace + ":" + owner.ProjectID + ":" + request
}
func stableID(prefix string, parts ...string) string {
	h := sha256.New()
	for _, p := range parts {
		_, _ = h.Write([]byte(p))
		_, _ = h.Write([]byte{0})
	}
	return prefix + hex.EncodeToString(h.Sum(nil)[:16])
}
func jsonText(v any) string { b, _ := json.Marshal(v); return string(b) }
func decodeRow[T any](row interface{ Scan(...any) error }) (T, error) {
	var v T
	var raw string
	e := row.Scan(&raw)
	if errors.Is(e, sql.ErrNoRows) {
		return v, ErrNotFound
	}
	if e != nil {
		return v, e
	}
	e = json.Unmarshal([]byte(raw), &v)
	if e == nil {
		if w, ok := any(&v).(*Workflow); ok {
			e = restoreWorkflowPrivate(raw, w)
		}
	}
	return v, e
}
func (s *Store) Get(ctx context.Context, o Owner, id string) (Workflow, error) {
	if !o.valid() {
		return Workflow{}, ErrNotFound
	}
	w, err := decodeRow[Workflow](s.db.QueryRowContext(ctx, "SELECT body FROM workflows WHERE id=? AND owner_user=? AND owner_env=?", id, o.User, o.Environment))
	if err != nil {
		return w, err
	}
	if !workflowInScope(w, o) {
		return Workflow{}, ErrNotFound
	}
	return s.withPlans(ctx, o, w)
}
func (s *Store) List(ctx context.Context, o Owner) ([]Workflow, error) {
	if !o.valid() {
		return nil, ErrNotFound
	}
	rows, e := s.db.QueryContext(ctx, "SELECT body FROM workflows WHERE owner_user=? AND owner_env=? ORDER BY id", o.User, o.Environment)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Workflow{}
	for rows.Next() {
		v, e := decodeRow[Workflow](rows)
		if e != nil {
			return nil, e
		}
		if !v.Archived && workflowInScope(v, o) {
			out = append(out, v)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		var err error
		out[i], err = s.withPlans(ctx, o, out[i])
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}
func (s *Store) Create(ctx context.Context, o Owner, request string, d Definition) (Workflow, error) {
	return s.create(ctx, o, request, d, nil, nil)
}

func (s *Store) CreateRoleWorkflow(ctx context.Context, o Owner, request string, d Definition, origin RoleOrigin) (Workflow, error) {
	if o.ProjectID == "" || !identityPattern.MatchString(request) || !identityPattern.MatchString(origin.RoleID) || origin.RoleVersion < 1 || origin.ThreadID == "" || d.Format != FlowFormat || d.check() != nil {
		return Workflow{}, ErrInvalid
	}
	key := stableID("role_", origin.RoleID, request)
	return s.create(ctx, o, key, d, nil, &origin)
}

func (s *Store) create(ctx context.Context, o Owner, request string, d Definition, plugin *PluginWork, origin *RoleOrigin) (Workflow, error) {
	if !o.valid() || !identityPattern.MatchString(request) || d.checkDraft() != nil {
		return Workflow{}, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	id := workflowID(o, request)
	storedRequest := scopedRequestID(o, request)
	if old, e := s.Get(ctx, o, id); e == nil {
		var hash string
		if err := s.db.QueryRowContext(ctx, "SELECT request_hash FROM workflows WHERE id=?", id).Scan(&hash); err != nil {
			return Workflow{}, err
		}
		if hash != stableID("", jsonText(d)) || (old.RoleOrigin == nil) != (origin == nil) || origin != nil && (*old.RoleOrigin != *origin || old.Archived) {
			return Workflow{}, ErrConflict
		}
		return old, nil
	} else if !errors.Is(e, ErrNotFound) {
		return Workflow{}, e
	}
	now := time.Now().UTC()
	w := Workflow{Plugin: plugin, RoleOrigin: origin, ID: id, Revision: 1, Definition: d.withNodeArray(), CreatedAt: now, UpdatedAt: now, ProjectID: o.ProjectID, ProjectNamespace: o.Namespace}
	_, e := s.db.ExecContext(ctx, "INSERT INTO workflows(id,owner_user,owner_env,request_id,request_hash,body) VALUES(?,?,?,?,?,?)", id, o.User, o.Environment, storedRequest, stableID("", jsonText(d)), encodeWorkflow(w))
	return w, e
}
func (s *Store) Save(ctx context.Context, o Owner, id string, revision int64, d Definition) (Workflow, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	w, e := s.Get(ctx, o, id)
	if e != nil {
		return w, e
	}
	if e = validateDraftChange(w, d); e != nil {
		return w, e
	}
	if w.Archived {
		return w, ErrConflict
	}
	if w.Revision != revision {
		return w, ErrConflict
	}
	w.Definition = d.withNodeArray()
	w.Revision++
	w.UpdatedAt = time.Now().UTC()
	_, e = s.db.ExecContext(ctx, "UPDATE workflows SET body=? WHERE id=?", encodeWorkflow(w), id)
	return w, e
}
func (s *Store) Publish(ctx context.Context, o Owner, id string, revision int64, g Grant, decisions ...map[string]PlanDecision) (Published, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	w, e := s.Get(ctx, o, id)
	if e != nil {
		return Published{}, e
	}
	if w.Archived {
		return Published{}, ErrConflict
	}
	if w.Revision != revision {
		return Published{}, ErrConflict
	}
	if e = w.Definition.check(); e != nil {
		return Published{}, e
	}
	for _, n := range w.Definition.AllNodes() {
		if (n.Kind == "agent" || n.Kind == "task" || n.Kind == "parallel") && w.Definition.Model == "" {
			return Published{}, ErrInvalid
		}
	}
	if !g.Authority.Read || !g.Authority.Write || !g.Authority.Execute || g.Authority.Namespace == "" || g.Authority.App == "" {
		return Published{}, ErrUnauthorized
	}
	if err := s.validatePluginPublication(w, g); err != nil {
		return Published{}, err
	}
	g.ExportIdentity = ""
	if g.ExportDirectory != "" {
		if w.Plugin != nil || w.Definition.Format != FlowFormat {
			return Published{}, ErrUnauthorized
		}
		dest, err := s.openExport(g.ExportDirectory)
		if err != nil {
			return Published{}, err
		}
		g.ExportDirectory = dest.Name()
		g.ExportIdentity, err = exportIdentity(dest)
		dest.Close()
		if err != nil {
			return Published{}, err
		}
	}
	if len(g.Tools) > 128 {
		return Published{}, ErrInvalid
	}
	seen := map[string]bool{}
	for _, tool := range g.Tools {
		if !identityPattern.MatchString(tool) || seen[tool] {
			return Published{}, ErrInvalid
		}
		seen[tool] = true
	}
	if !g.ExpiresAt.After(time.Now()) || g.ExpiresAt.After(time.Now().Add(366*24*time.Hour)) || g.Model != w.Definition.Model || w.Definition.Format != FlowFormat && g.WorkingDirectory != w.Definition.WorkingDirectory {
		return Published{}, ErrInvalid
	}
	if w.Definition.Format == FlowFormat {
		w.Definition.WorkingDirectory, g.WorkingDirectory = "", ""
		if err := s.captureReferences(ctx, &w.Definition); err != nil {
			return Published{}, err
		}
	}
	w.PublishedVersion++
	w.Revision++
	w.PublishedRevision = w.Revision
	w.UpdatedAt = time.Now().UTC()
	p := Published{WorkflowID: w.ID, Version: w.PublishedVersion, Definition: w.Definition, PublishedAt: w.UpdatedAt, ProjectID: w.ProjectID, ProjectNamespace: w.ProjectNamespace}
	g.Revision = w.PublishedVersion
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return p, e
	}
	defer func() { _ = tx.Rollback() }()
	var review map[string]PlanDecision
	if len(decisions) > 0 {
		review = decisions[0]
	}
	if e = pausePlans(tx, w, review, true); e != nil {
		return Published{}, e
	}
	for _, q := range []struct {
		sql  string
		args []any
	}{{"INSERT INTO publications(workflow_id,version,body) VALUES(?,?,?)", []any{id, p.Version, jsonText(p)}}, {"UPDATE workflows SET body=? WHERE id=?", []any{encodeWorkflow(w), id}}, {"INSERT INTO grants(workflow_id,version,body) VALUES(?,?,?)", []any{id, p.Version, jsonText(g)}}} {
		if _, e = tx.ExecContext(ctx, q.sql, q.args...); e != nil {
			return p, e
		}
	}
	return p, tx.Commit()
}
func (s *Store) Publication(ctx context.Context, o Owner, id string, v int64) (Published, error) {
	if _, e := s.Get(ctx, o, id); e != nil {
		return Published{}, e
	}
	p, err := decodeRow[Published](s.db.QueryRowContext(ctx, "SELECT body FROM publications WHERE workflow_id=? AND version=?", id, v))
	if err != nil || p.ProjectID != o.ProjectID || p.ProjectNamespace != o.Namespace {
		return Published{}, ErrNotFound
	}
	return p, nil
}
func (s *Store) Grant(ctx context.Context, o Owner, id string) (Grant, error) {
	if _, e := s.Get(ctx, o, id); e != nil {
		return Grant{}, e
	}
	return decodeRow[Grant](s.db.QueryRowContext(ctx, "SELECT body FROM grants WHERE workflow_id=? ORDER BY version DESC LIMIT 1", id))
}
func (s *Store) GrantVersion(ctx context.Context, o Owner, id string, version int64) (Grant, error) {
	if _, err := s.Get(ctx, o, id); err != nil {
		return Grant{}, err
	}
	return decodeRow[Grant](s.db.QueryRowContext(ctx, "SELECT body FROM grants WHERE workflow_id=? AND version=?", id, version))
}
func (s *Store) Revoke(ctx context.Context, o Owner, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	w, err := s.Get(ctx, o, id)
	if err != nil {
		return err
	}
	_, err = s.stopFuture(ctx, w, true)
	return err
}

type Contribution struct {
	Origin      []SourceStep    `json:"origin,omitempty"`
	BodyBytes   int             `json:"body_bytes,omitempty"`
	Target      string          `json:"target,omitempty"`
	WithdrawnAt int64           `json:"withdrawn_at,omitempty"`
	ID          string          `json:"id"`
	Kind        string          `json:"kind"`
	NodeID      string          `json:"node_id,omitempty"`
	AttemptID   string          `json:"attempt_id,omitempty"`
	Text        string          `json:"text"`
	Data        json.RawMessage `json:"data,omitempty"`
	Basis       int64           `json:"basis"`
	Revision    int64           `json:"revision"`
	Supersedes  string          `json:"supersedes,omitempty"`
	CreatedAt   time.Time       `json:"created_at"`
	Invalidated bool            `json:"invalidated,omitempty"`
}
type Attempt struct {
	EvidenceRevisions           []int64           `json:"evidence_revisions,omitempty"`
	ResultBytes                 int               `json:"result_bytes,omitempty"`
	Stale                       bool              `json:"stale,omitempty"`
	Effects                     []FixedInvocation `json:"effects,omitempty"`
	HistoricalEffectsUnverified bool              `json:"historical_effects_unverified,omitempty"`
	FixedInvocation             *FixedInvocation  `json:"fixed_invocation,omitempty"`
	Directory                   string            `json:"directory,omitempty"`
	Children                    []string          `json:"children,omitempty"`
	Iteration                   int               `json:"iteration,omitempty"`
	WakeAt                      time.Time         `json:"wake_at,omitempty"`
	Invalidated                 bool              `json:"invalidated,omitempty"`
	ID                          string            `json:"id"`
	NodeID                      string            `json:"node_id"`
	Item                        *Item             `json:"item,omitempty"`
	Number                      int               `json:"number"`
	ThreadID                    string            `json:"thread_id,omitempty"`
	RequestID                   string            `json:"request_id"`
	State                       string            `json:"state"`
	Result                      json.RawMessage   `json:"result,omitempty"`
	Error                       string            `json:"error,omitempty"`
	ContextRevision             int64             `json:"context_revision"`
	StartedAt                   time.Time         `json:"started_at"`
	FinishedAt                  time.Time         `json:"finished_at,omitempty"`
}
type Artifact struct {
	Invalidated     bool      `json:"invalidated,omitempty"`
	ID              string    `json:"id"`
	NodeID          string    `json:"node_id"`
	MediaType       string    `json:"media_type"`
	Content         string    `json:"content"`
	Digest          string    `json:"digest"`
	ContextRevision int64     `json:"context_revision"`
	CreatedAt       time.Time `json:"created_at"`
}

// RetryRequest is retained verbatim so a lost response can be reconciled without
// starting another attempt. Revision pins the run the user reviewed.
type RetryRequest struct {
	ID          string `json:"id"`
	Revision    int64  `json:"revision"`
	Instruction string `json:"instruction"`
}
type Run struct {
	Unresolved        bool            `json:"unresolved,omitempty"`
	Capacity          int             `json:"capacity,omitempty"`
	QueueOrder        int64           `json:"queue_order,omitempty"`
	ExportDigest      string          `json:"export_digest,omitempty"`
	ExportState       string          `json:"export_state,omitempty"`
	Retries           []RetryRequest  `json:"retries,omitempty"`
	Error             string          `json:"error,omitempty"`
	Directory         string          `json:"directory,omitempty"`
	PreviousDirectory string          `json:"previous_directory,omitempty"`
	PreviousRunRoots  []string        `json:"previous_managed_directories,omitempty"`
	WorkspaceReady    bool            `json:"workspace_ready,omitempty"`
	Execution         []Node          `json:"execution,omitempty"`
	Input             json.RawMessage `json:"input,omitempty"`
	Source            string          `json:"source,omitempty"`
	Entry             string          `json:"entry,omitempty"`
	ReceivedAt        time.Time       `json:"received_at,omitempty"`
	ID                string          `json:"id"`
	WorkflowID        string          `json:"workflow_id"`
	DefinitionVersion int64           `json:"definition_version"`
	Definition        Definition      `json:"definition"`
	Revision          int64           `json:"revision"`
	ContextRevision   int64           `json:"context_revision"`
	Status            string          `json:"status"`
	DeadlineAt        time.Time       `json:"deadline_at"`
	Purpose           string          `json:"purpose"`
	TriggerID         string          `json:"trigger_id"`
	ScheduledAt       time.Time       `json:"scheduled_at"`
	CreatedAt         time.Time       `json:"created_at"`
	FinishedAt        time.Time       `json:"finished_at,omitempty"`
	Attempts          []Attempt       `json:"attempts"`
	Contributions     []Contribution  `json:"contributions"`
	Artifacts         []Artifact      `json:"artifacts"`
	CancelRequested   bool            `json:"cancel_requested"`
	ProjectID         string          `json:"project_id,omitempty"`
	ProjectNamespace  string          `json:"project_namespace,omitempty"`
}

func (s *Store) CreateRun(ctx context.Context, o Owner, id, request string, version int64, purpose string, at time.Time) (Run, error) {
	return s.CreateRunWithInput(ctx, o, id, request, version, purpose, at, "", json.RawMessage(`{}`))
}

// CreateRunWithInput manually runs a published entry with explicit input.
func (s *Store) CreateRunWithInput(ctx context.Context, o Owner, id, request string, version int64, purpose string, at time.Time, entry string, input json.RawMessage) (Run, error) {
	p, err := s.Publication(ctx, o, id, version)
	if err != nil {
		return Run{}, err
	}
	if len(input) == 0 {
		input = json.RawMessage(`{}`)
	}
	if p.Definition.Format == FlowFormat {
		entries := []string{}
		for _, n := range p.Definition.Nodes {
			if n.Kind == "trigger" {
				entries = append(entries, n.ID)
			}
		}
		if entry == "" && len(entries) == 1 {
			entry = entries[0]
		}
		if entry != "" && !contains(entries, entry) || entry == "" && len(entries) > 1 {
			return Run{}, ErrInvalid
		}
	} else if entry != "" || string(input) != "{}" {
		return Run{}, ErrInvalid
	}
	return s.createRun(ctx, o, id, request, version, purpose, at, entry, "manual", input)
}
func normalizeRunInput(input json.RawMessage) (json.RawMessage, error) {
	if len(input) == 0 {
		input = json.RawMessage(`{}`)
	}
	if len(input) > 65536 || !json.Valid(input) {
		return nil, ErrInvalid
	}
	decoder := json.NewDecoder(bytes.NewReader(input))
	decoder.UseNumber()
	var value any
	if err := decoder.Decode(&value); err != nil {
		return nil, ErrInvalid
	}
	return json.Marshal(value)
}
func (s *Store) createRun(ctx context.Context, o Owner, id, request string, version int64, purpose string, at time.Time, entry, source string, input json.RawMessage) (Run, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	w, e := s.Get(ctx, o, id)
	if e != nil {
		return Run{}, e
	}
	p, e := s.Publication(ctx, o, id, version)
	if e != nil {
		return Run{}, e
	}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return Run{}, e
	}
	defer tx.Rollback()
	r, e := s.admit(ctx, tx, o, w, p, request, purpose, at, entry, source, input, nil)
	if e != nil {
		return Run{}, e
	}
	return r, tx.Commit()
}
func (s *Store) admit(ctx context.Context, tx *sql.Tx, o Owner, w Workflow, p Published, request, purpose string, at time.Time, entry, source string, input json.RawMessage, legacy *Trigger) (Run, error) {
	id, version := w.ID, p.Version
	input, e := normalizeRunInput(input)
	if e != nil {
		return Run{}, e
	}
	if !identityPattern.MatchString(request) || (purpose != "test" && purpose != "live") || at.IsZero() {
		return Run{}, ErrInvalid
	}
	if p.Definition.Format == FlowFormat && ValidateOutput(p.Definition.InputSchema, input) != nil {
		return Run{}, ErrInvalid
	}
	hash := stableID("", id, fmt.Sprint(version), purpose, at.UTC().Format(time.RFC3339Nano))
	if entry != "" || source != "manual" || string(input) != "{}" {
		hash = stableID("", hash, entry, source, string(input))
	}
	runID := runIDForOwner(o, request)
	var raw, priorHash string
	e = tx.QueryRowContext(ctx, "SELECT body,request_hash FROM runs WHERE id=? AND owner_user=? AND owner_env=?", runID, o.User, o.Environment).Scan(&raw, &priorHash)
	if e == nil {
		if hash != priorHash {
			return Run{}, ErrConflict
		}
		return readRun(ctx, tx, o, runID, nil)
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return Run{}, e
	}
	if source == "manual" {
		var closed bool
		if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM closed_requests WHERE id=?)", runID).Scan(&closed); e != nil {
			return Run{}, e
		}
		if closed {
			return Run{}, ErrConflict
		}
	}
	if p.Definition.Format == FlowFormat && p.Definition.WorkingDirectory != "" {
		return Run{}, fmt.Errorf("review input sources and republish this workflow before running: %w", ErrConflict)
	}
	if w.Archived {
		return Run{}, ErrConflict
	}
	if w.Plugin != nil {
		var count int
		if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM runs WHERE workflow_id=?", id).Scan(&count); e != nil {
			return Run{}, e
		}
		if count != 0 {
			return Run{}, ErrConflict
		}
	}
	admitted, admissionErr := triggerAdmission(ctx, tx, w, p, entry, source, legacy)
	if admissionErr != nil {
		return Run{}, admissionErr
	}
	r := Run{ID: runID, ProjectID: o.ProjectID, ProjectNamespace: o.Namespace, WorkflowID: id, Entry: entry, DefinitionVersion: version, Definition: p.Definition, Revision: 1, ContextRevision: 1, Status: admitted, Purpose: purpose, TriggerID: request, ScheduledAt: at, CreatedAt: time.Now().UTC(), DeadlineAt: time.Now().UTC().Add(time.Duration(p.Definition.TimeoutSeconds) * time.Second), Attempts: []Attempt{}, Contributions: []Contribution{}, Artifacts: []Artifact{}}
	if legacy != nil {
		r.Capacity = legacy.Capacity
	}
	if err := assignSlot(ctx, tx, &r, admitted); err != nil {
		return Run{}, err
	}
	r.Directory = filepath.Join(s.workspaceRoot, id, r.CreatedAt.Format("2006-01-02_150405")+"_"+runID)
	if p.Definition.Format == FlowFormat || source != "manual" {
		r.Source = source
	}
	if p.Definition.Format == FlowFormat {
		r.Execution = append([]Node(nil), p.Definition.Nodes...)
		r.Input = input
		r.ReceivedAt = r.CreatedAt
	}
	var err error
	if err = insertRun(ctx, tx, o, r, hash); err != nil {
		return Run{}, err
	}
	return r, nil
}
func insertRun(ctx context.Context, tx *sql.Tx, o Owner, r Run, hash string) error {
	body, parts := splitRun(r)
	if _, err := tx.ExecContext(ctx, "INSERT INTO runs(id,workflow_id,owner_user,owner_env,request_id,request_hash,body) VALUES(?,?,?,?,?,?,?)", r.ID, r.WorkflowID, o.User, o.Environment, scopedRequestID(o, r.TriggerID), hash, body); err != nil {
		return err
	}
	return writeRecords(ctx, tx, r.ID, nil, parts)
}
func (s *Store) Run(ctx context.Context, o Owner, id string) (Run, error) {
	return s.loadRun(ctx, o, id, nil)
}
func (s *Store) loadRun(ctx context.Context, o Owner, id string, original records) (Run, error) {
	if !o.valid() {
		return Run{}, ErrNotFound
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Run{}, err
	}
	defer tx.Rollback()
	return readRun(ctx, tx, o, id, original)
}
func (s *Store) Runs(ctx context.Context, o Owner, id string) ([]Run, error) {
	if _, e := s.Get(ctx, o, id); e != nil {
		return nil, e
	}
	rows, e := s.db.QueryContext(ctx, "SELECT body FROM runs WHERE workflow_id=? AND owner_user=? AND owner_env=? ORDER BY rowid DESC LIMIT 100", id, o.User, o.Environment)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Run{}
	for rows.Next() {
		v, e := decodeRow[Run](rows)
		if e != nil {
			return nil, e
		}
		out = append(out, v)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		v, err := s.Run(ctx, o, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i] = v
	}
	return out, nil
}
func (s *Store) UpdateRun(ctx context.Context, o Owner, id string, change func(*Run) error) (Run, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	original := records{}
	r, err := s.loadRun(ctx, o, id, original)
	if err != nil {
		return r, err
	}
	return s.updateRecords(ctx, r, original, change)
}

// Bound new evidence independently of the space needed to finish or cancel.
// Count each result once and include superseded revisions and prior attempts.
const maxEvidenceBytes = 128 << 20

func (r Run) evidenceRoom() (remaining, entries int) {
	remaining = maxEvidenceBytes - len(r.Input)
	for i := range r.Attempts {
		remaining -= len(r.Attempts[i].Result)
	}
	for i := range r.Contributions {
		c := &r.Contributions[i]
		if c.Kind != "result" {
			entries++
			remaining -= len(c.Data) + len(c.Text)
		}
	}
	return remaining, entries
}
func (r Run) acceptsContribution(size int) bool {
	room, entries := r.evidenceRoom()
	return entries < 2000 && room >= size
}
func (s *Store) Contribute(ctx context.Context, o Owner, id string, c Contribution, revision ...int64) (Run, error) {
	if (c.Kind != "finding" && c.Kind != "requirement" && c.Kind != "decision") || !identityPattern.MatchString(c.ID) || len(c.Text) > 16000 || len(c.Data) > 65536 || (len(c.Data) > 0 && !json.Valid(c.Data)) {
		return Run{}, ErrInvalid
	}
	return s.UpdateRun(ctx, o, id, func(r *Run) error {
		for _, old := range r.Contributions {
			if old.ID == c.ID {
				if old.Target == c.Target && old.Text == c.Text && string(old.Data) == string(c.Data) && old.AttemptID == c.AttemptID && old.NodeID == c.NodeID && old.Kind == c.Kind && old.Basis == c.Basis && old.Supersedes == c.Supersedes {
					return nil
				}
				return ErrConflict
			}
		}
		if len(revision) != 0 && r.Revision != revision[0] {
			return ErrConflict
		}
		if r.CancelRequested || r.ExportState != "" || (r.Status != "queued" && !r.DeadlineAt.After(time.Now())) {
			return ErrConflict
		}
		g, err := s.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
		if err != nil || !g.Enabled || !g.ExpiresAt.After(time.Now()) {
			return ErrUnauthorized
		}
		if terminal(r.Status) || c.Basis < 1 || c.Basis > r.ContextRevision || (c.Kind != "finding" && c.Kind != "requirement" && c.Kind != "decision") {
			return ErrInvalid
		}
		if c.AttemptID != "" {
			found := false
			for _, a := range r.Attempts {
				if a.ID == c.AttemptID && a.NodeID == c.NodeID && a.State == "submitted" && !a.Stale && !a.Invalidated {
					found = true
				}
			}
			if !found {
				return ErrConflict
			}
		} else if c.NodeID != "" {
			return ErrInvalid
		}
		if c.Supersedes != "" {
			found := false
			for i := range r.Contributions {
				old := &r.Contributions[i]
				if old.ID == c.Supersedes && !old.Invalidated && old.Kind == c.Kind && old.Target == c.Target && old.AttemptID == c.AttemptID {
					found = true
					old.Invalidated = true
					old.WithdrawnAt = r.ContextRevision + 1
				}
			}
			if !found {
				return ErrInvalid
			}
		}

		if !r.acceptsContribution(len(c.Data) + len(c.Text)) {
			return ErrInvalid
		}
		if c.Target != "" {
			if _, ok := r.Node(c.Target); !ok || c.Kind != "requirement" || c.AttemptID != "" {
				return ErrInvalid
			}
		}
		if c.Kind == "requirement" {
			if r.CancelRequested || r.ExportState != "" || c.Basis != r.ContextRevision {
				return ErrConflict
			}
			c.Revision = r.ContextRevision + 1
			r.invalidateResults(c)
		}
		c.CreatedAt = time.Now().UTC()
		r.ContextRevision++
		c.Revision = r.ContextRevision
		r.Contributions = append(r.Contributions, c)
		return nil
	})
}
func (s *Store) BindThread(ctx context.Context, o Owner, workflow, run, attempt, thread string) error {
	if _, e := s.Get(ctx, o, workflow); e != nil {
		return e
	}
	if run != "" {
		current, err := s.Run(ctx, o, run)
		if err != nil {
			return err
		}
		if current.WorkflowID != workflow {
			return ErrNotFound
		}
		found := false
		for _, a := range current.Attempts {
			if a.ID == attempt {
				found = true
			}
		}
		if !found {
			return ErrNotFound
		}
	} else if attempt != "" {
		return ErrInvalid
	}
	if thread == "" {
		return ErrInvalid
	}
	_, e := s.db.ExecContext(ctx, "INSERT INTO work_threads(thread_id,workflow_id,run_id,attempt_id,owner_user,owner_env) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING", thread, workflow, run, attempt, o.User, o.Environment)
	if e != nil {
		return e
	}
	var actual string
	e = s.db.QueryRowContext(ctx, "SELECT thread_id FROM work_threads WHERE workflow_id=? AND run_id=? AND attempt_id=? AND owner_user=? AND owner_env=?", workflow, run, attempt, o.User, o.Environment).Scan(&actual)
	if e != nil || actual != thread {
		return ErrConflict
	}
	return nil
}

type ThreadBinding struct {
	WorkflowID string
	RunID      string
	AttemptID  string
}

func (s *Store) ForThread(ctx context.Context, o Owner, thread string) (ThreadBinding, error) {
	var b ThreadBinding
	if !o.valid() {
		return b, ErrNotFound
	}
	e := s.db.QueryRowContext(ctx, `SELECT wt.workflow_id,wt.run_id,wt.attempt_id FROM work_threads wt JOIN workflows w ON w.id=wt.workflow_id WHERE wt.thread_id=? AND wt.owner_user=? AND wt.owner_env=? AND coalesce(json_extract(w.body,'$.project_id'),'')=? AND coalesce(json_extract(w.body,'$.project_namespace'),'')=?`, thread, o.User, o.Environment, o.ProjectID, o.Namespace).Scan(&b.WorkflowID, &b.RunID, &b.AttemptID)
	if errors.Is(e, sql.ErrNoRows) {
		e = ErrNotFound
	}
	return b, e
}

func (s *Store) AnyThread(ctx context.Context, thread string) (Owner, ThreadBinding, error) {
	var o Owner
	var b ThreadBinding
	var raw string
	e := s.db.QueryRowContext(ctx, `SELECT wt.owner_user,wt.owner_env,wt.workflow_id,wt.run_id,wt.attempt_id,w.body FROM work_threads wt JOIN workflows w ON w.id=wt.workflow_id WHERE wt.thread_id=?`, thread).Scan(&o.User, &o.Environment, &b.WorkflowID, &b.RunID, &b.AttemptID, &raw)
	if e == nil {
		var workflow Workflow
		e = json.Unmarshal([]byte(raw), &workflow)
		o.ProjectID, o.Namespace = workflow.ProjectID, workflow.ProjectNamespace
	}
	if errors.Is(e, sql.ErrNoRows) {
		e = ErrNotFound
	}
	return o, b, e
}

func (s *Store) ThreadAssignments(ctx context.Context, o Owner, threadIDs []string) (map[string]ThreadBinding, error) {
	if !o.valid() || o.ProjectID == "" || len(threadIDs) > 250 {
		return nil, ErrInvalid
	}
	ids := make([]string, 0, len(threadIDs))
	seen := make(map[string]struct{}, len(threadIDs))
	for _, id := range threadIDs {
		id = strings.TrimSpace(id)
		if id == "" || len(id) > 256 {
			return nil, ErrInvalid
		}
		if _, exists := seen[id]; exists {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	assignments := make(map[string]ThreadBinding, len(ids))
	if len(ids) == 0 {
		return assignments, nil
	}
	placeholders := make([]string, len(ids))
	args := []any{o.User, o.Environment, o.ProjectID, o.Namespace}
	for index, id := range ids {
		placeholders[index] = "?"
		args = append(args, id)
	}
	rows, err := s.db.QueryContext(ctx, `SELECT wt.thread_id,wt.workflow_id,wt.run_id,wt.attempt_id FROM work_threads wt JOIN workflows w ON w.id=wt.workflow_id WHERE wt.owner_user=? AND wt.owner_env=? AND coalesce(json_extract(w.body,'$.project_id'),'')=? AND coalesce(json_extract(w.body,'$.project_namespace'),'')=? AND wt.thread_id IN (`+strings.Join(placeholders, ",")+")", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var threadID string
		var binding ThreadBinding
		if err := rows.Scan(&threadID, &binding.WorkflowID, &binding.RunID, &binding.AttemptID); err != nil {
			return nil, err
		}
		assignments[threadID] = binding
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return assignments, nil
}

func (s *Store) ThreadForWork(ctx context.Context, o Owner, workflow, run, attempt string) (string, error) {
	var thread string
	if _, err := s.Get(ctx, o, workflow); err != nil {
		return "", err
	}
	e := s.db.QueryRowContext(ctx, "SELECT thread_id FROM work_threads WHERE owner_user=? AND owner_env=? AND workflow_id=? AND run_id=? AND attempt_id=?", o.User, o.Environment, workflow, run, attempt).Scan(&thread)
	if errors.Is(e, sql.ErrNoRows) {
		e = ErrNotFound
	}
	return thread, e
}

// ActiveRuns enumerates durable product work without inferring execution outcomes.
func (s *Store) ActiveRuns(ctx context.Context) ([]OwnedRun, error) {
	rows, err := s.db.QueryContext(ctx, activeRunsQuery)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []OwnedRun{}
	for rows.Next() {
		var item OwnedRun
		var raw string
		if err := rows.Scan(&item.Owner.User, &item.Owner.Environment, &raw); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(raw), &item.Run); err != nil {
			return nil, err
		}
		item.Owner.ProjectID = item.Run.ProjectID
		item.Owner.Namespace = item.Run.ProjectNamespace
		if !terminal(item.Run.Status) {
			out = append(out, item)
		}
	}
	return out, rows.Err()
}

type OwnedRun struct {
	Owner Owner
	Run   Run
}

func (s *Store) RequestCancel(ctx context.Context, o Owner, id string) (Run, error) {
	return s.UpdateRun(ctx, o, id, func(r *Run) error {
		if terminal(r.Status) {
			return ErrConflict
		}
		r.CancelRequested = true
		r.Status = "canceling"
		return nil
	})
}

func (s *Store) ThreadForAttempt(ctx context.Context, o Owner, attempt string) (string, error) {
	var thread string
	err := s.db.QueryRowContext(ctx, `SELECT wt.thread_id FROM work_threads wt JOIN workflows w ON w.id=wt.workflow_id WHERE wt.owner_user=? AND wt.owner_env=? AND wt.attempt_id=? AND coalesce(json_extract(w.body,'$.project_id'),'')=? AND coalesce(json_extract(w.body,'$.project_namespace'),'')=?`, o.User, o.Environment, attempt, o.ProjectID, o.Namespace).Scan(&thread)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return thread, err
}

// Archive removes future authoring and admission while retaining all history.
func (s *Store) Archive(ctx context.Context, o Owner, id string, revision int64) (Workflow, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	w, err := s.Get(ctx, o, id)
	if err != nil {
		return w, err
	}
	if w.Archived && w.Revision == revision+1 {
		return w, nil
	}
	if w.Revision != revision {
		return w, ErrConflict
	}
	return s.stopFuture(ctx, w, false)
}

// RunSummary keeps polling independent from retained report and context bytes.
type HistoryUsage struct {
	Input        int64 `json:"input,string"`
	Read         int64 `json:"read,string"`
	Partial      bool  `json:"partial,omitempty"`
	CachePartial bool  `json:"cache_partial,omitempty"`
}
type RunSummary struct {
	Source            string        `json:"source,omitempty"`
	Usage             *HistoryUsage `json:"usage,omitempty"`
	WorkflowID        string        `json:"workflow_id,omitempty"`
	WorkflowTitle     string        `json:"workflow_title,omitempty"`
	ProjectID         string        `json:"project_id,omitempty"`
	ID                string        `json:"id"`
	Status            string        `json:"status"`
	DefinitionVersion int64         `json:"definition_version"`
	Revision          int64         `json:"revision"`
	ScheduledAt       time.Time     `json:"scheduled_at"`
}

type RunHistory struct {
	Items      []RunSummary `json:"items"`
	NextCursor string       `json:"next_cursor,omitempty"`
}

// RunSummaries pages by immutable insertion order. New runs cannot shift older pages.
func (s *Store) RunSummaries(ctx context.Context, o Owner, id, before string) (RunHistory, error) {
	if _, err := s.Get(ctx, o, id); err != nil {
		return RunHistory{Items: []RunSummary{}}, err
	}
	return s.runSummaries(ctx, o, id, before, "", "")
}

// AllRunSummaries includes retained runs of archived workflows. Titles come from
// the immutable execution definition, never a subsequently renamed draft.
func (s *Store) AllRunSummaries(ctx context.Context, o Owner, before, status, search string) (RunHistory, error) {
	switch status {
	case "", "active", "ready", "queued", "running", "review", "blocked", "canceling", "completed", "partial", "failed", "canceled", "skipped":
	default:
		return RunHistory{Items: []RunSummary{}}, ErrInvalid
	}
	if len(search) > 512 {
		return RunHistory{Items: []RunSummary{}}, ErrInvalid
	}
	return s.runSummaries(ctx, o, "", before, status, strings.TrimSpace(search))
}

func (s *Store) runSummaries(ctx context.Context, o Owner, id, before, status, search string) (RunHistory, error) {
	page := RunHistory{Items: []RunSummary{}}
	if !o.valid() {
		return page, ErrNotFound
	}
	where := "owner_user=? AND owner_env=? AND coalesce(json_extract(body,'$.project_id'),'')=? AND coalesce(json_extract(body,'$.project_namespace'),'')=?"
	args := []any{o.User, o.Environment, o.ProjectID, o.Namespace}
	if id != "" {
		where += " AND workflow_id=?"
		args = append(args, id)
	}
	var cursor int64
	if before != "" {
		cursorArgs := append(append([]any{}, args...), before)
		err := s.db.QueryRowContext(ctx, "SELECT rowid FROM runs WHERE "+where+" AND id=?", cursorArgs...).Scan(&cursor)
		if errors.Is(err, sql.ErrNoRows) {
			return page, ErrInvalid
		}
		if err != nil {
			return page, err
		}
	}
	if status == "active" {
		where += " AND json_extract(body,'$.status') NOT IN ('completed','partial','failed','canceled','skipped')"
	} else if status != "" {
		where += " AND json_extract(body,'$.status')=?"
		args = append(args, status)
	}
	if search != "" {
		where += " AND (instr(lower(json_extract(body,'$.definition.title')),lower(?))>0 OR instr(lower(id),lower(?))>0)"
		args = append(args, search, search)
	}
	query := `SELECT json_object('id',id,'workflow_id',workflow_id,'source',json_extract(body,'$.source'),'workflow_title',json_extract(body,'$.definition.title'),'project_id',coalesce(json_extract(body,'$.project_id'),''),'status',json_extract(body,'$.status'),'definition_version',json_extract(body,'$.definition_version'),'revision',json_extract(body,'$.revision'),'scheduled_at',json_extract(body,'$.scheduled_at')) FROM runs WHERE ` + where
	if before != "" {
		query += " AND rowid<?"
		args = append(args, cursor)
	}
	rows, err := s.db.QueryContext(ctx, query+" ORDER BY rowid DESC LIMIT 51", args...)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	for rows.Next() {
		v, err := decodeRow[RunSummary](rows)
		if err != nil {
			return page, err
		}
		if len(page.Items) == 50 {
			page.NextCursor = page.Items[49].ID
			break
		}
		page.Items = append(page.Items, v)
	}
	return page, rows.Err()
}

// WorkflowOverview projects current execution facts without persisting duplicate state.
// Activity prefers an unfinished run over a newer completed run.
type RoleWorkflowSummary struct {
	ID        string `json:"id"`
	RoleID    string `json:"role_id"`
	Title     string `json:"title"`
	Published bool   `json:"published"`
}

func (s *Store) ListRoleWorkflows(ctx context.Context, o Owner) ([]RoleWorkflowSummary, error) {
	if !o.valid() || o.ProjectID == "" {
		return nil, ErrNotFound
	}
	rows, err := s.db.QueryContext(ctx, `SELECT id, json_extract(body,'$.role_origin.role_id'), json_extract(body,'$.definition.title'),
          json_extract(body,'$.published_revision')=json_extract(body,'$.revision')
        FROM workflows WHERE owner_user=? AND owner_env=? AND json_extract(body,'$.project_id')=? AND json_extract(body,'$.project_namespace')=?
          AND json_extract(body,'$.archived')=0 AND json_extract(body,'$.role_origin.role_id') IS NOT NULL
        ORDER BY json_extract(body,'$.updated_at') DESC, id`, o.User, o.Environment, o.ProjectID, o.Namespace)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []RoleWorkflowSummary{}
	for rows.Next() {
		var item RoleWorkflowSummary
		if err := rows.Scan(&item.ID, &item.RoleID, &item.Title, &item.Published); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

type WorkflowOverview struct {
	Workflow
	Activity   *RunSummary `json:"activity,omitempty"`
	ActiveRuns int         `json:"active_runs"`
}

func (s *Store) ListOverview(ctx context.Context, o Owner) ([]WorkflowOverview, error) {
	if !o.valid() {
		return nil, ErrNotFound
	}
	rows, err := s.db.QueryContext(ctx, `WITH activity AS (
        SELECT workflow_id,
          json_object('id',id,'status',json_extract(body,'$.status'),'definition_version',json_extract(body,'$.definition_version'),'revision',json_extract(body,'$.revision'),'scheduled_at',json_extract(body,'$.scheduled_at')) AS summary,
          sum(json_extract(body,'$.status') NOT IN ('completed','partial','failed','canceled','skipped')) OVER (PARTITION BY workflow_id) AS active_runs,
          row_number() OVER (PARTITION BY workflow_id ORDER BY (json_extract(body,'$.status') NOT IN ('completed','partial','failed','canceled','skipped')) DESC, rowid DESC) AS rank
        FROM runs WHERE owner_user=? AND owner_env=? AND coalesce(json_extract(body,'$.project_id'),'')=? AND coalesce(json_extract(body,'$.project_namespace'),'')=?
      )
      SELECT w.body, a.summary, coalesce(a.active_runs,0)
      FROM workflows w LEFT JOIN activity a ON a.workflow_id=w.id AND a.rank=1
      WHERE w.owner_user=? AND w.owner_env=? AND coalesce(json_extract(w.body,'$.project_id'),'')=? AND coalesce(json_extract(w.body,'$.project_namespace'),'')=? AND json_extract(w.body,'$.archived')=0
      ORDER BY json_extract(w.body,'$.updated_at') DESC, w.id`, o.User, o.Environment, o.ProjectID, o.Namespace, o.User, o.Environment, o.ProjectID, o.Namespace)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []WorkflowOverview{}
	for rows.Next() {
		var raw string
		var activity sql.NullString
		var item WorkflowOverview
		if err := rows.Scan(&raw, &activity, &item.ActiveRuns); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(raw), &item.Workflow); err != nil {
			return nil, err
		}
		if err := restoreWorkflowPrivate(raw, &item.Workflow); err != nil {
			return nil, err
		}
		if activity.Valid {
			if err := json.Unmarshal([]byte(activity.String), &item.Activity); err != nil {
				return nil, err
			}
		}
		out = append(out, item)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		if out[i].Workflow, err = s.withPlans(ctx, o, out[i].Workflow); err != nil {
			return nil, err
		}
	}
	return out, nil
}

const closedRequests = `CREATE TABLE closed_requests(id TEXT PRIMARY KEY) WITHOUT ROWID`

// ResolveRequest shares admission's lock. A negative decision is final even
// when the network delivers the original POST after this response.
func (s *Store) ResolveRequest(ctx context.Context, o Owner, workflow, request string) (*Run, error) {
	if !identityPattern.MatchString(request) {
		return nil, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := s.Get(ctx, o, workflow); err != nil {
		return nil, err
	}
	r, err := s.RunForRequest(ctx, o, request)
	if err == nil {
		if r.WorkflowID != workflow {
			return nil, ErrConflict
		}
		return &r, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	_, err = s.db.ExecContext(ctx, "INSERT INTO closed_requests(id) VALUES(?) ON CONFLICT DO NOTHING", runIDForOwner(o, request))
	return nil, err
}
