package threadstore

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

func requireThreadWritableTx(ctx context.Context, tx *sql.Tx, endpointID, threadID string) error {
	if tx == nil {
		return errors.New("store not initialized")
	}
	var found int
	endpointID, threadID = strings.TrimSpace(endpointID), strings.TrimSpace(threadID)
	err := tx.QueryRowContext(ctxOrBackground(ctx), `SELECT 1 FROM ai_thread_settings WHERE endpoint_id = ? AND thread_id = ? AND side_of_thread_id = ?`, endpointID, threadID, scopedSideParent(ctx, endpointID, threadID)).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return sql.ErrNoRows
	}
	return err
}

func nextThreadSettingsRevisionTx(ctx context.Context, tx *sql.Tx, endpointID, threadID string) (int64, error) {
	if tx == nil {
		return 0, errors.New("store not initialized")
	}
	var current int64
	err := tx.QueryRowContext(
		ctxOrBackground(ctx),
		`SELECT settings_updated_at_unix_ms FROM ai_thread_settings WHERE endpoint_id = ? AND thread_id = ?`,
		strings.TrimSpace(endpointID),
		strings.TrimSpace(threadID),
	).Scan(&current)
	if err != nil {
		return 0, err
	}
	next := time.Now().UnixMilli()
	if next <= current {
		next = current + 1
	}
	if next <= current {
		return 0, errors.New("thread settings revision overflow")
	}
	return next, nil
}

// RequireThreadSettingsWritable verifies product catalog ownership only.
// Floret owns thread lifecycle and deletion tombstones.
func (s *Store) RequireThreadSettingsWritable(ctx context.Context, endpointID, threadID string) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	if endpointID == "" || threadID == "" {
		return errors.New("invalid thread identity")
	}
	var found int
	err := s.db.QueryRowContext(ctxOrBackground(ctx), `SELECT 1 FROM ai_thread_settings WHERE endpoint_id = ? AND thread_id = ? AND side_of_thread_id = ?`, endpointID, threadID, scopedSideParent(ctx, endpointID, threadID)).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return sql.ErrNoRows
	}
	return err
}

// DeleteThreadProductData removes only Redeven-owned catalog and attachment
// rows. The caller deletes the canonical Floret thread first.
func (s *Store) DeleteThreadProductData(ctx context.Context, endpointID, threadID string) error {
	if s == nil || s.db == nil {
		return errors.New("store not initialized")
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	if endpointID == "" || threadID == "" {
		return errors.New("invalid thread identity")
	}
	tx, err := s.db.BeginTx(ctxOrBackground(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireThreadWritableTx(ctx, tx, endpointID, threadID); errors.Is(err, sql.ErrNoRows) {
		return nil
	} else if err != nil {
		return err
	}
	var ambiguous bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM ai_thread_settings WHERE thread_id = ? AND endpoint_id <> ?)`, threadID, endpointID).Scan(&ambiguous); err != nil {
		return err
	}
	if ambiguous {
		return ErrCanonicalThreadSettingsConflict
	}
	if err := releaseOtherThreadUploadsTx(ctx, tx, endpointID, threadID); err != nil {
		return err
	}
	if _, err := prepareUploadCleanupForThreadTx(ctxOrBackground(ctx), tx, endpointID, threadID, time.Now().UnixMilli()); err != nil {
		return err
	}
	if err := deleteThreadScopedRowsTx(ctxOrBackground(ctx), tx, endpointID, threadID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctxOrBackground(ctx), `DELETE FROM ai_thread_settings WHERE endpoint_id = ? AND thread_id = ?`, endpointID, threadID); err != nil {
		return err
	}
	return tx.Commit()
}
