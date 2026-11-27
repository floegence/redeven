package threadstore

import (
	"context"
	"database/sql"
	"strings"
)

func addSideThreadOwnership(tx *sql.Tx) error {
	_, err := tx.Exec(`ALTER TABLE ai_thread_settings ADD COLUMN side_of_thread_id TEXT NOT NULL DEFAULT '' CHECK(side_of_thread_id = '' OR (side_of_thread_id <> thread_id AND parent_thread_id = '' AND pin_rank = 0 AND pinned_at_unix_ms = 0));
DROP INDEX idx_ai_thread_settings_sidebar;
CREATE INDEX idx_ai_thread_settings_sidebar ON ai_thread_settings(endpoint_id, namespace_public_id, pin_rank DESC, MAX(interaction_at_unix_ms, settings_created_at_unix_ms) DESC, thread_id) WHERE parent_thread_id = '' AND side_of_thread_id = '';
CREATE INDEX idx_ai_thread_settings_side ON ai_thread_settings(endpoint_id, namespace_public_id, side_of_thread_id, MAX(interaction_at_unix_ms, settings_created_at_unix_ms) DESC, thread_id) WHERE side_of_thread_id <> '';
CREATE TRIGGER trg_ai_thread_settings_side_parent BEFORE INSERT ON ai_thread_settings WHEN NEW.side_of_thread_id <> '' AND NOT EXISTS (SELECT 1 FROM ai_thread_settings WHERE thread_id = NEW.side_of_thread_id AND endpoint_id = NEW.endpoint_id AND namespace_public_id = NEW.namespace_public_id AND parent_thread_id = '' AND side_of_thread_id = '') BEGIN SELECT RAISE(ABORT, 'invalid side conversation parent'); END;
CREATE TRIGGER trg_ai_thread_settings_side_immutable BEFORE UPDATE ON ai_thread_settings WHEN OLD.side_of_thread_id <> NEW.side_of_thread_id BEGIN SELECT RAISE(ABORT, 'immutable side conversation parent'); END;
CREATE TRIGGER trg_ai_thread_settings_side_restrict_delete BEFORE DELETE ON ai_thread_settings WHEN EXISTS (SELECT 1 FROM ai_thread_settings WHERE endpoint_id = OLD.endpoint_id AND namespace_public_id = OLD.namespace_public_id AND side_of_thread_id = OLD.thread_id) BEGIN SELECT RAISE(ABORT, 'parent owns side conversations'); END;`)
	return err
}

func migrateThreadstoreV19ToV20(tx *sql.Tx) error {
	if err := verifyProductSchemaVersion(tx, 19); err != nil {
		return err
	}
	if err := addSideThreadOwnership(tx); err != nil {
		return err
	}
	return verifyProductSchemaVersion(tx, 20)
}

type sideThreadScopeKey struct{}

func addSidePrincipal(tx *sql.Tx) error {
	_, err := tx.Exec(`ALTER TABLE ai_thread_settings ADD COLUMN side_user_public_id TEXT NOT NULL DEFAULT '' CHECK (side_user_public_id = '' OR side_of_thread_id <> '');
CREATE TRIGGER trg_ai_thread_settings_side_user_insert BEFORE INSERT ON ai_thread_settings WHEN NEW.side_of_thread_id <> '' AND NEW.side_user_public_id = '' BEGIN SELECT RAISE(ABORT, 'missing side conversation user'); END;
CREATE TRIGGER trg_ai_thread_settings_side_user_immutable BEFORE UPDATE OF side_user_public_id ON ai_thread_settings WHEN OLD.side_user_public_id <> '' AND NEW.side_user_public_id <> OLD.side_user_public_id BEGIN SELECT RAISE(ABORT, 'immutable side conversation user'); END;`)
	return err
}

func migrateSidePrincipal(tx *sql.Tx) error {
	if err := verifyProductSchemaVersion(tx, 20); err != nil {
		return err
	}
	if err := addSidePrincipal(tx); err != nil {
		return err
	}
	return verifyProductSchemaVersion(tx, 21)
}

// Only legacy membership with an exact canonical first-send key can be
// attributed. Never infer the user from a channel, title, or later turn.
func (s *Store) RecoverSidePrincipal(ctx context.Context, endpoint, namespace, parent, child, user, firstKey string) (bool, error) {
	if user == "" || scopedSideParent(ctx, endpoint, child) != parent || parent == "" {
		return false, sql.ErrNoRows
	}
	r, err := s.db.ExecContext(ctx, `UPDATE ai_thread_settings SET side_user_public_id = ? WHERE endpoint_id = ? AND namespace_public_id = ? AND thread_id = ? AND side_of_thread_id = ? AND side_user_public_id IN ('', ?) AND EXISTS (SELECT 1 FROM ai_flower_execution_authority WHERE request_key = ? AND thread_id = ? AND endpoint_id = ? AND namespace_public_id = ? AND user_public_id = ?)`, user, endpoint, namespace, child, parent, user, firstKey, child, endpoint, namespace, user)
	if err != nil {
		return false, err
	}
	n, err := r.RowsAffected()
	return n == 1, err
}

type sideThreadScope struct{ endpoint, parent, child string }

// BindSideThread checks exact product membership. The caller separately
// authenticates the session and authorizes the parent for this operation.
func (s *Store) BindSideThread(ctx context.Context, endpoint, namespace, parent, child string) (context.Context, error) {
	if s == nil || s.db == nil || ctx == nil || strings.TrimSpace(parent) == "" || strings.TrimSpace(child) == "" || namespace == "" || endpoint == "" || parent == child {
		return nil, sql.ErrNoRows
	}
	var one int
	err := s.db.QueryRowContext(ctx, `SELECT 1 FROM ai_thread_settings AS child JOIN ai_thread_settings AS parent ON parent.thread_id = child.side_of_thread_id AND parent.endpoint_id = child.endpoint_id AND parent.namespace_public_id = child.namespace_public_id WHERE child.endpoint_id = ? AND child.namespace_public_id = ? AND child.side_of_thread_id = ? AND child.thread_id = ? AND parent.parent_thread_id = '' AND parent.side_of_thread_id = ''`, endpoint, namespace, parent, child).Scan(&one)
	if err != nil {
		return nil, err
	}
	return context.WithValue(ctx, sideThreadScopeKey{}, sideThreadScope{endpoint, parent, child}), nil
}

func scopedSideParent(ctx context.Context, endpoint, child string) string {
	if ctx != nil {
		scope, ok := ctx.Value(sideThreadScopeKey{}).(sideThreadScope)
		if ok && scope.endpoint == endpoint && scope.child == child {
			return scope.parent
		}
	}
	return ""
}

// SideSettingsPage reads candidates only. The service separately checks
// canonical acceptance before publishing any row or returning a cursor.
func (s *Store) SideSettingsPage(ctx context.Context, endpoint, namespace, parent, user string, afterAt int64, afterID string, limit int) ([]ThreadSettings, error) {
	if s == nil || s.db == nil || endpoint == "" || namespace == "" || parent == "" || limit < 1 || limit > 201 {
		return nil, sql.ErrNoRows
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+threadSelectColumnsSQL+` FROM ai_thread_settings WHERE endpoint_id = ? AND namespace_public_id = ? AND side_of_thread_id = ? AND side_user_public_id IN ('', ?) AND side_of_thread_id <> '' AND (MAX(interaction_at_unix_ms,settings_created_at_unix_ms) < ? OR (MAX(interaction_at_unix_ms,settings_created_at_unix_ms) = ? AND thread_id > ?)) ORDER BY MAX(interaction_at_unix_ms,settings_created_at_unix_ms) DESC,thread_id LIMIT ?`, endpoint, namespace, parent, user, afterAt, afterAt, afterID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var page []ThreadSettings
	for rows.Next() {
		var t ThreadSettings
		if err := scanThreadRow(rows, &t); err != nil {
			return nil, err
		}
		page = append(page, t)
	}
	return page, rows.Err()
}
