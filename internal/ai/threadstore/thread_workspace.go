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

// Historical v14 edge. The v15 edge below removes its execution-mode flag;
// directory readiness remains separate from canonical execution receipts.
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

// Directory placement is host policy, independent of an execution receipt.
// Retain the project selection and every receipt; remove the obsolete mode.
func dropExecutionWorkspaceModeTx(tx *sql.Tx) error {
	_, err := tx.Exec(`ALTER TABLE ai_flower_execution_authority DROP COLUMN thread_workspace;
CREATE INDEX idx_ai_thread_workspaces_unprepared ON ai_thread_settings(thread_id) WHERE workspace_ready = 0;`)
	return err
}
func migrateThreadstoreV14ToV15(tx *sql.Tx) error {
	if err := verifyProductSchemaVersion(tx, 14); err != nil {
		return err
	}
	if err := dropExecutionWorkspaceModeTx(tx); err != nil {
		return err
	}
	return verifyProductSchemaVersion(tx, 15)
}

func addWorkingDirBindingTx(tx *sql.Tx) error {
	_, err := tx.Exec(`ALTER TABLE ai_thread_settings ADD COLUMN working_dir_bound INTEGER NOT NULL DEFAULT 0 CHECK (working_dir_bound = 0 OR (working_dir_bound = 1 AND working_dir <> ''))`)
	return err
}

func migrateThreadstoreV15ToV16(tx *sql.Tx) error {
	if err := verifyProductSchemaVersion(tx, 15); err != nil {
		return err
	}
	if err := addWorkingDirBindingTx(tx); err != nil {
		return err
	}
	return verifyProductSchemaVersion(tx, 16)
}

// UnpreparedWorkspaces returns only outstanding one-time directory preparation.
func (s *Store) UnpreparedWorkspaces(ctx context.Context) ([]ThreadSettings, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT endpoint_id, thread_id FROM ai_thread_settings WHERE workspace_ready = 0 ORDER BY thread_id LIMIT 100`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ThreadSettings
	for rows.Next() {
		var item ThreadSettings
		if err := rows.Scan(&item.EndpointID, &item.ThreadID); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}
