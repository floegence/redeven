package threadstore

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

// Store is a local SQLite-backed persistence layer for Redeven product data.
//
// Notes:
// - Data is scoped by endpoint_id (env public id). It is intentionally shared within the same env for collaboration.
// - WAL is enabled to support concurrent reads while writing (multiple browser sessions).
type Store struct {
	db *sql.DB
}

func Open(path string) (*Store, error) {
	return open(context.Background(), path, nil)
}

func OpenMemory() (*Store, error) {
	db, err := sqliteutil.OpenMemory(threadstoreSchemaSpec())
	if err != nil {
		return nil, err
	}
	return &Store{db: db}, nil
}

// OpenWithPendingInputMigration opens the current product store and gives the
// startup owner one atomic opportunity to convert retired queue inputs into
// canonical Floret state before their old table is removed.
func OpenWithPendingInputMigration(ctx context.Context, path string, migrate PendingInputMigrationHandler) (*Store, error) {
	if ctx == nil {
		return nil, errors.New("pending input migration context is required")
	}
	if migrate == nil {
		return nil, errors.New("pending input migration handler is required")
	}
	return open(ctx, path, migrate)
}

func open(ctx context.Context, path string, migrate PendingInputMigrationHandler) (*Store, error) {
	db, err := sqliteutil.Open(path, threadstoreSchemaSpecWithPendingInputMigration(ctx, migrate))
	if err != nil {
		return nil, err
	}
	if err := ensureIncrementalAutoVacuum(db); err != nil {
		_ = db.Close()
		return nil, err
	}
	if err := removeRetiredSQLiteSequence(db); err != nil {
		_ = db.Close()
		return nil, err
	}

	return &Store{db: db}, nil
}

func removeRetiredSQLiteSequence(db *sql.DB) error {
	if db == nil {
		return errors.New("nil db")
	}
	var exists int
	if err := db.QueryRow(`SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'`).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		return nil
	}
	var autoIncrementTables int
	if err := db.QueryRow(`SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND upper(COALESCE(sql, '')) LIKE '%AUTOINCREMENT%'`).Scan(&autoIncrementTables); err != nil {
		return err
	}
	if autoIncrementTables != 0 {
		return fmt.Errorf("current threadstore still contains %d AUTOINCREMENT tables", autoIncrementTables)
	}
	if _, err := db.Exec(`VACUUM`); err != nil {
		return fmt.Errorf("remove retired sqlite_sequence: %w", err)
	}
	if err := db.QueryRow(`SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'`).Scan(&exists); err != nil {
		return err
	}
	if exists != 0 {
		return errors.New("retired sqlite_sequence remains after vacuum")
	}
	return nil
}
func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}

type ThreadSettings struct {
	ThreadID               string `json:"thread_id"`
	ParentThreadID         string `json:"parent_thread_id,omitempty"`
	EndpointID             string `json:"endpoint_id"`
	NamespacePublicID      string `json:"namespace_public_id"`
	ModelID                string `json:"model_id"`
	ReasoningSelectionJSON string `json:"reasoning_selection_json"`
	PermissionType         string `json:"permission_type"`
	// WorkingDir retains the selected project path and historical create identity.
	WorkingDir      string `json:"working_dir"`
	WorkingDirBound bool   `json:"working_dir_bound,omitempty"`
	WorkspaceReady  bool   `json:"workspace_ready"`
	PinnedAtUnixMs  int64  `json:"pinned_at_unix_ms"`
	PinRank         int64  `json:"pin_rank"`

	SettingsCreatedAtUnixMs int64 `json:"settings_created_at_unix_ms"`
	InteractionAtUnixMs     int64 `json:"interaction_at_unix_ms,omitempty"`
	SettingsUpdatedAtUnixMs int64 `json:"settings_updated_at_unix_ms"`
}

func (t ThreadSettings) EffectiveWorkingDir(scratch string) string {
	if t.WorkingDirBound {
		return t.WorkingDir
	}
	return scratch
}

type ThreadsCursor struct {
	PinnedAtUnixMs          int64
	SettingsCreatedAtUnixMs int64
	ThreadID                string
}

type ThreadSettingsRecoveryCursor struct {
	EndpointID string
	ThreadID   string
}

const threadSelectColumnsSQL = `
  thread_id, parent_thread_id, endpoint_id, namespace_public_id, model_id, reasoning_selection_json, permission_type, working_dir, workspace_ready, working_dir_bound,
  pinned_at_unix_ms, pin_rank,
  settings_created_at_unix_ms, settings_updated_at_unix_ms, interaction_at_unix_ms
`

type rowScanner interface {
	Scan(dest ...any) error
}

func scanThreadRow(scan rowScanner, t *ThreadSettings) error {
	if t == nil {
		return errors.New("nil thread")
	}
	if err := scan.Scan(
		&t.ThreadID,
		&t.ParentThreadID,
		&t.EndpointID,
		&t.NamespacePublicID,
		&t.ModelID,
		&t.ReasoningSelectionJSON,
		&t.PermissionType,
		&t.WorkingDir,
		&t.WorkspaceReady,
		&t.WorkingDirBound,
		&t.PinnedAtUnixMs,
		&t.PinRank,
		&t.SettingsCreatedAtUnixMs,
		&t.SettingsUpdatedAtUnixMs,
		&t.InteractionAtUnixMs,
	); err != nil {
		return err
	}
	permissionType, err := canonicalPermissionType(t.PermissionType)
	if err != nil {
		return err
	}
	t.PermissionType = permissionType
	t.ReasoningSelectionJSON = strings.TrimSpace(t.ReasoningSelectionJSON)
	return nil
}

// EncodeCursor encodes a cursor as a URL-safe base64 string.
func EncodeCursor(c ThreadsCursor) string {
	if c.SettingsCreatedAtUnixMs <= 0 || strings.TrimSpace(c.ThreadID) == "" {
		return ""
	}
	raw := fmt.Sprintf("%d:%d:%s", nonNegativeInt64(c.PinnedAtUnixMs), c.SettingsCreatedAtUnixMs, strings.TrimSpace(c.ThreadID))
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func DecodeCursor(raw string) (ThreadsCursor, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ThreadsCursor{}, true
	}
	b, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return ThreadsCursor{}, false
	}
	parts := strings.SplitN(string(b), ":", 3)
	if len(parts) != 2 && len(parts) != 3 {
		return ThreadsCursor{}, false
	}
	pinnedAt := int64(0)
	createdIndex := 0
	idIndex := 1
	if len(parts) == 3 {
		ms, err := parseInt64(parts[0])
		if err != nil || ms < 0 {
			return ThreadsCursor{}, false
		}
		pinnedAt = ms
		createdIndex = 1
		idIndex = 2
	}
	ms, err := parseInt64(parts[createdIndex])
	if err != nil || ms <= 0 {
		return ThreadsCursor{}, false
	}
	id := strings.TrimSpace(parts[idIndex])
	if id == "" {
		return ThreadsCursor{}, false
	}
	return ThreadsCursor{PinnedAtUnixMs: pinnedAt, SettingsCreatedAtUnixMs: ms, ThreadID: id}, true
}

func parseInt64(raw string) (int64, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0, errors.New("empty")
	}
	return strconv.ParseInt(raw, 10, 64)
}

func nonNegativeInt64(v int64) int64 {
	if v < 0 {
		return 0
	}
	return v
}

// ReadableThreadIDs returns product ownership metadata, including child threads.
// Canonical conversation content remains exclusively owned by Floret.
func (s *Store) ReadableThreadIDs(ctx context.Context, endpointID, namespacePublicID string) ([]string, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	endpointID = strings.TrimSpace(endpointID)
	namespacePublicID = strings.TrimSpace(namespacePublicID)
	if endpointID == "" || namespacePublicID == "" {
		return nil, errors.New("missing thread authority")
	}
	rows, err := s.db.QueryContext(ctx, `SELECT thread_id FROM ai_thread_settings WHERE endpoint_id = ? AND namespace_public_id = ? ORDER BY thread_id`, endpointID, namespacePublicID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *Store) ListThreadSettings(ctx context.Context, endpointID string, limit int, cursor ThreadsCursor) ([]ThreadSettings, string, error) {
	return s.listRootSettings(ctx, endpointID, "", limit, cursor)
}

// ListReadableRootSettings limits both returned rows and cursor anchors to the authenticated namespace.
func (s *Store) ListReadableRootSettings(ctx context.Context, endpointID, namespace string, limit int, cursor ThreadsCursor) ([]ThreadSettings, string, error) {
	namespace = strings.TrimSpace(namespace)
	if namespace == "" {
		return nil, "", errors.New("missing thread namespace")
	}
	return s.listRootSettings(ctx, endpointID, namespace, limit, cursor)
}

func (s *Store) listRootSettings(ctx context.Context, endpointID, namespace string, limit int, cursor ThreadsCursor) ([]ThreadSettings, string, error) {
	if s == nil || s.db == nil {
		return nil, "", errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	endpointID = strings.TrimSpace(endpointID)
	if endpointID == "" {
		return nil, "", errors.New("missing endpoint_id")
	}
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}

	args := []any{endpointID}
	q := fmt.Sprintf(`
SELECT
%s
FROM ai_thread_settings
WHERE endpoint_id = ? AND parent_thread_id = ''
`, threadSelectColumnsSQL)
	if namespace != "" {
		q += " AND namespace_public_id = ?"
		args = append(args, namespace)
	}
	if cursor.SettingsCreatedAtUnixMs > 0 && strings.TrimSpace(cursor.ThreadID) != "" {
		// Keep existing cursor encodings readable. Resolve the current product
		// position instead of interpreting the old pin timestamp as a rank.
		anchor, err := s.GetThreadSettings(ctx, endpointID, cursor.ThreadID)
		if err != nil {
			return nil, "", err
		}
		if anchor == nil || anchor.ParentThreadID != "" || namespace != "" && anchor.NamespacePublicID != namespace {
			return nil, "", errors.New("conversation cursor expired; refresh the conversation list")
		}
		q += `
  AND (pin_rank < ? OR (pin_rank = ? AND (
    settings_created_at_unix_ms < ? OR (settings_created_at_unix_ms = ? AND thread_id > ?)
  )))
`
		args = append(args, anchor.PinRank, anchor.PinRank, anchor.SettingsCreatedAtUnixMs, anchor.SettingsCreatedAtUnixMs, anchor.ThreadID)
	}
	q += `
ORDER BY pin_rank DESC, settings_created_at_unix_ms DESC, thread_id ASC
LIMIT ?
`
	args = append(args, limit+1)

	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()

	out := make([]ThreadSettings, 0, limit+1)
	for rows.Next() {
		var t ThreadSettings
		if err := scanThreadRow(rows, &t); err != nil {
			return nil, "", err
		}
		out = append(out, t)
	}
	if err := rows.Err(); err != nil {
		return nil, "", err
	}
	if len(out) == 0 {
		return out, "", nil
	}
	hasMore := len(out) > limit
	if hasMore {
		out = out[:limit]
	}
	last := out[len(out)-1]
	next := ""
	if hasMore {
		next = EncodeCursor(ThreadsCursor{PinnedAtUnixMs: last.PinnedAtUnixMs, SettingsCreatedAtUnixMs: last.SettingsCreatedAtUnixMs, ThreadID: last.ThreadID})
	}
	return out, next, nil
}

// ListRootThreadIDs freezes only product membership and navigation order.
// Canonical summaries are read separately in bounded pages by the observer.
func (s *Store) ListRootThreadIDs(ctx context.Context, endpointID, namespace string, maxBytes int) ([]string, error) {
	return s.ListRootThreadIDsInScopes(ctx, endpointID, namespace, "", "", maxBytes)
}

func (s *Store) ListRootThreadIDsInScopes(ctx context.Context, endpointID, namespace, sharedEndpoint, sharedNamespace string, maxBytes int) ([]string, error) {
	if s == nil || s.db == nil || ctx == nil || strings.TrimSpace(endpointID) == "" || strings.TrimSpace(namespace) == "" || maxBytes < 1 {
		return nil, errors.New("invalid root identity inventory request")
	}
	if (sharedEndpoint == "") != (sharedNamespace == "") {
		return nil, errors.New("incomplete secondary root scope")
	}
	rows, err := s.db.QueryContext(ctx, `SELECT thread_id FROM ai_thread_settings WHERE ((endpoint_id = ? AND namespace_public_id = ?) OR (? <> '' AND endpoint_id = ? AND namespace_public_id = ?)) AND parent_thread_id = '' ORDER BY pin_rank DESC, MAX(interaction_at_unix_ms, settings_created_at_unix_ms) DESC, thread_id ASC`, endpointID, namespace, sharedEndpoint, sharedEndpoint, sharedNamespace)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	idBytes := 0
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
		idBytes += len(id)
		if idBytes+cap(ids)*16 > maxBytes {
			return nil, errors.New("root identity inventory exceeds observer budget")
		}
	}
	return ids, rows.Err()
}

// ListThreadSettingsForRecoveryPage returns a stable page of host-owned root
// identities for startup reconciliation. It does not project Agent state.
func (s *Store) ListThreadSettingsForRecoveryPage(ctx context.Context, cursor ThreadSettingsRecoveryCursor, limit int) ([]ThreadSettings, ThreadSettingsRecoveryCursor, bool, error) {
	if s == nil || s.db == nil {
		return nil, ThreadSettingsRecoveryCursor{}, false, errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	cursor.EndpointID = strings.TrimSpace(cursor.EndpointID)
	cursor.ThreadID = strings.TrimSpace(cursor.ThreadID)
	if (cursor.EndpointID == "") != (cursor.ThreadID == "") {
		return nil, ThreadSettingsRecoveryCursor{}, false, errors.New("recovery settings cursor is incomplete")
	}
	if limit <= 0 {
		limit = 200
	}
	if limit > 200 {
		return nil, ThreadSettingsRecoveryCursor{}, false, errors.New("recovery settings page size exceeds 200")
	}
	args := []any{}
	query := fmt.Sprintf(`
SELECT
%s
FROM ai_thread_settings
`, threadSelectColumnsSQL)
	if cursor.EndpointID != "" {
		query += `
WHERE endpoint_id > ? OR (endpoint_id = ? AND thread_id > ?)
`
		args = append(args, cursor.EndpointID, cursor.EndpointID, cursor.ThreadID)
	}
	query += `
ORDER BY endpoint_id ASC, thread_id ASC
LIMIT ?
`
	args = append(args, limit+1)
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, ThreadSettingsRecoveryCursor{}, false, err
	}
	defer rows.Close()
	out := make([]ThreadSettings, 0, limit+1)
	for rows.Next() {
		var settings ThreadSettings
		if err := scanThreadRow(rows, &settings); err != nil {
			return nil, ThreadSettingsRecoveryCursor{}, false, err
		}
		out = append(out, settings)
	}
	if err := rows.Err(); err != nil {
		return nil, ThreadSettingsRecoveryCursor{}, false, err
	}
	hasMore := len(out) > limit
	if hasMore {
		out = out[:limit]
	}
	if !hasMore || len(out) == 0 {
		return out, ThreadSettingsRecoveryCursor{}, false, nil
	}
	last := out[len(out)-1]
	return out, ThreadSettingsRecoveryCursor{EndpointID: last.EndpointID, ThreadID: last.ThreadID}, true, nil
}

func (s *Store) GetThreadSettings(ctx context.Context, endpointID string, threadID string) (*ThreadSettings, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	if endpointID == "" || threadID == "" {
		return nil, errors.New("invalid request")
	}

	var t ThreadSettings
	err := scanThreadRow(s.db.QueryRowContext(ctx, fmt.Sprintf(`
SELECT
%s
FROM ai_thread_settings
WHERE endpoint_id = ? AND thread_id = ?
`, threadSelectColumnsSQL), endpointID, threadID), &t)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &t, nil
}

func (s *Store) CreateThreadSettings(ctx context.Context, t ThreadSettings) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}

	t.ThreadID = strings.TrimSpace(t.ThreadID)
	t.ParentThreadID = strings.TrimSpace(t.ParentThreadID)
	t.EndpointID = strings.TrimSpace(t.EndpointID)
	t.NamespacePublicID = strings.TrimSpace(t.NamespacePublicID)
	t.ModelID = strings.TrimSpace(t.ModelID)
	t.ReasoningSelectionJSON = strings.TrimSpace(t.ReasoningSelectionJSON)
	permissionType, err := canonicalPermissionType(t.PermissionType)
	if err != nil {
		return err
	}
	t.PermissionType = permissionType
	t.WorkingDir = strings.TrimSpace(t.WorkingDir)

	if t.ThreadID == "" || t.EndpointID == "" {
		return errors.New("invalid thread")
	}
	now := time.Now().UnixMilli()
	if t.SettingsCreatedAtUnixMs <= 0 {
		t.SettingsCreatedAtUnixMs = now
	}
	if t.SettingsUpdatedAtUnixMs <= 0 {
		t.SettingsUpdatedAtUnixMs = t.SettingsCreatedAtUnixMs
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if t.PinnedAtUnixMs > 0 && t.ParentThreadID == "" {
		ordered, err := readPinnedThreadOrderTx(ctx, tx, t.EndpointID)
		if err != nil {
			return err
		}
		if _, err := writePinnedThreadOrderTx(ctx, tx, t.EndpointID, ordered, 1); err != nil {
			return err
		}
		t.PinRank = 1
	} else {
		t.PinRank = 0
	}
	rootID, err := ownerRootForInsert(ctx, tx, t)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `
INSERT INTO ai_thread_settings(
  thread_id, parent_thread_id, endpoint_id, namespace_public_id, model_id, reasoning_selection_json, permission_type, working_dir, workspace_ready, working_dir_bound,
  pinned_at_unix_ms, pin_rank, settings_created_at_unix_ms, settings_updated_at_unix_ms, owner_root_id
) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`,
		t.ThreadID,
		t.ParentThreadID,
		t.EndpointID,
		t.NamespacePublicID,
		t.ModelID,
		t.ReasoningSelectionJSON,
		t.PermissionType,
		t.WorkingDir,
		t.WorkspaceReady,
		t.WorkingDirBound,
		nonNegativeInt64(t.PinnedAtUnixMs),
		t.PinRank,
		t.SettingsCreatedAtUnixMs,
		t.SettingsUpdatedAtUnixMs,
		rootID,
	)
	if err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) UpdateThreadModelID(ctx context.Context, endpointID string, threadID string, modelID string) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	modelID = strings.TrimSpace(modelID)
	if endpointID == "" || threadID == "" {
		return errors.New("invalid request")
	}
	if modelID == "" {
		return errors.New("missing model_id")
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireThreadWritableTx(ctx, tx, endpointID, threadID); err != nil {
		return err
	}
	revision, err := nextThreadSettingsRevisionTx(ctx, tx, endpointID, threadID)
	if err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
UPDATE ai_thread_settings
SET model_id = ?,
    settings_updated_at_unix_ms = ?
WHERE endpoint_id = ? AND thread_id = ?
`, modelID, revision, endpointID, threadID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return tx.Commit()
}

func (s *Store) UpdateThreadModelAndReasoningSelection(ctx context.Context, endpointID string, threadID string, modelID string, reasoningSelectionJSON string) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	modelID = strings.TrimSpace(modelID)
	reasoningSelectionJSON = strings.TrimSpace(reasoningSelectionJSON)
	if endpointID == "" || threadID == "" {
		return errors.New("invalid request")
	}
	if modelID == "" {
		return errors.New("missing model_id")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireThreadWritableTx(ctx, tx, endpointID, threadID); err != nil {
		return err
	}
	revision, err := nextThreadSettingsRevisionTx(ctx, tx, endpointID, threadID)
	if err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
UPDATE ai_thread_settings
SET model_id = ?,
    reasoning_selection_json = ?,
    settings_updated_at_unix_ms = ?
WHERE endpoint_id = ? AND thread_id = ?
`, modelID, reasoningSelectionJSON, revision, endpointID, threadID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return tx.Commit()
}

func (s *Store) UpdateThreadReasoningSelection(ctx context.Context, endpointID string, threadID string, reasoningSelectionJSON string) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	reasoningSelectionJSON = strings.TrimSpace(reasoningSelectionJSON)
	if endpointID == "" || threadID == "" {
		return errors.New("invalid request")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireThreadWritableTx(ctx, tx, endpointID, threadID); err != nil {
		return err
	}
	revision, err := nextThreadSettingsRevisionTx(ctx, tx, endpointID, threadID)
	if err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
UPDATE ai_thread_settings
SET reasoning_selection_json = ?,
    settings_updated_at_unix_ms = ?
WHERE endpoint_id = ? AND thread_id = ?
`, reasoningSelectionJSON, revision, endpointID, threadID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return tx.Commit()
}

func (s *Store) UpdateThreadPermissionType(ctx context.Context, endpointID string, threadID string, permissionType string) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	permissionType, err := canonicalPermissionType(permissionType)
	if err != nil {
		return err
	}
	if endpointID == "" || threadID == "" {
		return errors.New("invalid request")
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireThreadWritableTx(ctx, tx, endpointID, threadID); err != nil {
		return err
	}
	revision, err := nextThreadSettingsRevisionTx(ctx, tx, endpointID, threadID)
	if err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
UPDATE ai_thread_settings
SET permission_type = ?,
    settings_updated_at_unix_ms = ?
WHERE endpoint_id = ? AND thread_id = ?
`, permissionType, revision, endpointID, threadID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return tx.Commit()
}

func canonicalPermissionType(permissionType string) (string, error) {
	switch strings.TrimSpace(strings.ToLower(permissionType)) {
	case "":
		return "", errors.New("thread permission type is empty")
	case "readonly":
		return "readonly", nil
	case "full_access":
		return "full_access", nil
	case "approval_required":
		return "approval_required", nil
	default:
		return "", fmt.Errorf("invalid thread permission type %q", permissionType)
	}
}
