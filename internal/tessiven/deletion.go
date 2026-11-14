package tessiven

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

// DeletionState is a durable retry boundary, not a second canvas identity.
func (s *Service) DeletionState(ctx context.Context, id string) (string, error) {
	var state string
	err := s.db.QueryRowContext(ctx, `SELECT state FROM canvas_deletions WHERE canvas_id=?`, id).Scan(&state)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return state, err
}

// BeginDelete freezes writes while the owner removes conversations through Floret.
// A retry may only resume the same version originally confirmed by the user.
func (s *Service) BeginDelete(ctx context.Context, id string, expected int64, threads ...string) error {
	if strings.TrimSpace(id) == "" || expected <= 0 {
		return ErrInvalidRequest
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var revision int64
	err = tx.QueryRowContext(ctx, `SELECT expected_version FROM canvas_deletions WHERE canvas_id=?`, id).Scan(&revision)
	if err == nil {
		if revision != expected {
			return ErrConflict
		}
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	err = tx.QueryRowContext(ctx, `SELECT latest_version FROM canvases WHERE id=?`, id).Scan(&revision)
	if err != nil {
		return notFound(err)
	}
	if revision != expected {
		return ErrConflict
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO canvas_deletions(canvas_id,expected_version,state) VALUES(?,?,'deleting')`, id, expected); err != nil {
		return err
	}
	for _, thread := range threads {
		if _, err = tx.ExecContext(ctx, `INSERT INTO canvas_deletion_threads(canvas_id,thread_id) VALUES(?,?)`, id, thread); err != nil {
			return err
		}
	}
	var missing int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM flower_threads f WHERE f.canvas_id=? AND NOT EXISTS(SELECT 1 FROM canvas_deletion_threads d WHERE d.canvas_id=f.canvas_id AND d.thread_id=f.thread_id)`, id).Scan(&missing); err != nil {
		return err
	}
	if missing != 0 {
		return ErrFlowerThreadReferenced
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	s.publish()
	return nil
}

// CompleteDelete is called only after canonical conversation cleanup succeeds.
// All document data is removed atomically; opaque receipts prevent resurrection.
func (s *Service) CompleteDelete(ctx context.Context, id string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var state string
	if err = tx.QueryRowContext(ctx, `SELECT state FROM canvas_deletions WHERE canvas_id=?`, id).Scan(&state); err != nil {
		return notFound(err)
	}
	if state == "deleted" {
		return nil
	}
	for _, statement := range []string{
		`UPDATE requests SET result_json=json_object('deleted_canvas_id',?) WHERE json_extract(result_json,'$.canvas.id')=?`,
		`DELETE FROM flower_threads WHERE canvas_id=?`,
		`DELETE FROM canvas_deletion_threads WHERE canvas_id=?`,
		`DELETE FROM versions WHERE canvas_id=?`,
		`DELETE FROM canvases WHERE id=?`,
		`UPDATE canvas_deletions SET state='deleted' WHERE canvas_id=?`,
	} {
		args := []any{id}
		if strings.HasPrefix(statement, "UPDATE requests") {
			args = append(args, id)
		}
		if _, err = tx.ExecContext(ctx, statement, args...); err != nil {
			return err
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	s.publish()
	return nil
}

// DeleteWithoutConversations permits library cleanup when AI is not configured.
func (s *Service) DeleteWithoutConversations(ctx context.Context, id string, expected int64) error {
	ids, err := s.FlowerThreadIDs(ctx, id)
	if err != nil {
		return err
	}
	if len(ids) > 0 {
		return ErrFlowerThreadReferenced
	}
	if err = s.BeginDelete(ctx, id, expected); err != nil {
		return err
	}
	return s.CompleteDelete(ctx, id)
}

func (s *Service) DeletionThreadIDs(ctx context.Context, id string) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT thread_id FROM canvas_deletion_threads WHERE canvas_id=? ORDER BY thread_id`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var thread string
		if err := rows.Scan(&thread); err != nil {
			return nil, err
		}
		ids = append(ids, thread)
	}
	return ids, rows.Err()
}
