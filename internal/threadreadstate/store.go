package threadreadstate

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

const SurfaceFlower = "flower"

type Store struct{ db *sql.DB }

var ErrThreadRetired = errors.New("thread read state retired")

type Record struct {
	ThreadID                 string
	LastSeenActivityRevision int64
	UpdatedAtUnixMs          int64
}

type FlowerSnapshot struct{ ActivityRevision int64 }

func Open(path string) (*Store, error) {
	db, err := sqliteutil.Open(path, schemaSpec())
	if err != nil {
		return nil, err
	}
	return &Store{db: db}, nil
}

func OpenMemory() (*Store, error) {
	db, err := sqliteutil.OpenMemory(schemaSpec())
	if err != nil {
		return nil, err
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}

func (s *Store) ReadFlower(ctx context.Context, endpointID string, threadIDs []string) (map[string]Record, error) {
	if s == nil || s.db == nil || strings.TrimSpace(endpointID) == "" {
		return nil, errors.New("missing read state store or endpoint")
	}
	records := make(map[string]Record, len(threadIDs))
	if len(threadIDs) == 0 {
		return records, nil
	}
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	for start := 0; start < len(threadIDs); start += 256 {
		batch := threadIDs[start:min(start+256, len(threadIDs))]
		args := make([]any, 0, len(batch)+2)
		for _, id := range batch {
			if strings.TrimSpace(id) == "" {
				return nil, errors.New("missing thread id")
			}
			args = append(args, id)
		}
		args = append(args, endpointID, endpointID)
		query := `WITH requested(id) AS (VALUES ` + strings.TrimSuffix(strings.Repeat("(?),", len(batch)), ",") + `) SELECT requested.id,COALESCE(r.last_seen_activity_revision,0),COALESCE(r.updated_at_unix_ms,0),t.thread_id IS NOT NULL FROM requested LEFT JOIN thread_read_state r ON r.endpoint_id=? AND r.surface='flower' AND r.thread_id=requested.id LEFT JOIN thread_read_state_retirements t ON t.endpoint_id=? AND t.surface='flower' AND t.thread_id=requested.id`
		rows, err := tx.QueryContext(ctx, query, args...)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var row Record
			var retired bool
			if err := rows.Scan(&row.ThreadID, &row.LastSeenActivityRevision, &row.UpdatedAtUnixMs, &retired); err != nil {
				rows.Close()
				return nil, err
			}
			if retired {
				rows.Close()
				return nil, ErrThreadRetired
			}
			records[row.ThreadID] = row
		}
		if err := errors.Join(rows.Err(), rows.Close()); err != nil {
			return nil, err
		}
	}
	return records, tx.Commit()
}

func (s *Store) AdvanceFlower(ctx context.Context, endpointID, threadID string, snapshot FlowerSnapshot) (Record, bool, error) {
	if s == nil || s.db == nil || strings.TrimSpace(endpointID) == "" || strings.TrimSpace(threadID) == "" || snapshot.ActivityRevision < 0 {
		return Record{}, false, errors.New("invalid read confirmation")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Record{}, false, err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, `INSERT INTO thread_read_state(endpoint_id,surface,thread_id,last_seen_activity_revision,updated_at_unix_ms)
SELECT ?, 'flower', ?, ?, ? WHERE ?>0 AND NOT EXISTS(SELECT 1 FROM thread_read_state_retirements WHERE endpoint_id=? AND surface='flower' AND thread_id=?)
ON CONFLICT(endpoint_id,surface,thread_id) DO UPDATE SET last_seen_activity_revision=excluded.last_seen_activity_revision,updated_at_unix_ms=excluded.updated_at_unix_ms WHERE excluded.last_seen_activity_revision>thread_read_state.last_seen_activity_revision`, endpointID, threadID, snapshot.ActivityRevision, time.Now().UnixMilli(), snapshot.ActivityRevision, endpointID, threadID)
	if err != nil {
		return Record{}, false, err
	}
	changes, err := result.RowsAffected()
	if err != nil {
		return Record{}, false, err
	}
	var retired bool
	record := Record{ThreadID: threadID}
	err = tx.QueryRowContext(ctx, `SELECT COALESCE(r.last_seen_activity_revision,0),COALESCE(r.updated_at_unix_ms,0),t.thread_id IS NOT NULL FROM (SELECT ? endpoint,? thread) k LEFT JOIN thread_read_state r ON r.endpoint_id=k.endpoint AND r.surface='flower' AND r.thread_id=k.thread LEFT JOIN thread_read_state_retirements t ON t.endpoint_id=k.endpoint AND t.surface='flower' AND t.thread_id=k.thread`, endpointID, threadID).Scan(&record.LastSeenActivityRevision, &record.UpdatedAtUnixMs, &retired)
	if err != nil {
		return Record{}, false, err
	}
	if retired {
		return Record{}, false, ErrThreadRetired
	}
	if err := tx.Commit(); err != nil {
		return Record{}, false, err
	}
	return record, changes != 0, nil
}

func (s *Store) RetireFlowerThreadReadState(ctx context.Context, endpointID, threadID string) error {
	if s == nil || s.db == nil || strings.TrimSpace(endpointID) == "" || strings.TrimSpace(threadID) == "" {
		return errors.New("invalid retired thread")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `INSERT INTO thread_read_state_retirements(endpoint_id,surface,thread_id,retired_at_unix_ms) VALUES(?,'flower',?,?) ON CONFLICT(endpoint_id,surface,thread_id) DO NOTHING`, endpointID, threadID, time.Now().UnixMilli()); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM thread_read_state WHERE endpoint_id=? AND surface='flower' AND thread_id=?`, endpointID, threadID); err != nil {
		return err
	}
	return tx.Commit()
}
