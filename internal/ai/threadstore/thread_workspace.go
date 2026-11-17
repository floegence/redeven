package threadstore

import (
	"context"
	"database/sql"
)

func addThreadWorkspaceTx(tx *sql.Tx) error {
	_, err := tx.Exec(`
ALTER TABLE ai_thread_settings ADD COLUMN workspace_ready INTEGER NOT NULL DEFAULT 0 CHECK(workspace_ready IN (0, 1));
ALTER TABLE ai_flower_execution_authority ADD COLUMN thread_workspace INTEGER NOT NULL DEFAULT 0 CHECK(thread_workspace IN (0, 1));
`)
	return err
}

// Released executions retain their original directory semantics. New admission
// opts in explicitly; neither migration nor recovery reinterprets pending effects.
func migrateThreadstoreV13ToV14(tx *sql.Tx) error {
	if err := verifyProductSchemaVersion(tx, 13); err != nil {
		return err
	}
	if err := addThreadWorkspaceTx(tx); err != nil {
		return err
	}
	return verifyProductSchemaVersion(tx, 14)
}

// MarkWorkspaceReady is published only after the owned directories exist.
// This distinguishes first preparation from lost files on subsequent execution.
func (s *Store) MarkWorkspaceReady(ctx context.Context, endpoint, thread string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	revision, err := nextThreadSettingsRevisionTx(ctx, tx, endpoint, thread)
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE ai_thread_settings SET workspace_ready = 1, settings_updated_at_unix_ms = ? WHERE endpoint_id = ? AND thread_id = ? AND workspace_ready = 0`, revision, endpoint, thread); err != nil {
		return err
	}
	return tx.Commit()
}
