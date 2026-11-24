package threadstore

import (
	"context"
	"database/sql"
)

func addSidebarInteraction(tx *sql.Tx) error {
	_, err := tx.Exec(`ALTER TABLE ai_thread_settings ADD COLUMN interaction_at_unix_ms INTEGER NOT NULL DEFAULT 0 CHECK(interaction_at_unix_ms >= 0);
CREATE INDEX idx_ai_thread_settings_sidebar ON ai_thread_settings(endpoint_id, namespace_public_id, pin_rank DESC, MAX(interaction_at_unix_ms, settings_created_at_unix_ms) DESC, thread_id) WHERE parent_thread_id = '';`)
	return err
}

func migrateSidebarInteraction(tx *sql.Tx) error {
	if err := verifyProductSchemaVersion(tx, 16); err != nil {
		return err
	}
	if err := addSidebarInteraction(tx); err != nil {
		return err
	}
	return verifyProductSchemaVersion(tx, 17)
}

func (s *Store) AdvanceSidebarInteraction(ctx context.Context, endpoint, thread string, at int64) (bool, error) {
	result, err := s.db.ExecContext(ctx, `UPDATE ai_thread_settings SET interaction_at_unix_ms = ? WHERE endpoint_id = ? AND thread_id = ? AND interaction_at_unix_ms < ?`, at, endpoint, thread, at)
	if err != nil {
		return false, err
	}
	count, err := result.RowsAffected()
	return count > 0, err
}
