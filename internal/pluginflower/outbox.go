package pluginflower

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

// OutboxRecord preserves the caller's immutable submission identity and input.
// It is not evidence of canonical admission or an authorization to replay.
type OutboxRecord struct {
	RequestID string          `json:"request_id"`
	Revision  int64           `json:"revision"`
	Value     json.RawMessage `json:"value"`
}

func (s *Store) Outbox(ctx context.Context, owner Owner, binding string) ([]OutboxRecord, error) {
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT request_id,revision,value_json FROM transport_outbox WHERE binding_id=? AND value_json<>'{}' ORDER BY request_id`, binding)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []OutboxRecord{}
	for rows.Next() {
		var record OutboxRecord
		var value string
		if err := rows.Scan(&record.RequestID, &record.Revision, &value); err != nil {
			return nil, err
		}
		record.Value = json.RawMessage(value)
		out = append(out, record)
	}
	return out, rows.Err()
}

func (s *Store) UpdateOutbox(ctx context.Context, owner Owner, binding string, records []OutboxRecord) ([]OutboxRecord, error) {
	if len(records) == 0 || len(records) > 128 {
		return nil, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return nil, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	seen := map[string]bool{}
	out := make([]OutboxRecord, 0, len(records))
	for _, record := range records {
		if !validDraftKey(record.RequestID) || record.Revision < 0 || seen[record.RequestID] {
			return nil, ErrInvalid
		}
		seen[record.RequestID] = true
		value, err := canonicalObject(record.Value, 256<<10)
		if err != nil {
			return nil, err
		}
		var revision int64
		var previous, previousThread string
		err = tx.QueryRowContext(ctx, `SELECT revision,value_json,thread_id FROM transport_outbox WHERE binding_id=? AND request_id=?`, binding, record.RequestID).Scan(&revision, &previous, &previousThread)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if revision != record.Revision {
			if revision == record.Revision+1 && previous == string(value) {
				out = append(out, OutboxRecord{record.RequestID, revision, value})
				continue
			}
			return nil, ErrConflict
		}
		thread := previousThread
		if string(value) != "{}" {
			// A tombstone cannot be resurrected by a late or stale renderer.
			if revision > 0 && previous == "{}" {
				return nil, ErrConflict
			}
			var envelope struct {
				RequestID      string `json:"requestId"`
				ThreadID       string `json:"threadId"`
				ParentThreadID string `json:"parentThreadId"`
				Input          struct {
					RequestID string `json:"client_request_id"`
					ThreadID  string `json:"thread_id"`
				} `json:"input"`
			}
			if json.Unmarshal(value, &envelope) != nil || envelope.RequestID != record.RequestID || envelope.Input.RequestID != record.RequestID || envelope.ThreadID == "" {
				return nil, ErrInvalid
			}
			thread = envelope.Input.ThreadID
			if envelope.ParentThreadID != "" {
				thread = envelope.ParentThreadID
			}
			if previousThread != "" && thread != previousThread {
				return nil, ErrConflict
			}
			if thread != "" {
				var count int
				if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM conversations WHERE binding_id=? AND thread_id=? AND lifecycle IN ('active','archived')`, binding, thread).Scan(&count); err != nil {
					return nil, err
				}
				if count != 1 || envelope.ThreadID != envelope.Input.ThreadID {
					return nil, ErrUnavailable
				}
			}
		}
		record.Revision++
		record.Value = value
		if _, err := tx.ExecContext(ctx, `INSERT INTO transport_outbox VALUES(?,?,?,?,?,?) ON CONFLICT(binding_id,request_id) DO UPDATE SET thread_id=excluded.thread_id,revision=excluded.revision,value_json=excluded.value_json,updated_at=excluded.updated_at`, binding, record.RequestID, thread, record.Revision, string(value), time.Now().UnixMilli()); err != nil {
			return nil, err
		}
		out = append(out, record)
	}
	var count, size, global int
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(CASE WHEN value_json<>'{}' THEN 1 ELSE 0 END),0),COALESCE(SUM(length(value_json)),0) FROM transport_outbox WHERE binding_id=?`, binding).Scan(&count, &size); err != nil {
		return nil, err
	}
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(length(value_json)),0) FROM transport_outbox`).Scan(&global); err != nil {
		return nil, err
	}
	if count > 128 || size > 8<<20 || global > 64<<20 {
		return nil, errors.New("Flower send recovery storage quota exceeded")
	}
	return out, tx.Commit()
}

func (s *Store) ConversationByKey(ctx context.Context, owner Owner, binding, key string) (*Conversation, error) {
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return nil, err
	}
	c, err := scanConversation(s.db.QueryRowContext(ctx, `SELECT `+conversationColumns+` FROM conversations WHERE binding_id=? AND conversation_key=? AND lifecycle<>'deleted'`, binding, key))
	if errors.Is(err, ErrUnavailable) {
		return nil, nil
	}
	return &c, err
}
