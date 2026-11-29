package threadstore

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"
	"time"
)

// ClaimStagedUploadsToThread binds product-owned uploads to their canonical
// thread, retaining the exact staging claim when edit retries need it until
// settlement. It does not create a turn,
// queue item, admission receipt, or any other agent lifecycle state.
func (s *Store) ClaimStagedUploadsToThread(
	ctx context.Context,
	catalogEndpoint string,
	threadID string,
	uploadIDs []string,
	admission AttachmentClaimPolicy,
	scope UploadStagingScope,
	retainStagingClaim bool,
) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	catalogEndpoint = strings.TrimSpace(catalogEndpoint)
	threadID = strings.TrimSpace(threadID)
	scope = normalizeUploadStagingScope(scope)
	uploadIDs = dedupeNonEmptyStrings(uploadIDs)
	endpointID := scope.EndpointID
	if endpointID == "" || catalogEndpoint == "" || threadID == "" {
		return errors.New("invalid upload claim")
	}
	if len(uploadIDs) == 0 {
		return nil
	}
	tx, err := s.db.BeginTx(ctxOrBackground(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireUploadStagingScopeActiveTx(ctxOrBackground(ctx), tx, scope, time.Now().UnixMilli()); err != nil {
		return err
	}
	if err := validateAttachmentClaimPolicyTx(ctxOrBackground(ctx), tx, endpointID, uploadIDs, admission); err != nil {
		return err
	}
	refID := stagingUploadRefID(scope.OwnerUserHash, scope.StagingScopeID)
	for _, uploadID := range uploadIDs {
		var owns int
		if err := tx.QueryRowContext(ctxOrBackground(ctx), `SELECT COUNT(1) FROM ai_upload_refs WHERE endpoint_id = ? AND upload_id = ? AND ref_kind = ? AND ref_id = ?`, endpointID, uploadID, UploadRefKindStaging, refID).Scan(&owns); err != nil {
			return err
		}
		if owns != 1 {
			return errors.New("attachment is not owned by the exact staging scope")
		}
	}
	if err := bindUploadsInCatalogTx(ctxOrBackground(ctx), tx, catalogEndpoint, endpointID, threadID, UploadRefKindThread, threadID, uploadIDs, UploadRefKindStaging, refID, scope.OwnerUserHash); err != nil {
		return err
	}
	if retainStagingClaim {
		for _, uploadID := range uploadIDs {
			if _, err := tx.ExecContext(ctxOrBackground(ctx), `INSERT INTO ai_upload_refs(endpoint_id, upload_id, target_id, ref_kind, ref_id) VALUES(?, ?, ?, ?, ?) ON CONFLICT(endpoint_id, upload_id, ref_kind, ref_id) DO NOTHING`, endpointID, uploadID, scope.TargetID, UploadRefKindStaging, refID); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

type UploadStagingScope struct {
	StagingScopeID  string `json:"staging_scope_id"`
	EndpointID      string `json:"endpoint_id"`
	OwnerUserHash   string `json:"-"`
	TargetID        string `json:"target_id"`
	CapabilityHash  string `json:"-"`
	ExpiresAtUnixMs int64  `json:"expires_at_unix_ms"`
}

func (s *Store) CompleteUploadAttemptToStaging(ctx context.Context, attempt UploadAttemptRecord, rec UploadRecord, scope UploadStagingScope) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	rec = normalizeUploadRecord(rec)
	scope = normalizeUploadStagingScope(scope)
	if err := validateUploadRecordForWrite(rec); err != nil {
		return err
	}
	if err := validateUploadStagingScope(scope); err != nil || scope.EndpointID != rec.EndpointID || scope.OwnerUserHash != rec.OwnerUserHash {
		return errors.New("invalid upload staging scope")
	}
	refID := stagingUploadRefID(rec.OwnerUserHash, scope.StagingScopeID)
	tx, err := s.db.BeginTx(ctxOrBackground(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	current, err := loadUploadStagingScopeRow(tx.QueryRowContext(ctxOrBackground(ctx), `
SELECT staging_scope_id, endpoint_id, owner_user_hash, target_id, capability_hash, expires_at_unix_ms
FROM ai_upload_staging_scopes WHERE staging_scope_id = ?
`, scope.StagingScopeID))
	if err != nil || current.EndpointID != scope.EndpointID || current.OwnerUserHash != scope.OwnerUserHash || current.CapabilityHash != scope.CapabilityHash || current.ExpiresAtUnixMs <= time.Now().UnixMilli() {
		return errors.New("upload staging scope is unavailable")
	}
	scope = current
	var storedFingerprint, storedUploadID, status string
	if err := tx.QueryRowContext(ctxOrBackground(ctx), `
SELECT request_fingerprint, upload_id, status FROM ai_upload_attempts
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_request_id = ?
`, attempt.EndpointID, attempt.OwnerUserHash, attempt.UploadRequestID).Scan(&storedFingerprint, &storedUploadID, &status); err != nil {
		return err
	}
	if storedFingerprint != attempt.RequestFingerprint || storedUploadID != rec.UploadID {
		return ErrUploadIdempotencyConflict
	}
	if status == UploadAttemptComplete {
		var refs int
		if err := tx.QueryRowContext(ctxOrBackground(ctx), `SELECT COUNT(1) FROM ai_upload_refs WHERE endpoint_id = ? AND upload_id = ? AND ref_kind = ? AND ref_id = ?`, rec.EndpointID, rec.UploadID, UploadRefKindStaging, refID).Scan(&refs); err != nil {
			return err
		}
		if refs != 1 {
			return errors.New("completed upload is missing its staging claim")
		}
		return tx.Commit()
	}
	if status != UploadAttemptReceiving {
		return errors.New("upload attempt is not receiving")
	}
	if err := enforceUploadQuotaTx(ctxOrBackground(ctx), tx, rec.EndpointID, rec.OwnerUserHash, "", UploadStateStaged, rec.SizeBytes); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `
INSERT INTO ai_uploads(
  upload_id, endpoint_id, owner_user_hash, storage_relpath, name,
  detected_media_type, size_bytes, content_sha256,
  unicode_code_points, logical_line_count, source, state,
  created_at_unix_ms, delete_after_unix_ms
) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`, uploadRecordArgs(rec)...); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `
UPDATE ai_upload_attempts SET status = ?, error_code = '', updated_at_unix_ms = ?
WHERE endpoint_id = ? AND owner_user_hash = ? AND upload_request_id = ? AND status = ?
`, UploadAttemptComplete, time.Now().UnixMilli(), attempt.EndpointID, attempt.OwnerUserHash, attempt.UploadRequestID, UploadAttemptReceiving); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `
INSERT INTO ai_upload_refs(endpoint_id, upload_id, target_id, ref_kind, ref_id)
VALUES(?, ?, ?, ?, ?)
`, rec.EndpointID, rec.UploadID, scope.TargetID, UploadRefKindStaging, refID); err != nil {
		return err
	}
	return tx.Commit()
}

func requireUploadStagingScopeActiveTx(ctx context.Context, tx *sql.Tx, scope UploadStagingScope, nowUnixMs int64) error {
	scope = normalizeUploadStagingScope(scope)
	if err := validateUploadStagingScope(scope); err != nil {
		return err
	}
	var count int
	if err := tx.QueryRowContext(ctx, `
SELECT COUNT(1) FROM ai_upload_staging_scopes
WHERE staging_scope_id = ? AND endpoint_id = ? AND owner_user_hash = ? AND target_id = ?
  AND capability_hash = ? AND expires_at_unix_ms > ?
`, scope.StagingScopeID, scope.EndpointID, scope.OwnerUserHash, scope.TargetID, scope.CapabilityHash, nowUnixMs).Scan(&count); err != nil {
		return err
	}
	if count != 1 {
		return errors.New("upload staging scope is unavailable")
	}
	return nil
}

func normalizeUploadStagingScope(scope UploadStagingScope) UploadStagingScope {
	scope.StagingScopeID = strings.TrimSpace(scope.StagingScopeID)
	scope.EndpointID = strings.TrimSpace(scope.EndpointID)
	scope.OwnerUserHash = strings.ToLower(strings.TrimSpace(scope.OwnerUserHash))
	scope.TargetID = strings.TrimSpace(scope.TargetID)
	scope.CapabilityHash = strings.ToLower(strings.TrimSpace(scope.CapabilityHash))
	return scope
}

func validateUploadStagingScope(scope UploadStagingScope) error {
	if scope.StagingScopeID == "" || scope.EndpointID == "" || len(scope.OwnerUserHash) != 64 || scope.TargetID == "" || len(scope.CapabilityHash) != 64 || scope.ExpiresAtUnixMs <= 0 {
		return errors.New("invalid upload staging scope")
	}
	return nil
}

func (s *Store) CreateUploadStagingScope(ctx context.Context, scope UploadStagingScope) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	scope = normalizeUploadStagingScope(scope)
	if err := validateUploadStagingScope(scope); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctxOrBackground(ctx), `
INSERT INTO ai_upload_staging_scopes(
  staging_scope_id, endpoint_id, owner_user_hash, target_id, capability_hash, expires_at_unix_ms
) VALUES(?, ?, ?, ?, ?, ?)
`, scope.StagingScopeID, scope.EndpointID, scope.OwnerUserHash, scope.TargetID, scope.CapabilityHash, scope.ExpiresAtUnixMs)
	return err
}

func loadUploadStagingScopeRow(row *sql.Row) (UploadStagingScope, error) {
	var scope UploadStagingScope
	err := row.Scan(&scope.StagingScopeID, &scope.EndpointID, &scope.OwnerUserHash, &scope.TargetID, &scope.CapabilityHash, &scope.ExpiresAtUnixMs)
	return normalizeUploadStagingScope(scope), err
}

func (s *Store) AuthorizeUploadStagingScope(ctx context.Context, endpointID, ownerUserHash, stagingScopeID, capabilityHash string, nowUnixMs int64) (UploadStagingScope, error) {
	if s == nil || s.db == nil {
		return UploadStagingScope{}, errors.New("store not initialized")
	}
	endpointID = strings.TrimSpace(endpointID)
	ownerUserHash = strings.ToLower(strings.TrimSpace(ownerUserHash))
	stagingScopeID = strings.TrimSpace(stagingScopeID)
	capabilityHash = strings.ToLower(strings.TrimSpace(capabilityHash))
	if endpointID == "" || len(ownerUserHash) != 64 || stagingScopeID == "" || len(capabilityHash) != 64 || nowUnixMs <= 0 {
		return UploadStagingScope{}, sql.ErrNoRows
	}
	scope, err := loadUploadStagingScopeRow(s.db.QueryRowContext(ctxOrBackground(ctx), `
SELECT staging_scope_id, endpoint_id, owner_user_hash, target_id, capability_hash,
       expires_at_unix_ms
FROM ai_upload_staging_scopes WHERE staging_scope_id = ?
`, stagingScopeID))
	if err != nil || scope.EndpointID != endpointID || scope.OwnerUserHash != ownerUserHash || scope.ExpiresAtUnixMs <= nowUnixMs || subtle.ConstantTimeCompare([]byte(scope.CapabilityHash), []byte(capabilityHash)) != 1 {
		return UploadStagingScope{}, sql.ErrNoRows
	}
	return scope, nil
}

func stagingUploadRefID(ownerUserHash, stagingScopeID string) string {
	ownerUserHash = strings.ToLower(strings.TrimSpace(ownerUserHash))
	stagingScopeID = strings.TrimSpace(stagingScopeID)
	if len(ownerUserHash) != 64 || stagingScopeID == "" {
		return ""
	}
	digest := sha256.Sum256([]byte("redeven-upload-staging-v1\x00" + ownerUserHash + "\x00" + stagingScopeID))
	return "staging_ref_v1_" + hex.EncodeToString(digest[:])
}

func (s *Store) GetStagingOwnedUpload(ctx context.Context, endpointID, ownerUserHash, stagingScopeID, uploadID string) (*UploadRecord, error) {
	refID := stagingUploadRefID(ownerUserHash, stagingScopeID)
	if refID == "" {
		return nil, sql.ErrNoRows
	}
	var rec UploadRecord
	if err := scanUploadRow(s.db.QueryRowContext(ctxOrBackground(ctx), `
SELECT u.upload_id, u.endpoint_id, u.owner_user_hash, u.storage_relpath, u.name,
       u.detected_media_type, u.size_bytes, u.content_sha256,
       u.unicode_code_points, u.logical_line_count, u.source, u.state,
       u.created_at_unix_ms, u.delete_after_unix_ms
FROM ai_uploads u
JOIN ai_upload_refs r ON r.endpoint_id = u.endpoint_id AND r.upload_id = u.upload_id
WHERE u.endpoint_id = ? AND u.owner_user_hash = ?
	  AND u.upload_id = ? AND u.state IN (?, ?) AND r.ref_kind = ? AND r.ref_id = ?
`, strings.TrimSpace(endpointID), strings.ToLower(strings.TrimSpace(ownerUserHash)), strings.TrimSpace(uploadID), UploadStateStaged, UploadStateLive, UploadRefKindStaging, refID), &rec); err != nil {
		return nil, err
	}
	return &rec, nil
}

func (s *Store) ReleaseUploadStagingScope(ctx context.Context, scope UploadStagingScope, nowUnixMs int64) ([]UploadRecord, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	scope = normalizeUploadStagingScope(scope)
	refID := stagingUploadRefID(scope.OwnerUserHash, scope.StagingScopeID)
	if refID == "" || nowUnixMs <= 0 {
		return nil, errors.New("invalid upload staging scope")
	}
	tx, err := s.db.BeginTx(ctxOrBackground(ctx), nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	rows, err := tx.QueryContext(ctxOrBackground(ctx), `
SELECT u.upload_id, u.endpoint_id, u.owner_user_hash, u.storage_relpath, u.name,
       u.detected_media_type, u.size_bytes, u.content_sha256,
       u.unicode_code_points, u.logical_line_count, u.source, u.state,
       u.created_at_unix_ms, u.delete_after_unix_ms
FROM ai_uploads u
JOIN ai_upload_refs r ON r.endpoint_id = u.endpoint_id AND r.upload_id = u.upload_id
WHERE r.endpoint_id = ? AND r.ref_kind = ? AND r.ref_id = ?
ORDER BY u.upload_id
`, scope.EndpointID, UploadRefKindStaging, refID)
	if err != nil {
		return nil, err
	}
	var uploads []UploadRecord
	for rows.Next() {
		var rec UploadRecord
		if scanErr := scanUploadRow(rows, &rec); scanErr != nil {
			_ = rows.Close()
			return nil, scanErr
		}
		uploads = append(uploads, rec)
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `DELETE FROM ai_upload_refs WHERE endpoint_id = ? AND ref_kind = ? AND ref_id = ?`, scope.EndpointID, UploadRefKindStaging, refID); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `DELETE FROM ai_upload_staging_scopes WHERE staging_scope_id = ? AND endpoint_id = ? AND owner_user_hash = ? AND capability_hash = ?`, scope.StagingScopeID, scope.EndpointID, scope.OwnerUserHash, scope.CapabilityHash); err != nil {
		return nil, err
	}
	var cleanup []UploadRecord
	for _, rec := range uploads {
		var refs int
		if err := tx.QueryRowContext(ctxOrBackground(ctx), `SELECT COUNT(1) FROM ai_upload_refs WHERE endpoint_id = ? AND upload_id = ?`, rec.EndpointID, rec.UploadID).Scan(&refs); err != nil {
			return nil, err
		}
		if refs == 0 {
			if _, err := tx.ExecContext(ctxOrBackground(ctx), `UPDATE ai_uploads SET state = ?, delete_after_unix_ms = ? WHERE endpoint_id = ? AND upload_id = ?`, UploadStateDeleting, nowUnixMs, rec.EndpointID, rec.UploadID); err != nil {
				return nil, err
			}
			rec.State = UploadStateDeleting
			cleanup = append(cleanup, rec)
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return cleanup, nil
}

func (s *Store) ReleaseUploadStagingScopeUpload(ctx context.Context, scope UploadStagingScope, uploadID string, nowUnixMs int64) ([]UploadRecord, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	scope = normalizeUploadStagingScope(scope)
	uploadID = strings.TrimSpace(uploadID)
	refID := stagingUploadRefID(scope.OwnerUserHash, scope.StagingScopeID)
	if refID == "" || uploadID == "" || nowUnixMs <= 0 {
		return nil, errors.New("invalid upload staging resource")
	}
	tx, err := s.db.BeginTx(ctxOrBackground(ctx), nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	var rec UploadRecord
	if err := scanUploadRow(tx.QueryRowContext(ctxOrBackground(ctx), `
SELECT u.upload_id, u.endpoint_id, u.owner_user_hash, u.storage_relpath, u.name,
       u.detected_media_type, u.size_bytes, u.content_sha256,
       u.unicode_code_points, u.logical_line_count, u.source, u.state,
       u.created_at_unix_ms, u.delete_after_unix_ms
FROM ai_uploads u
JOIN ai_upload_refs r ON r.endpoint_id = u.endpoint_id AND r.upload_id = u.upload_id
WHERE u.endpoint_id = ? AND u.upload_id = ? AND u.owner_user_hash = ?
  AND r.ref_kind = ? AND r.ref_id = ?
`, scope.EndpointID, uploadID, scope.OwnerUserHash, UploadRefKindStaging, refID), &rec); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `DELETE FROM ai_upload_refs WHERE endpoint_id = ? AND upload_id = ? AND ref_kind = ? AND ref_id = ?`, scope.EndpointID, uploadID, UploadRefKindStaging, refID); err != nil {
		return nil, err
	}
	var refs int
	if err := tx.QueryRowContext(ctxOrBackground(ctx), `SELECT COUNT(1) FROM ai_upload_refs WHERE endpoint_id = ? AND upload_id = ?`, scope.EndpointID, uploadID).Scan(&refs); err != nil {
		return nil, err
	}
	var cleanup []UploadRecord
	if refs == 0 {
		if _, err := tx.ExecContext(ctxOrBackground(ctx), `UPDATE ai_uploads SET state = ?, delete_after_unix_ms = ? WHERE endpoint_id = ? AND upload_id = ?`, UploadStateDeleting, nowUnixMs, scope.EndpointID, uploadID); err != nil {
			return nil, err
		}
		rec.State = UploadStateDeleting
		rec.DeleteAfterUnixMs = nowUnixMs
		cleanup = append(cleanup, rec)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return cleanup, nil
}

func (s *Store) ReleaseExpiredUploadStagingScopes(ctx context.Context, nowUnixMs int64, limit int) ([]UploadRecord, int, error) {
	if s == nil || s.db == nil {
		return nil, 0, errors.New("store not initialized")
	}
	if nowUnixMs <= 0 || limit <= 0 || limit > 500 {
		return nil, 0, errors.New("invalid upload staging expiry sweep")
	}
	tx, err := s.db.BeginTx(ctxOrBackground(ctx), nil)
	if err != nil {
		return nil, 0, err
	}
	defer func() { _ = tx.Rollback() }()
	rows, err := tx.QueryContext(ctxOrBackground(ctx), `
SELECT staging_scope_id, endpoint_id, owner_user_hash, target_id, capability_hash,
       expires_at_unix_ms
FROM ai_upload_staging_scopes
WHERE expires_at_unix_ms <= ?
ORDER BY expires_at_unix_ms, staging_scope_id
LIMIT ?
`, nowUnixMs, limit)
	if err != nil {
		return nil, 0, err
	}
	var scopes []UploadStagingScope
	for rows.Next() {
		var scope UploadStagingScope
		if err := rows.Scan(&scope.StagingScopeID, &scope.EndpointID, &scope.OwnerUserHash, &scope.TargetID, &scope.CapabilityHash, &scope.ExpiresAtUnixMs); err != nil {
			_ = rows.Close()
			return nil, 0, err
		}
		scopes = append(scopes, normalizeUploadStagingScope(scope))
	}
	if err := rows.Close(); err != nil {
		return nil, 0, err
	}
	if len(scopes) == 0 {
		return nil, 0, tx.Commit()
	}
	candidates := make(map[string]UploadRecord)
	for _, scope := range scopes {
		refID := stagingUploadRefID(scope.OwnerUserHash, scope.StagingScopeID)
		if refID == "" {
			return nil, 0, errors.New("expired upload staging scope is malformed")
		}
		uploadRows, err := tx.QueryContext(ctxOrBackground(ctx), `
SELECT u.upload_id, u.endpoint_id, u.owner_user_hash, u.storage_relpath, u.name,
       u.detected_media_type, u.size_bytes, u.content_sha256,
       u.unicode_code_points, u.logical_line_count, u.source, u.state,
       u.created_at_unix_ms, u.delete_after_unix_ms
FROM ai_uploads u
JOIN ai_upload_refs r ON r.endpoint_id = u.endpoint_id AND r.upload_id = u.upload_id
WHERE r.endpoint_id = ? AND r.ref_kind = ? AND r.ref_id = ?
ORDER BY u.upload_id
`, scope.EndpointID, UploadRefKindStaging, refID)
		if err != nil {
			return nil, 0, err
		}
		for uploadRows.Next() {
			var rec UploadRecord
			if err := scanUploadRow(uploadRows, &rec); err != nil {
				_ = uploadRows.Close()
				return nil, 0, err
			}
			candidates[rec.EndpointID+"\x00"+rec.UploadID] = rec
		}
		if err := uploadRows.Close(); err != nil {
			return nil, 0, err
		}
		if _, err := tx.ExecContext(ctxOrBackground(ctx), `DELETE FROM ai_upload_refs WHERE endpoint_id = ? AND ref_kind = ? AND ref_id = ?`, scope.EndpointID, UploadRefKindStaging, refID); err != nil {
			return nil, 0, err
		}
		if _, err := tx.ExecContext(ctxOrBackground(ctx), `DELETE FROM ai_upload_staging_scopes WHERE staging_scope_id = ?`, scope.StagingScopeID); err != nil {
			return nil, 0, err
		}
	}
	cleanup := make([]UploadRecord, 0, len(candidates))
	for _, rec := range candidates {
		var refs int
		if err := tx.QueryRowContext(ctxOrBackground(ctx), `SELECT COUNT(1) FROM ai_upload_refs WHERE endpoint_id = ? AND upload_id = ?`, rec.EndpointID, rec.UploadID).Scan(&refs); err != nil {
			return nil, 0, err
		}
		if refs != 0 {
			continue
		}
		if _, err := tx.ExecContext(ctxOrBackground(ctx), `UPDATE ai_uploads SET state = ?, delete_after_unix_ms = ? WHERE endpoint_id = ? AND upload_id = ?`, UploadStateDeleting, nowUnixMs, rec.EndpointID, rec.UploadID); err != nil {
			return nil, 0, err
		}
		rec.State = UploadStateDeleting
		rec.DeleteAfterUnixMs = nowUnixMs
		cleanup = append(cleanup, rec)
	}
	if err := tx.Commit(); err != nil {
		return nil, 0, err
	}
	return cleanup, len(scopes), nil
}

// BindDraftUploadStagingToThread binds one unadmitted draft to an authorized
// thread. Its existing scope remains the sole authority for in-flight uploads.
func (s *Store) BindDraftUploadStagingToThread(ctx context.Context, scope UploadStagingScope, threadID string) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	scope = normalizeUploadStagingScope(scope)
	tx, err := s.db.BeginTx(ctxOrBackground(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	current, err := loadUploadStagingScopeRow(tx.QueryRowContext(ctxOrBackground(ctx), `SELECT staging_scope_id, endpoint_id, owner_user_hash, target_id, capability_hash, expires_at_unix_ms FROM ai_upload_staging_scopes WHERE staging_scope_id = ?`, scope.StagingScopeID))
	if err != nil || current.EndpointID != scope.EndpointID || current.OwnerUserHash != scope.OwnerUserHash || current.CapabilityHash != scope.CapabilityHash || current.ExpiresAtUnixMs <= time.Now().UnixMilli() {
		return errors.New("upload staging scope is unavailable")
	}
	if err := requireThreadWritableTx(ctxOrBackground(ctx), tx, scope.EndpointID, threadID); err != nil {
		return err
	}
	if current.TargetID == threadID {
		return tx.Commit()
	}
	if current.TargetID != scope.TargetID {
		return errors.New("upload staging target changed")
	}
	var existing int
	if err := tx.QueryRowContext(ctxOrBackground(ctx), `SELECT COUNT(*) FROM ai_thread_settings WHERE thread_id = ?`, current.TargetID).Scan(&existing); err != nil {
		return err
	}
	if existing != 0 {
		return errors.New("only an unadmitted draft staging scope may be bound")
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `UPDATE ai_upload_staging_scopes SET target_id = ? WHERE staging_scope_id = ?`, threadID, scope.StagingScopeID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `UPDATE ai_upload_refs SET target_id = ? WHERE endpoint_id = ? AND ref_kind = ? AND ref_id = ?`, threadID, scope.EndpointID, UploadRefKindStaging, stagingUploadRefID(scope.OwnerUserHash, scope.StagingScopeID)); err != nil {
		return err
	}
	return tx.Commit()
}
