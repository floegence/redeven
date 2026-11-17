package pluginflower

import (
	"context"
	"database/sql"
	"errors"
)

// RecordDeletionThreads seals the exact canonical subtree before deletion. It
// contains no history; it keeps product cleanup recoverable after Floret removes
// the parent relation and after some product settings have already been removed.
func (s *Store) RecordDeletionThreads(ctx context.Context, owner Owner, bindingID, id string, threads []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.Conversation(ctx, owner, bindingID, id)
	if err != nil {
		return err
	}
	if c.Lifecycle != "deleting" || c.ThreadID == "" || len(threads) == 0 {
		return ErrConflict
	}
	seen := map[string]bool{}
	for _, thread := range threads {
		if thread == "" || seen[thread] {
			return ErrInvalid
		}
		seen[thread] = true
	}
	if !seen[c.ThreadID] {
		return ErrInvalid
	}
	existing, err := s.DeletionThreads(ctx, owner, bindingID, id)
	if err != nil {
		return err
	}
	if len(existing) > 0 {
		if len(existing) != len(threads) {
			return ErrConflict
		}
		for _, thread := range existing {
			if !seen[thread] {
				return ErrConflict
			}
		}
		return nil
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, thread := range threads {
		if _, err := tx.ExecContext(ctx, `INSERT INTO deletion_threads(conversation_id,thread_id) VALUES(?,?)`, id, thread); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) DeletionThreads(ctx context.Context, owner Owner, bindingID, id string) ([]string, error) {
	if _, err := s.Conversation(ctx, owner, bindingID, id); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT thread_id FROM deletion_threads WHERE conversation_id=? ORDER BY thread_id`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// A retained deletion member remains private even after partial catalog cleanup
// has removed an intermediate parent. Only the canonical owner can retire it.
func (s *Store) DeletionThreadOwner(ctx context.Context, threadID string) (Binding, Conversation, error) {
	var conversationID, bindingID string
	err := s.db.QueryRowContext(ctx, `SELECT c.id,c.binding_id FROM deletion_threads d JOIN conversations c ON c.id=d.conversation_id WHERE d.thread_id=?`, threadID).Scan(&conversationID, &bindingID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			err = ErrUnavailable
		}
		return Binding{}, Conversation{}, err
	}
	b, err := scanBinding(s.db.QueryRowContext(ctx, `SELECT `+bindingColumns+` FROM bindings WHERE id=?`, bindingID))
	if err != nil {
		return b, Conversation{}, err
	}
	c, err := s.Conversation(ctx, b.Owner, bindingID, conversationID)
	return b, c, err
}
