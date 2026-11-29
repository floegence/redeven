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
	return s.AdoptCanonicalRootWithUploads(ctx, settings, nil)
}

// AdoptCanonicalRootWithUploads publishes product ownership and retained upload
// claims together. Callers must supply only canonical fork attachments.
func (s *Store) AdoptCanonicalRootWithUploads(ctx context.Context, settings ThreadSettings, uploadIDs []string) error {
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
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var existing ThreadSettings
	err = scanThreadRow(tx.QueryRowContext(ctx, fmt.Sprintf(`SELECT %s FROM ai_thread_settings WHERE thread_id = ? ORDER BY endpoint_id LIMIT 1`, threadSelectColumnsSQL), settings.ThreadID), &existing)
	switch {
	case err == nil:
		if existing.ThreadID == settings.ThreadID && existing.ParentThreadID == settings.ParentThreadID && existing.EndpointID == settings.EndpointID && existing.NamespacePublicID == settings.NamespacePublicID &&
			existing.ModelID == settings.ModelID && existing.ReasoningSelectionJSON == settings.ReasoningSelectionJSON &&
			existing.PermissionType == settings.PermissionType && existing.WorkingDir == settings.WorkingDir && existing.WorkingDirBound == settings.WorkingDirBound {
			if err := bindUploadsToRefTx(ctx, tx, settings.EndpointID, settings.ThreadID, UploadRefKindThread, settings.ThreadID, uploadIDs, "", "", ""); err != nil {
				return err
			}
			return tx.Commit()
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
		pinned_at_unix_ms, settings_created_at_unix_ms, settings_updated_at_unix_ms, owner_root_id
	) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`, settings.ThreadID, settings.ParentThreadID, settings.EndpointID,
		settings.NamespacePublicID, settings.ModelID, settings.ReasoningSelectionJSON, settings.PermissionType, settings.WorkingDir, settings.WorkspaceReady, settings.WorkingDirBound,
		now, now, rootID)
	if err != nil {
		return err
	}
	if err := bindUploadsToRefTx(ctx, tx, settings.EndpointID, settings.ThreadID, UploadRefKindThread, settings.ThreadID, uploadIDs, "", "", ""); err != nil {
		return err
	}
	return tx.Commit()
}
