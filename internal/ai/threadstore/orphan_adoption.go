package threadstore

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

var ErrCanonicalThreadSettingsConflict = errors.New("canonical thread settings conflict")

func (s *Store) GetThreadSettingsByCanonicalThreadID(ctx context.Context, threadID string) (*ThreadSettings, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" {
		return nil, errors.New("missing canonical thread id")
	}
	var settings ThreadSettings
	err := scanThreadRow(s.db.QueryRowContext(ctxOrBackground(ctx), fmt.Sprintf(`SELECT %s FROM ai_thread_settings WHERE thread_id = ? ORDER BY endpoint_id LIMIT 1`, threadSelectColumnsSQL), threadID), &settings)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &settings, err
}

func (s *Store) AdoptCanonicalRootSettings(ctx context.Context, settings ThreadSettings) error {
	if settings.SideOfThreadID != "" || settings.SideUserPublicID != "" {
		return ErrCanonicalThreadSettingsConflict
	}
	return s.adoptCanonicalRoot(ctx, settings, "", nil)
}

type ForkUpload struct {
	ID, Name, MediaType, Digest string
	SizeBytes                   int64
}

func (s *Store) AdoptCanonicalFork(ctx context.Context, settings ThreadSettings, source string, uploads []ForkUpload) error {
	if (settings.SideOfThreadID == "") != (settings.SideUserPublicID == "") || settings.SideUserPublicID != strings.TrimSpace(settings.SideUserPublicID) || source == "" || source == settings.ThreadID || settings.SideOfThreadID != "" && (settings.SideOfThreadID != source || settings.ParentThreadID != "") {
		return ErrCanonicalThreadSettingsConflict
	}
	return s.adoptCanonicalRoot(ctx, settings, source, uploads)
}

func (s *Store) adoptCanonicalRoot(ctx context.Context, settings ThreadSettings, source string, uploads []ForkUpload) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	ctx = ctxOrBackground(ctx)
	settings.ThreadID = strings.TrimSpace(settings.ThreadID)
	settings.ParentThreadID = strings.TrimSpace(settings.ParentThreadID)
	settings.EndpointID = strings.TrimSpace(settings.EndpointID)
	settings.NamespacePublicID = strings.TrimSpace(settings.NamespacePublicID)
	settings.ModelID = strings.TrimSpace(settings.ModelID)
	settings.ReasoningSelectionJSON = strings.TrimSpace(settings.ReasoningSelectionJSON)
	settings.PermissionType = strings.TrimSpace(settings.PermissionType)
	settings.WorkingDir = strings.TrimSpace(settings.WorkingDir)
	permissionType, err := canonicalPermissionType(settings.PermissionType)
	if err != nil {
		return err
	}
	settings.PermissionType = permissionType
	if settings.ThreadID == "" || settings.EndpointID == "" || settings.NamespacePublicID == "" || settings.ModelID == "" {
		return errors.New("canonical root adoption settings are incomplete")
	}
	// This scope stays inside the transaction. A successful exact match or
	// checked INSERT below must precede the upload binding's own row check.
	if settings.SideOfThreadID != "" {
		ctx = context.WithValue(ctx, sideThreadScopeKey{}, sideThreadScope{settings.EndpointID, settings.SideOfThreadID, settings.ThreadID})
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if source != "" {
		var namespace string
		if err := tx.QueryRowContext(ctx, `SELECT namespace_public_id FROM ai_thread_settings WHERE thread_id = ? AND endpoint_id = ? AND NOT EXISTS (SELECT 1 FROM ai_thread_settings WHERE thread_id = ? AND endpoint_id <> ?)`, source, settings.EndpointID, source, settings.EndpointID).Scan(&namespace); err != nil {
			return err
		}
		if namespace != settings.NamespacePublicID {
			return ErrCanonicalThreadSettingsConflict
		}
	}
	var existing ThreadSettings
	err = scanThreadRow(tx.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM ai_thread_settings WHERE thread_id = ? ORDER BY endpoint_id LIMIT 1`, threadSelectColumnsSQL), settings.ThreadID), &existing)
	switch {
	case err == nil:
		if existing.ThreadID == settings.ThreadID && existing.SideUserPublicID == settings.SideUserPublicID && existing.SideOfThreadID == settings.SideOfThreadID && existing.ParentThreadID == settings.ParentThreadID && existing.EndpointID == settings.EndpointID && existing.NamespacePublicID == settings.NamespacePublicID &&
			existing.ModelID == settings.ModelID && existing.ReasoningSelectionJSON == settings.ReasoningSelectionJSON &&
			existing.PermissionType == settings.PermissionType && existing.WorkingDir == settings.WorkingDir && existing.WorkingDirBound == settings.WorkingDirBound {
			return publishForkUploads(ctx, tx, settings, source, uploads)
		}
		return ErrCanonicalThreadSettingsConflict
	case !errors.Is(err, sql.ErrNoRows):
		return err
	}
	now := time.Now().UnixMilli()
	rootID, err := ownerRootForInsert(ctx, tx, settings)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO ai_thread_settings(
		thread_id, parent_thread_id, endpoint_id, namespace_public_id, model_id, reasoning_selection_json, permission_type, working_dir, workspace_ready, working_dir_bound,
		pinned_at_unix_ms, settings_created_at_unix_ms, settings_updated_at_unix_ms, owner_root_id, side_of_thread_id, side_user_public_id
	) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`, settings.ThreadID, settings.ParentThreadID, settings.EndpointID,
		settings.NamespacePublicID, settings.ModelID, settings.ReasoningSelectionJSON, settings.PermissionType, settings.WorkingDir, settings.WorkspaceReady, settings.WorkingDirBound,
		now, now, rootID, settings.SideOfThreadID, settings.SideUserPublicID)
	if err != nil {
		return err
	}
	return publishForkUploads(ctx, tx, settings, source, uploads)
}

func publishForkUploads(ctx context.Context, tx *sql.Tx, settings ThreadSettings, source string, uploads []ForkUpload) error {
	for _, upload := range uploads {
		var endpoint string
		var stored ForkUpload
		if err := tx.QueryRowContext(ctx, `SELECT u.endpoint_id, u.upload_id, u.name, u.detected_media_type, u.size_bytes, u.content_sha256 FROM ai_upload_refs r JOIN ai_uploads u ON u.upload_id = r.upload_id AND u.endpoint_id = r.endpoint_id
WHERE r.target_id = ? AND r.ref_id = ? AND r.ref_kind = ? AND u.upload_id = ? AND u.state = ?`, source, source, UploadRefKindThread, upload.ID, UploadStateLive).Scan(&endpoint, &stored.ID, &stored.Name, &stored.MediaType, &stored.SizeBytes, &stored.Digest); err != nil {
			return err
		}
		if stored != upload {
			return errors.New("fork attachment descriptor does not match its source")
		}
		if err := bindUploadsInCatalogTx(ctx, tx, settings.EndpointID, endpoint, settings.ThreadID, UploadRefKindThread, settings.ThreadID, []string{upload.ID}, "", "", ""); err != nil {
			return err
		}
	}
	return tx.Commit()
}
