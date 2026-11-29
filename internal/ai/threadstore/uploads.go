package threadstore

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"
)

var (
	ErrUploadIdempotencyConflict  = errors.New("upload idempotency conflict")
	ErrUploadInProgress           = errors.New("upload is still in progress")
	ErrUploadQuotaExceeded        = errors.New("upload quota exceeded")
	ErrLongTextAttachmentRequired = errors.New("long_text_attachment_required")
)

const (
	UploadStateStaged   = "staged"
	UploadStateLive     = "live"
	UploadStateDeleting = "deleting"

	UploadRefKindThread  = "thread"
	UploadRefKindStaging = "staging"

	UploadSourceFile     = "uploaded_file"
	UploadSourceLongText = "long_text"

	UploadAttemptReceiving = "receiving"
	UploadAttemptComplete  = "complete"
	UploadAttemptFailed    = "failed"

	UploadStagedOwnerItemLimit        = 100
	UploadStagedOwnerByteLimit        = int64(100 << 20)
	UploadLiveOwnerItemLimit          = 1000
	UploadLiveOwnerByteLimit          = int64(1 << 30)
	UploadLiveThreadItemLimit         = 1000
	UploadLiveThreadByteLimit         = int64(250 << 20)
	AttachmentClaimPolicyMaxCount     = 10
	AttachmentClaimPolicyMaxTurnBytes = int64(25 << 20)

	sqliteAutoVacuumNone        = 0
	sqliteAutoVacuumFull        = 1
	sqliteAutoVacuumIncremental = 2

	sqliteCompactionMinFreeBytes = 4 << 20
	sqliteCompactionMinFreePages = 256
	sqliteCompactionMinFreeRatio = 10
)

type UploadQuotaError struct {
	Scope  string
	Metric string
	Limit  int64
}

func (e *UploadQuotaError) Error() string {
	if e == nil {
		return ErrUploadQuotaExceeded.Error()
	}
	return fmt.Sprintf("%s: scope=%s metric=%s limit=%d", ErrUploadQuotaExceeded, e.Scope, e.Metric, e.Limit)
}

func (e *UploadQuotaError) Unwrap() error { return ErrUploadQuotaExceeded }

type UploadRecord struct {
	UploadID          string `json:"upload_id"`
	EndpointID        string `json:"endpoint_id"`
	OwnerUserHash     string `json:"owner_user_hash,omitempty"`
	StorageRelPath    string `json:"storage_relpath"`
	Name              string `json:"name"`
	DetectedMediaType string `json:"detected_media_type"`
	MimeType          string `json:"mime_type"`
	SizeBytes         int64  `json:"size_bytes"`
	ContentSHA256     string `json:"content_sha256,omitempty"`
	UnicodeCodePoints *int64 `json:"unicode_code_points,omitempty"`
	LogicalLineCount  *int64 `json:"logical_line_count,omitempty"`
	Source            string `json:"source"`
	State             string `json:"state"`
	CreatedAtUnixMs   int64  `json:"created_at_unix_ms"`
	DeleteAfterUnixMs int64  `json:"delete_after_unix_ms"`
}

type UploadAttemptRecord struct {
	EndpointID         string
	OwnerUserHash      string
	UploadRequestID    string
	RequestFingerprint string
	UploadID           string
	Status             string
	ErrorCode          string
	CreatedAtUnixMs    int64
	UpdatedAtUnixMs    int64
}

type UploadAttemptPruneCursor struct {
	UpdatedAtUnixMs int64
	EndpointID      string
	OwnerUserHash   string
	UploadRequestID string
}

type SQLitePageStats struct {
	PageSize       int64
	PageCount      int64
	FreelistCount  int64
	AutoVacuumMode int64
}

type SQLiteCompactionPlan struct {
	ShouldCompact  bool
	UseIncremental bool
	PageSize       int64
	PageCount      int64
	FreelistCount  int64
	FreeBytes      int64
	PagesToRelease int64
}

func normalizeUploadState(state string) string {
	switch strings.ToLower(strings.TrimSpace(state)) {
	case UploadStateLive:
		return UploadStateLive
	case UploadStateDeleting:
		return UploadStateDeleting
	default:
		return UploadStateStaged
	}
}

func normalizeUploadRefKind(kind string) string {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case UploadRefKindThread:
		return UploadRefKindThread
	case UploadRefKindStaging:
		return UploadRefKindStaging
	default:
		return ""
	}
}

func sanitizeUploadStorageRelPath(raw string) string {
	raw = filepath.Base(strings.TrimSpace(raw))
	switch raw {
	case "", ".", string(filepath.Separator):
		return ""
	default:
		return raw
	}
}

func normalizeUploadRecord(rec UploadRecord) UploadRecord {
	rec.UploadID = strings.TrimSpace(rec.UploadID)
	rec.EndpointID = strings.TrimSpace(rec.EndpointID)
	rec.OwnerUserHash = strings.ToLower(strings.TrimSpace(rec.OwnerUserHash))
	rec.StorageRelPath = sanitizeUploadStorageRelPath(rec.StorageRelPath)
	rec.Name = strings.TrimSpace(rec.Name)
	rec.DetectedMediaType = strings.TrimSpace(rec.DetectedMediaType)
	if rec.DetectedMediaType == "" {
		rec.DetectedMediaType = strings.TrimSpace(rec.MimeType)
	}
	if rec.DetectedMediaType == "" {
		rec.DetectedMediaType = "application/octet-stream"
	}
	rec.MimeType = rec.DetectedMediaType
	rec.ContentSHA256 = strings.ToLower(strings.TrimSpace(rec.ContentSHA256))
	rec.Source = strings.ToLower(strings.TrimSpace(rec.Source))
	if rec.Source != UploadSourceLongText {
		rec.Source = UploadSourceFile
	}
	if rec.SizeBytes < 0 {
		rec.SizeBytes = 0
	}
	rec.State = normalizeUploadState(rec.State)
	if rec.CreatedAtUnixMs <= 0 {
		rec.CreatedAtUnixMs = time.Now().UnixMilli()
	}
	if rec.DeleteAfterUnixMs < 0 {
		rec.DeleteAfterUnixMs = 0
	}
	return rec
}

func scanUploadRow(scan rowScanner, rec *UploadRecord) error {
	if rec == nil {
		return errors.New("nil upload record")
	}
	var unicodePoints sql.NullInt64
	var logicalLines sql.NullInt64
	if err := scan.Scan(
		&rec.UploadID,
		&rec.EndpointID,
		&rec.OwnerUserHash,
		&rec.StorageRelPath,
		&rec.Name,
		&rec.DetectedMediaType,
		&rec.SizeBytes,
		&rec.ContentSHA256,
		&unicodePoints,
		&logicalLines,
		&rec.Source,
		&rec.State,
		&rec.CreatedAtUnixMs,
		&rec.DeleteAfterUnixMs,
	); err != nil {
		return err
	}
	if unicodePoints.Valid {
		value := unicodePoints.Int64
		rec.UnicodeCodePoints = &value
	}
	if logicalLines.Valid {
		value := logicalLines.Int64
		rec.LogicalLineCount = &value
	}
	*rec = normalizeUploadRecord(*rec)
	return nil
}

func (s *Store) InsertUpload(ctx context.Context, rec UploadRecord) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	rec = normalizeUploadRecord(rec)
	if err := validateUploadRecordForWrite(rec); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `
INSERT INTO ai_uploads(
  upload_id, endpoint_id, owner_user_hash, storage_relpath, name,
  detected_media_type, size_bytes, content_sha256,
  unicode_code_points, logical_line_count, source, state,
  created_at_unix_ms, delete_after_unix_ms
)
VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`, uploadRecordArgs(rec)...)
	return err
}

func validateUploadRecordForWrite(rec UploadRecord) error {
	if rec.UploadID == "" || rec.EndpointID == "" || rec.StorageRelPath == "" {
		return errors.New("invalid request")
	}
	if len(rec.OwnerUserHash) != 64 || len(rec.ContentSHA256) != 64 {
		return errors.New("user-owned upload requires owner and content digests")
	}
	return nil
}

func uploadRecordArgs(rec UploadRecord) []any {
	return []any{rec.UploadID, rec.EndpointID, rec.OwnerUserHash, rec.StorageRelPath, rec.Name,
		rec.DetectedMediaType, rec.SizeBytes, rec.ContentSHA256,
		rec.UnicodeCodePoints, rec.LogicalLineCount, rec.Source, rec.State,
		rec.CreatedAtUnixMs, rec.DeleteAfterUnixMs}
}

func (s *Store) EnsureUpload(ctx context.Context, rec UploadRecord) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	rec = normalizeUploadRecord(rec)
	if err := validateUploadRecordForWrite(rec); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `
INSERT INTO ai_uploads(
  upload_id, endpoint_id, owner_user_hash, storage_relpath, name,
  detected_media_type, size_bytes, content_sha256,
  unicode_code_points, logical_line_count, source, state,
  created_at_unix_ms, delete_after_unix_ms
)
VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(upload_id) DO NOTHING
`, uploadRecordArgs(rec)...)
	return err
}

func (s *Store) GetUpload(ctx context.Context, endpointID string, uploadID string) (*UploadRecord, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	endpointID = strings.TrimSpace(endpointID)
	uploadID = strings.TrimSpace(uploadID)
	if endpointID == "" || uploadID == "" {
		return nil, errors.New("invalid request")
	}
	var rec UploadRecord
	if err := scanUploadRow(s.db.QueryRowContext(ctx, `
SELECT upload_id, endpoint_id, owner_user_hash, storage_relpath, name,
       detected_media_type, size_bytes, content_sha256,
       unicode_code_points, logical_line_count, source, state,
       created_at_unix_ms, delete_after_unix_ms
FROM ai_uploads
WHERE endpoint_id = ? AND upload_id = ?
`, endpointID, uploadID), &rec); err != nil {
		return nil, err
	}
	return &rec, nil
}

func (s *Store) GetUserOwnedUpload(ctx context.Context, endpointID string, ownerUserHash string, uploadID string) (*UploadRecord, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	endpointID = strings.TrimSpace(endpointID)
	ownerUserHash = strings.ToLower(strings.TrimSpace(ownerUserHash))
	uploadID = strings.TrimSpace(uploadID)
	if endpointID == "" || len(ownerUserHash) != 64 || uploadID == "" {
		return nil, errors.New("invalid request")
	}
	var rec UploadRecord
	if err := scanUploadRow(s.db.QueryRowContext(ctxOrBackground(ctx), `
SELECT upload_id, endpoint_id, owner_user_hash, storage_relpath, name,
       detected_media_type, size_bytes, content_sha256,
       unicode_code_points, logical_line_count, source, state,
       created_at_unix_ms, delete_after_unix_ms
FROM ai_uploads
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_id = ?
`, endpointID, ownerUserHash, uploadID), &rec); err != nil {
		return nil, err
	}
	return &rec, nil
}

func (s *Store) PrepareUserStagedUploadDeletion(ctx context.Context, endpointID string, ownerUserHash string, uploadID string, nowUnixMs int64) (*UploadRecord, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	endpointID = strings.TrimSpace(endpointID)
	ownerUserHash = strings.ToLower(strings.TrimSpace(ownerUserHash))
	uploadID = strings.TrimSpace(uploadID)
	if endpointID == "" || len(ownerUserHash) != 64 || uploadID == "" {
		return nil, errors.New("invalid request")
	}
	if nowUnixMs <= 0 {
		nowUnixMs = time.Now().UnixMilli()
	}
	tx, err := s.db.BeginTx(ctxOrBackground(ctx), nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	var rec UploadRecord
	if err := scanUploadRow(tx.QueryRowContext(ctxOrBackground(ctx), `
SELECT upload_id, endpoint_id, owner_user_hash, storage_relpath, name,
       detected_media_type, size_bytes, content_sha256,
       unicode_code_points, logical_line_count, source, state,
       created_at_unix_ms, delete_after_unix_ms
FROM ai_uploads u
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_id = ?
  AND state = ?
  AND NOT EXISTS (
    SELECT 1 FROM ai_upload_refs r
    WHERE r.endpoint_id = u.endpoint_id AND r.upload_id = u.upload_id
  )
`, endpointID, ownerUserHash, uploadID, UploadStateStaged), &rec); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `
UPDATE ai_uploads SET state = ?, delete_after_unix_ms = ?
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_id = ? AND state = ?
`, UploadStateDeleting, nowUnixMs, endpointID, ownerUserHash, uploadID, UploadStateStaged); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	rec.State = UploadStateDeleting
	rec.DeleteAfterUnixMs = nowUnixMs
	return &rec, nil
}

func (s *Store) ReserveUploadAttempt(ctx context.Context, attempt UploadAttemptRecord) (UploadAttemptRecord, bool, error) {
	if s == nil || s.db == nil {
		return UploadAttemptRecord{}, false, errors.New("store not initialized")
	}
	attempt.EndpointID = strings.TrimSpace(attempt.EndpointID)
	attempt.OwnerUserHash = strings.ToLower(strings.TrimSpace(attempt.OwnerUserHash))
	attempt.UploadRequestID = strings.TrimSpace(attempt.UploadRequestID)
	attempt.RequestFingerprint = strings.ToLower(strings.TrimSpace(attempt.RequestFingerprint))
	attempt.UploadID = strings.TrimSpace(attempt.UploadID)
	if attempt.EndpointID == "" || len(attempt.OwnerUserHash) != 64 || attempt.UploadRequestID == "" || attempt.RequestFingerprint == "" || attempt.UploadID == "" {
		return UploadAttemptRecord{}, false, errors.New("invalid upload attempt")
	}
	if attempt.CreatedAtUnixMs <= 0 {
		attempt.CreatedAtUnixMs = time.Now().UnixMilli()
	}
	attempt.UpdatedAtUnixMs = attempt.CreatedAtUnixMs
	attempt.Status = UploadAttemptReceiving
	tx, err := s.db.BeginTx(ctxOrBackground(ctx), nil)
	if err != nil {
		return UploadAttemptRecord{}, false, err
	}
	defer func() { _ = tx.Rollback() }()
	var existing UploadAttemptRecord
	err = tx.QueryRowContext(ctxOrBackground(ctx), `
SELECT endpoint_id, owner_user_hash, upload_request_id, request_fingerprint, upload_id,
       status, error_code, created_at_unix_ms, updated_at_unix_ms
FROM ai_upload_attempts
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_request_id = ?
`, attempt.EndpointID, attempt.OwnerUserHash, attempt.UploadRequestID).Scan(
		&existing.EndpointID, &existing.OwnerUserHash, &existing.UploadRequestID,
		&existing.RequestFingerprint, &existing.UploadID, &existing.Status, &existing.ErrorCode,
		&existing.CreatedAtUnixMs, &existing.UpdatedAtUnixMs,
	)
	if err == nil {
		if existing.RequestFingerprint != attempt.RequestFingerprint {
			return UploadAttemptRecord{}, false, ErrUploadIdempotencyConflict
		}
		if err := tx.Commit(); err != nil {
			return UploadAttemptRecord{}, false, err
		}
		return existing, false, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return UploadAttemptRecord{}, false, err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `
INSERT INTO ai_upload_attempts(
  endpoint_id, owner_user_hash, upload_request_id, request_fingerprint, upload_id,
  status, error_code, created_at_unix_ms, updated_at_unix_ms
) VALUES(?, ?, ?, ?, ?, ?, '', ?, ?)
`, attempt.EndpointID, attempt.OwnerUserHash, attempt.UploadRequestID, attempt.RequestFingerprint,
		attempt.UploadID, attempt.Status, attempt.CreatedAtUnixMs, attempt.UpdatedAtUnixMs); err != nil {
		return UploadAttemptRecord{}, false, err
	}
	if err := tx.Commit(); err != nil {
		return UploadAttemptRecord{}, false, err
	}
	return attempt, true, nil
}

func (s *Store) FailUploadAttempt(ctx context.Context, attempt UploadAttemptRecord, errorCode string) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	_, err := s.db.ExecContext(ctxOrBackground(ctx), `
UPDATE ai_upload_attempts SET status = ?, error_code = ?, updated_at_unix_ms = ?
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_request_id = ? AND request_fingerprint = ? AND status = ?
`, UploadAttemptFailed, strings.TrimSpace(errorCode), time.Now().UnixMilli(), attempt.EndpointID,
		attempt.OwnerUserHash, attempt.UploadRequestID, attempt.RequestFingerprint, UploadAttemptReceiving)
	return err
}

func (s *Store) RestartFailedUploadAttempt(ctx context.Context, attempt UploadAttemptRecord) (bool, error) {
	if s == nil || s.db == nil {
		return false, errors.New("store not initialized")
	}
	result, err := s.db.ExecContext(ctxOrBackground(ctx), `
UPDATE ai_upload_attempts SET status = ?, error_code = '', updated_at_unix_ms = ?
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_request_id = ?
  AND request_fingerprint = ? AND upload_id = ? AND status = ?
`, UploadAttemptReceiving, time.Now().UnixMilli(), attempt.EndpointID, attempt.OwnerUserHash,
		attempt.UploadRequestID, attempt.RequestFingerprint, attempt.UploadID, UploadAttemptFailed)
	if err != nil {
		return false, err
	}
	affected, err := result.RowsAffected()
	return affected == 1, err
}

func (s *Store) InterruptReceivingUploadAttempts(ctx context.Context, nowUnixMs int64) ([]UploadAttemptRecord, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	if nowUnixMs <= 0 {
		nowUnixMs = time.Now().UnixMilli()
	}
	ctx = ctxOrBackground(ctx)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	rows, err := tx.QueryContext(ctx, `
SELECT endpoint_id, owner_user_hash, upload_request_id, request_fingerprint, upload_id,
       status, error_code, created_at_unix_ms, updated_at_unix_ms
FROM ai_upload_attempts
WHERE status = ?
ORDER BY updated_at_unix_ms ASC, upload_id ASC
`, UploadAttemptReceiving)
	if err != nil {
		return nil, err
	}
	var attempts []UploadAttemptRecord
	for rows.Next() {
		var attempt UploadAttemptRecord
		if err := rows.Scan(
			&attempt.EndpointID, &attempt.OwnerUserHash, &attempt.UploadRequestID,
			&attempt.RequestFingerprint, &attempt.UploadID, &attempt.Status, &attempt.ErrorCode,
			&attempt.CreatedAtUnixMs, &attempt.UpdatedAtUnixMs,
		); err != nil {
			_ = rows.Close()
			return nil, err
		}
		attempts = append(attempts, attempt)
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	if len(attempts) == 0 {
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		return nil, nil
	}
	if _, err := tx.ExecContext(ctx, `
UPDATE ai_upload_attempts
SET status = ?, error_code = 'upload_interrupted', updated_at_unix_ms = ?
WHERE status = ?
`, UploadAttemptFailed, nowUnixMs, UploadAttemptReceiving); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return attempts, nil
}

func (s *Store) ExpireStaleUploadAttempts(ctx context.Context, staleBeforeUnixMs int64) (int64, error) {
	if s == nil || s.db == nil {
		return 0, errors.New("store not initialized")
	}
	result, err := s.db.ExecContext(ctxOrBackground(ctx), `
UPDATE ai_upload_attempts
SET status = ?, error_code = 'upload_attempt_expired', updated_at_unix_ms = ?
WHERE status = ? AND updated_at_unix_ms < ?
`, UploadAttemptFailed, time.Now().UnixMilli(), UploadAttemptReceiving, staleBeforeUnixMs)
	if err != nil {
		return 0, err
	}
	return result.RowsAffected()
}

// PruneTerminalUploadAttemptsPage removes one bounded page whose idempotency
// window has elapsed. Receiving attempts are handled by recovery first.
func (s *Store) PruneTerminalUploadAttemptsPage(ctx context.Context, cutoffUnixMs int64, cursor UploadAttemptPruneCursor, limit int) (UploadAttemptPruneCursor, int64, bool, error) {
	if s == nil || s.db == nil {
		return cursor, 0, false, errors.New("store not initialized")
	}
	if cutoffUnixMs <= 0 || limit <= 0 || limit > 500 {
		return cursor, 0, false, errors.New("invalid upload attempt pruning request")
	}
	ctx = ctxOrBackground(ctx)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return cursor, 0, false, err
	}
	defer func() { _ = tx.Rollback() }()
	rows, err := tx.QueryContext(ctx, `
SELECT endpoint_id, owner_user_hash, upload_request_id, updated_at_unix_ms
FROM ai_upload_attempts
WHERE status IN (?, ?) AND updated_at_unix_ms <= ?
  AND (
    updated_at_unix_ms > ? OR
    (updated_at_unix_ms = ? AND endpoint_id > ?) OR
    (updated_at_unix_ms = ? AND endpoint_id = ? AND owner_user_hash > ?) OR
    (updated_at_unix_ms = ? AND endpoint_id = ? AND owner_user_hash = ? AND upload_request_id > ?)
  )
ORDER BY updated_at_unix_ms, endpoint_id, owner_user_hash, upload_request_id
LIMIT ?
`, UploadAttemptComplete, UploadAttemptFailed, cutoffUnixMs,
		cursor.UpdatedAtUnixMs,
		cursor.UpdatedAtUnixMs, cursor.EndpointID,
		cursor.UpdatedAtUnixMs, cursor.EndpointID, cursor.OwnerUserHash,
		cursor.UpdatedAtUnixMs, cursor.EndpointID, cursor.OwnerUserHash, cursor.UploadRequestID,
		limit)
	if err != nil {
		return cursor, 0, false, err
	}
	type attemptKey struct {
		endpointID, ownerUserHash, uploadRequestID string
		updatedAtUnixMs                            int64
	}
	keys := make([]attemptKey, 0, limit)
	for rows.Next() {
		var key attemptKey
		if err := rows.Scan(&key.endpointID, &key.ownerUserHash, &key.uploadRequestID, &key.updatedAtUnixMs); err != nil {
			_ = rows.Close()
			return cursor, 0, false, err
		}
		keys = append(keys, key)
	}
	if err := rows.Close(); err != nil {
		return cursor, 0, false, err
	}
	var removed int64
	for _, key := range keys {
		result, err := tx.ExecContext(ctx, `
DELETE FROM ai_upload_attempts
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_request_id = ?
  AND status IN (?, ?) AND updated_at_unix_ms <= ?
`, key.endpointID, key.ownerUserHash, key.uploadRequestID, UploadAttemptComplete, UploadAttemptFailed, cutoffUnixMs)
		if err != nil {
			return cursor, removed, false, err
		}
		count, err := result.RowsAffected()
		if err != nil {
			return cursor, removed, false, err
		}
		removed += count
	}
	if err := tx.Commit(); err != nil {
		return cursor, 0, false, err
	}
	complete := len(keys) < limit
	if len(keys) == 0 {
		return UploadAttemptPruneCursor{}, 0, true, nil
	}
	last := keys[len(keys)-1]
	next := UploadAttemptPruneCursor{
		UpdatedAtUnixMs: last.updatedAtUnixMs,
		EndpointID:      last.endpointID,
		OwnerUserHash:   last.ownerUserHash,
		UploadRequestID: last.uploadRequestID,
	}
	if complete {
		next = UploadAttemptPruneCursor{}
	}
	return next, removed, complete, nil
}

func (s *Store) ProtectedUploadArtifactNames(ctx context.Context) (map[string]struct{}, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	rows, err := s.db.QueryContext(ctxOrBackground(ctx), `
SELECT storage_relpath, '' FROM ai_uploads
UNION ALL
SELECT upload_id || '.data', upload_id || '.data.tmp' FROM ai_upload_attempts WHERE status IN ('receiving', 'complete')
`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	protected := make(map[string]struct{})
	for rows.Next() {
		var first, second string
		if err := rows.Scan(&first, &second); err != nil {
			return nil, err
		}
		for _, raw := range []string{first, second} {
			if name := sanitizeUploadStorageRelPath(raw); name != "" {
				protected[name] = struct{}{}
			}
		}
	}
	return protected, rows.Err()
}

func (s *Store) HasCompletedOwnedUploadAttempt(ctx context.Context, endpointID string, ownerUserHash string, uploadID string) (bool, error) {
	if s == nil || s.db == nil {
		return false, errors.New("store not initialized")
	}
	var exists int
	err := s.db.QueryRowContext(ctxOrBackground(ctx), `
SELECT 1 FROM ai_upload_attempts
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_id = ? AND status = ?
`, strings.TrimSpace(endpointID), strings.ToLower(strings.TrimSpace(ownerUserHash)), strings.TrimSpace(uploadID), UploadAttemptComplete).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil && exists == 1, err
}

func ctxOrBackground(ctx context.Context) context.Context {
	if ctx == nil {
		return context.Background()
	}
	return ctx
}

func (s *Store) GetThreadOwnedUpload(ctx context.Context, endpointID string, threadID string, uploadID string) (*UploadRecord, error) {
	return s.getOwnedUpload(ctx, endpointID, threadID, UploadRefKindThread, threadID, uploadID)
}

func (s *Store) GetCatalogThreadUpload(ctx context.Context, catalogEndpoint, threadID, uploadID string) (*UploadRecord, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	var endpoint string
	err := s.db.QueryRowContext(ctxOrBackground(ctx), `SELECT r.endpoint_id FROM ai_upload_refs r
JOIN ai_thread_settings t ON t.thread_id = r.target_id
WHERE t.endpoint_id = ? AND t.thread_id = ? AND r.upload_id = ? AND r.ref_kind = ? AND r.ref_id = t.thread_id
AND NOT EXISTS (SELECT 1 FROM ai_thread_settings other WHERE other.thread_id = t.thread_id AND other.endpoint_id <> t.endpoint_id)`, catalogEndpoint, threadID, uploadID, UploadRefKindThread).Scan(&endpoint)
	if err != nil {
		return nil, err
	}
	return s.GetThreadOwnedUpload(ctx, endpoint, threadID, uploadID)
}

func (s *Store) getOwnedUpload(ctx context.Context, endpointID string, threadID string, refKind string, refID string, uploadID string) (*UploadRecord, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	refKind = normalizeUploadRefKind(refKind)
	refID = strings.TrimSpace(refID)
	uploadID = strings.TrimSpace(uploadID)
	if endpointID == "" || threadID == "" || refKind == "" || refID == "" || uploadID == "" {
		return nil, errors.New("invalid request")
	}
	var rec UploadRecord
	if err := scanUploadRow(s.db.QueryRowContext(ctx, `
SELECT u.upload_id, u.endpoint_id, u.owner_user_hash, u.storage_relpath, u.name,
       u.detected_media_type, u.size_bytes, u.content_sha256,
       u.unicode_code_points, u.logical_line_count, u.source, u.state,
       u.created_at_unix_ms, u.delete_after_unix_ms
FROM ai_uploads u
JOIN ai_upload_refs r
  ON r.endpoint_id = u.endpoint_id AND r.upload_id = u.upload_id
WHERE u.endpoint_id = ? AND u.upload_id = ? AND u.state = ?
  AND r.target_id = ? AND r.ref_kind = ? AND r.ref_id = ?
LIMIT 1
`, endpointID, uploadID, UploadStateLive, threadID, refKind, refID), &rec); err != nil {
		return nil, err
	}
	return &rec, nil
}

type AttachmentClaimPolicy struct {
	OwnerUserHash string
	MaxCount      int
	MaxTurnBytes  int64
}

func validateAttachmentClaimPolicyTx(ctx context.Context, tx *sql.Tx, endpointID string, uploadIDs []string, admission AttachmentClaimPolicy) error {
	admission.OwnerUserHash = strings.ToLower(strings.TrimSpace(admission.OwnerUserHash))
	if admission.MaxCount != AttachmentClaimPolicyMaxCount || admission.MaxTurnBytes != AttachmentClaimPolicyMaxTurnBytes ||
		len(admission.OwnerUserHash) != sha256.Size*2 {
		return errors.New("invalid attachment admission policy")
	}
	if len(uploadIDs) > admission.MaxCount {
		return errors.New("attachment count exceeds turn limit")
	}
	var totalBytes int64
	for _, uploadID := range uploadIDs {
		var rec UploadRecord
		if err := scanUploadRow(tx.QueryRowContext(ctx, `
SELECT upload_id, endpoint_id, owner_user_hash, storage_relpath, name,
       detected_media_type, size_bytes, content_sha256,
       unicode_code_points, logical_line_count, source, state,
       created_at_unix_ms, delete_after_unix_ms
FROM ai_uploads
WHERE endpoint_id = ? AND upload_id = ? AND owner_user_hash = ? AND state IN (?, ?)
`, endpointID, uploadID, admission.OwnerUserHash, UploadStateStaged, UploadStateLive), &rec); err != nil {
			return errors.New("attachment admission resource changed")
		}
		if rec.SizeBytes < 0 || rec.SizeBytes > admission.MaxTurnBytes-totalBytes {
			return errors.New("attachment bytes exceed turn limit")
		}
		totalBytes += rec.SizeBytes
		mediaType := strings.ToLower(strings.TrimSpace(rec.DetectedMediaType))
		if rec.Source == UploadSourceLongText && !strings.HasPrefix(mediaType, "text/plain") {
			return ErrLongTextAttachmentRequired
		}
	}
	return nil
}

func bindUploadsToRefTx(ctx context.Context, tx *sql.Tx, endpointID string, targetID string, refKind string, refID string, uploadIDs []string, sourceRefKind string, sourceRefID string, expectedOwnerUserHash string) error {
	return bindUploadsInCatalogTx(ctx, tx, endpointID, endpointID, targetID, refKind, refID, uploadIDs, sourceRefKind, sourceRefID, expectedOwnerUserHash)
}

func bindUploadsInCatalogTx(ctx context.Context, tx *sql.Tx, catalogEndpoint, endpointID string, targetID string, refKind string, refID string, uploadIDs []string, sourceRefKind string, sourceRefID string, expectedOwnerUserHash string) error {
	endpointID = strings.TrimSpace(endpointID)
	targetID = strings.TrimSpace(targetID)
	refKind = normalizeUploadRefKind(refKind)
	refID = strings.TrimSpace(refID)
	sourceRefKind = normalizeUploadRefKind(sourceRefKind)
	sourceRefID = strings.TrimSpace(sourceRefID)
	expectedOwnerUserHash = strings.ToLower(strings.TrimSpace(expectedOwnerUserHash))
	if (sourceRefKind == "") != (sourceRefID == "") {
		return errors.New("invalid source upload reference")
	}
	uploadIDs = dedupeNonEmptyStrings(uploadIDs)
	if endpointID == "" || targetID == "" || refKind == "" || refID == "" {
		return errors.New("invalid request")
	}
	if err := requireThreadWritableTx(ctx, tx, catalogEndpoint, targetID); err != nil {
		return err
	}
	if len(uploadIDs) == 0 {
		return nil
	}
	for _, uploadID := range uploadIDs {
		var ownerUserHash string
		var state string
		var sizeBytes int64
		if err := tx.QueryRowContext(ctx, `
SELECT owner_user_hash, state, size_bytes
FROM ai_uploads
WHERE endpoint_id = ? AND upload_id = ? AND LOWER(COALESCE(state, '')) <> ?
`, endpointID, uploadID, UploadStateDeleting).Scan(&ownerUserHash, &state, &sizeBytes); err != nil {
			return err
		}
		if state == UploadStateStaged {
			if sourceRefKind == "" || len(expectedOwnerUserHash) != 64 || expectedOwnerUserHash != ownerUserHash {
				return errors.New("staged attachment requires exact source ownership")
			}
			var sourceRef int
			if err := tx.QueryRowContext(ctx, `
SELECT COUNT(1) FROM ai_upload_refs
WHERE endpoint_id = ? AND upload_id = ? AND ref_kind = ? AND ref_id = ?
			`, endpointID, uploadID, sourceRefKind, sourceRefID).Scan(&sourceRef); err != nil || sourceRef != 1 {
				return errors.New("staged attachment is not owned by the exact source")
			}
		}
		if state != UploadStateLive {
			if err := enforceUploadQuotaTx(ctx, tx, endpointID, ownerUserHash, "", UploadStateLive, sizeBytes); err != nil {
				return err
			}
		}
		var targetAlreadyOwns int
		if err := tx.QueryRowContext(ctx, `
SELECT COUNT(1) FROM ai_upload_refs
		WHERE endpoint_id = ? AND target_id = ? AND upload_id = ? AND ref_kind = ?
		`, endpointID, targetID, uploadID, UploadRefKindThread).Scan(&targetAlreadyOwns); err != nil {
			return err
		}
		if targetAlreadyOwns == 0 {
			if err := enforceUploadQuotaTx(ctx, tx, endpointID, "", targetID, UploadStateLive, sizeBytes); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `
INSERT INTO ai_upload_refs(endpoint_id, upload_id, target_id, ref_kind, ref_id)
VALUES(?, ?, ?, ?, ?)
ON CONFLICT(endpoint_id, upload_id, ref_kind, ref_id) DO NOTHING
`, endpointID, uploadID, targetID, refKind, refID); err != nil {
			return err
		}
		if sourceRefKind != "" {
			if _, err := tx.ExecContext(ctx, `
DELETE FROM ai_upload_refs
	WHERE endpoint_id = ? AND upload_id = ? AND ref_kind = ? AND ref_id = ?
			`, endpointID, uploadID, sourceRefKind, sourceRefID); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `
UPDATE ai_uploads
SET state = ?,
    delete_after_unix_ms = 0
WHERE endpoint_id = ? AND upload_id = ?
`, UploadStateLive, endpointID, uploadID); err != nil {
			return err
		}
	}
	return nil
}

func enforceUploadQuotaTx(ctx context.Context, tx *sql.Tx, endpointID string, ownerUserHash string, threadID string, state string, incomingBytes int64) error {
	var count, bytes int64
	var itemLimit, byteLimit int64
	scope := ""
	switch {
	case state == UploadStateStaged && ownerUserHash != "" && threadID == "":
		scope = "staged_owner"
		itemLimit = UploadStagedOwnerItemLimit
		byteLimit = UploadStagedOwnerByteLimit
		if err := tx.QueryRowContext(ctx, `
SELECT COUNT(1), COALESCE(SUM(size_bytes), 0) FROM ai_uploads
WHERE endpoint_id = ? AND owner_user_hash = ? AND state = ?
`, endpointID, ownerUserHash, UploadStateStaged).Scan(&count, &bytes); err != nil {
			return err
		}
	case state == UploadStateLive && ownerUserHash != "" && threadID == "":
		scope = "live_owner"
		itemLimit = UploadLiveOwnerItemLimit
		byteLimit = UploadLiveOwnerByteLimit
		if err := tx.QueryRowContext(ctx, `
SELECT COUNT(1), COALESCE(SUM(size_bytes), 0) FROM ai_uploads
WHERE endpoint_id = ? AND owner_user_hash = ? AND state = ?
`, endpointID, ownerUserHash, UploadStateLive).Scan(&count, &bytes); err != nil {
			return err
		}
	case state == UploadStateLive && threadID != "":
		scope = "live_thread"
		itemLimit = UploadLiveThreadItemLimit
		byteLimit = UploadLiveThreadByteLimit
		if err := tx.QueryRowContext(ctx, `
SELECT COUNT(1), COALESCE(SUM(size_bytes), 0)
FROM ai_uploads u
WHERE u.state = ? AND u.upload_id IN (
  SELECT DISTINCT r.upload_id FROM ai_upload_refs r
	  WHERE r.endpoint_id = u.endpoint_id AND r.target_id = ? AND r.ref_kind = ?
	)
	`, UploadStateLive, threadID, UploadRefKindThread).Scan(&count, &bytes); err != nil {
			return err
		}
	default:
		return errors.New("invalid upload quota scope")
	}
	if count >= itemLimit {
		return &UploadQuotaError{Scope: scope, Metric: "items", Limit: itemLimit}
	}
	if incomingBytes > byteLimit || bytes > byteLimit-incomingBytes {
		return &UploadQuotaError{Scope: scope, Metric: "bytes", Limit: byteLimit}
	}
	return nil
}

func prepareUploadCleanupForThreadTx(ctx context.Context, tx *sql.Tx, endpointID string, threadID string, deleteAfterUnixMs int64) ([]UploadRecord, error) {
	uploadIDs, err := listUploadIDsForThreadTx(ctx, tx, endpointID, threadID)
	if err != nil {
		return nil, err
	}
	if len(uploadIDs) == 0 {
		return nil, nil
	}
	if _, err := tx.ExecContext(ctx, `
DELETE FROM ai_upload_refs
WHERE endpoint_id = ? AND target_id = ?
`, endpointID, threadID); err != nil {
		return nil, err
	}
	return collectUnreferencedUploadsTx(ctx, tx, endpointID, uploadIDs, deleteAfterUnixMs)
}

func listUploadIDsForThreadTx(ctx context.Context, tx *sql.Tx, endpointID string, threadID string) ([]string, error) {
	rows, err := tx.QueryContext(ctx, `
SELECT DISTINCT upload_id
FROM ai_upload_refs
WHERE endpoint_id = ? AND target_id = ?
`, endpointID, threadID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]string, 0)
	for rows.Next() {
		var uploadID string
		if err := rows.Scan(&uploadID); err != nil {
			return nil, err
		}
		uploadID = strings.TrimSpace(uploadID)
		if uploadID == "" {
			continue
		}
		out = append(out, uploadID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func collectUnreferencedUploadsTx(ctx context.Context, tx *sql.Tx, endpointID string, uploadIDs []string, deleteAfterUnixMs int64) ([]UploadRecord, error) {
	uploadIDs = dedupeNonEmptyStrings(uploadIDs)
	if len(uploadIDs) == 0 {
		return nil, nil
	}
	if deleteAfterUnixMs <= 0 {
		deleteAfterUnixMs = time.Now().UnixMilli()
	}
	query, args := uploadRowsByIDQuery(`
SELECT upload_id, endpoint_id, owner_user_hash, storage_relpath, name,
       detected_media_type, size_bytes, content_sha256,
       unicode_code_points, logical_line_count, source, state,
       created_at_unix_ms, delete_after_unix_ms
FROM ai_uploads u
WHERE endpoint_id = ?
  AND NOT EXISTS (
    SELECT 1
    FROM ai_upload_refs r
    WHERE r.endpoint_id = u.endpoint_id AND r.upload_id = u.upload_id
  )
  AND upload_id IN (%s)
`, endpointID, uploadIDs)
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]UploadRecord, 0, len(uploadIDs))
	for rows.Next() {
		var rec UploadRecord
		if err := scanUploadRow(rows, &rec); err != nil {
			return nil, err
		}
		rec.State = UploadStateDeleting
		rec.DeleteAfterUnixMs = deleteAfterUnixMs
		out = append(out, rec)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return nil, nil
	}
	candidateIDs := make([]string, 0, len(out))
	for _, rec := range out {
		candidateIDs = append(candidateIDs, rec.UploadID)
	}
	updateSQL, updateArgs := uploadRowsByIDQuery(`
UPDATE ai_uploads
SET state = ?, delete_after_unix_ms = ?
WHERE endpoint_id = ? AND upload_id IN (%s)
`, endpointID, candidateIDs)
	updateArgs = append([]any{UploadStateDeleting, deleteAfterUnixMs}, updateArgs...)
	if _, err := tx.ExecContext(ctx, updateSQL, updateArgs...); err != nil {
		return nil, err
	}
	return out, nil
}

func uploadRowsByIDQuery(base string, endpointID string, uploadIDs []string) (string, []any) {
	uploadIDs = dedupeNonEmptyStrings(uploadIDs)
	placeholders := strings.TrimRight(strings.Repeat("?,", len(uploadIDs)), ",")
	args := make([]any, 0, len(uploadIDs)+1)
	args = append(args, endpointID)
	for _, uploadID := range uploadIDs {
		args = append(args, uploadID)
	}
	return fmt.Sprintf(base, placeholders), args
}

func (s *Store) PrepareExpiredUploadsForDeletion(ctx context.Context, nowUnixMs int64, limit int) ([]UploadRecord, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if limit <= 0 {
		limit = 50
	}
	if limit > 500 {
		limit = 500
	}
	if nowUnixMs <= 0 {
		nowUnixMs = time.Now().UnixMilli()
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	rows, err := tx.QueryContext(ctx, `
SELECT upload_id, endpoint_id, owner_user_hash, storage_relpath, name,
       detected_media_type, size_bytes, content_sha256,
       unicode_code_points, logical_line_count, source, state,
       created_at_unix_ms, delete_after_unix_ms
FROM ai_uploads
WHERE LOWER(COALESCE(state, '')) IN (?, ?)
  AND delete_after_unix_ms > 0
  AND delete_after_unix_ms <= ?
  AND NOT EXISTS (
    SELECT 1 FROM ai_upload_refs ref
    WHERE ref.endpoint_id = ai_uploads.endpoint_id AND ref.upload_id = ai_uploads.upload_id
  )
ORDER BY delete_after_unix_ms ASC, created_at_unix_ms ASC, upload_id ASC
LIMIT ?
`, UploadStateStaged, UploadStateDeleting, nowUnixMs, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]UploadRecord, 0, limit)
	for rows.Next() {
		var rec UploadRecord
		if err := scanUploadRow(rows, &rec); err != nil {
			return nil, err
		}
		rec.State = UploadStateDeleting
		rec.DeleteAfterUnixMs = nowUnixMs
		out = append(out, rec)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		return nil, nil
	}
	ids := make([]string, 0, len(out))
	for _, rec := range out {
		ids = append(ids, rec.UploadID)
	}
	placeholders := strings.TrimRight(strings.Repeat("?,", len(ids)), ",")
	updateArgs := make([]any, 0, len(ids)+2)
	updateArgs = append(updateArgs, UploadStateDeleting, nowUnixMs)
	for _, uploadID := range ids {
		updateArgs = append(updateArgs, uploadID)
	}
	if _, err := tx.ExecContext(ctx, `
UPDATE ai_uploads
SET state = ?, delete_after_unix_ms = ?
WHERE upload_id IN (`+placeholders+`)
`, updateArgs...); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Store) FinalizeDeletedUploads(ctx context.Context, uploadIDs []string) (int64, error) {
	if s == nil || s.db == nil {
		return 0, errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	uploadIDs = dedupeNonEmptyStrings(uploadIDs)
	if len(uploadIDs) == 0 {
		return 0, nil
	}
	placeholders := strings.TrimRight(strings.Repeat("?,", len(uploadIDs)), ",")
	args := make([]any, 0, len(uploadIDs))
	for _, uploadID := range uploadIDs {
		args = append(args, uploadID)
	}
	if _, err := s.db.ExecContext(ctx, `
DELETE FROM ai_upload_refs
WHERE upload_id IN (`+placeholders+`)
`, args...); err != nil {
		return 0, err
	}
	res, err := s.db.ExecContext(ctx, `
DELETE FROM ai_uploads
WHERE LOWER(COALESCE(state, '')) = ? AND upload_id IN (`+placeholders+`)
`, append([]any{UploadStateDeleting}, args...)...)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}

func (s *Store) RescheduleUploadDeletion(ctx context.Context, uploadIDs []string, retryAtUnixMs int64) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	uploadIDs = dedupeNonEmptyStrings(uploadIDs)
	if len(uploadIDs) == 0 {
		return nil
	}
	if retryAtUnixMs <= 0 {
		retryAtUnixMs = time.Now().UnixMilli()
	}
	placeholders := strings.TrimRight(strings.Repeat("?,", len(uploadIDs)), ",")
	args := make([]any, 0, len(uploadIDs)+2)
	args = append(args, UploadStateDeleting, retryAtUnixMs)
	for _, uploadID := range uploadIDs {
		args = append(args, uploadID)
	}
	_, err := s.db.ExecContext(ctx, `
UPDATE ai_uploads
SET state = ?, delete_after_unix_ms = ?
WHERE upload_id IN (`+placeholders+`)
`, args...)
	return err
}

func (s *Store) SQLitePageStats(ctx context.Context) (SQLitePageStats, error) {
	if s == nil || s.db == nil {
		return SQLitePageStats{}, errors.New("store not initialized")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	var stats SQLitePageStats
	if err := s.db.QueryRowContext(ctx, `PRAGMA page_size;`).Scan(&stats.PageSize); err != nil {
		return SQLitePageStats{}, err
	}
	if err := s.db.QueryRowContext(ctx, `PRAGMA page_count;`).Scan(&stats.PageCount); err != nil {
		return SQLitePageStats{}, err
	}
	if err := s.db.QueryRowContext(ctx, `PRAGMA freelist_count;`).Scan(&stats.FreelistCount); err != nil {
		return SQLitePageStats{}, err
	}
	if err := s.db.QueryRowContext(ctx, `PRAGMA auto_vacuum;`).Scan(&stats.AutoVacuumMode); err != nil {
		return SQLitePageStats{}, err
	}
	return stats, nil
}

func BuildSQLiteCompactionPlan(stats SQLitePageStats) SQLiteCompactionPlan {
	pageSize := stats.PageSize
	if pageSize <= 0 {
		pageSize = 4096
	}
	freeBytes := stats.FreelistCount * pageSize
	plan := SQLiteCompactionPlan{
		PageSize:       pageSize,
		PageCount:      stats.PageCount,
		FreelistCount:  stats.FreelistCount,
		FreeBytes:      freeBytes,
		PagesToRelease: stats.FreelistCount,
	}
	if stats.FreelistCount <= 0 {
		return plan
	}
	if freeBytes < sqliteCompactionMinFreeBytes {
		return plan
	}
	if stats.FreelistCount < sqliteCompactionMinFreePages {
		return plan
	}
	if stats.PageCount > 0 && (stats.FreelistCount*100)/stats.PageCount < sqliteCompactionMinFreeRatio {
		return plan
	}
	plan.ShouldCompact = true
	plan.UseIncremental = stats.AutoVacuumMode == sqliteAutoVacuumIncremental
	return plan
}

func (s *Store) MaybeCompact(ctx context.Context) (SQLiteCompactionPlan, error) {
	stats, err := s.SQLitePageStats(ctx)
	if err != nil {
		return SQLiteCompactionPlan{}, err
	}
	plan := BuildSQLiteCompactionPlan(stats)
	if !plan.ShouldCompact {
		return plan, nil
	}
	if _, err := s.db.ExecContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE);`); err != nil {
		return plan, err
	}
	if plan.UseIncremental {
		if _, err := s.db.ExecContext(ctx, fmt.Sprintf(`PRAGMA incremental_vacuum(%d);`, plan.PagesToRelease)); err != nil {
			return plan, err
		}
		return plan, nil
	}
	if _, err := s.db.ExecContext(ctx, `VACUUM;`); err != nil {
		return plan, err
	}
	return plan, nil
}

func ensureIncrementalAutoVacuum(db *sql.DB) error {
	if db == nil {
		return errors.New("nil db")
	}
	var mode int64
	if err := db.QueryRow(`PRAGMA auto_vacuum;`).Scan(&mode); err != nil {
		return err
	}
	if mode == sqliteAutoVacuumIncremental {
		return nil
	}
	if _, err := db.Exec(`PRAGMA auto_vacuum=INCREMENTAL;`); err != nil {
		return err
	}
	_, err := db.Exec(`VACUUM;`)
	return err
}

func dedupeNonEmptyStrings(items []string) []string {
	out := make([]string, 0, len(items))
	seen := make(map[string]struct{}, len(items))
	for _, raw := range items {
		item := strings.TrimSpace(raw)
		if item == "" {
			continue
		}
		if _, ok := seen[item]; ok {
			continue
		}
		seen[item] = struct{}{}
		out = append(out, item)
	}
	return out
}
