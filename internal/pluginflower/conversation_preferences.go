package pluginflower

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/floegence/redeven/internal/config"
)

// Preferences belong to the business binding and disappear with its lifecycle.
// They never update ordinary Flower defaults or an existing conversation.
type ConversationPreferences struct {
	ModelID          string                                 `json:"model_id,omitempty"`
	WorkingDir       string                                 `json:"working_dir,omitempty"`
	ReasoningByModel map[string]config.AIReasoningSelection `json:"reasoning_by_model"`
	Revision         int64                                  `json:"revision"`
}

func (s *Store) ConversationPreferences(ctx context.Context, owner Owner, binding string) (ConversationPreferences, error) {
	if s.bindings != nil {
		return s.bindings.ConversationPreferences(ctx, owner, binding)
	}
	out := ConversationPreferences{ReasoningByModel: map[string]config.AIReasoningSelection{}}
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return out, err
	}
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT value_json FROM conversation_preferences WHERE binding_id=?`, binding).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	err = json.Unmarshal([]byte(raw), &out)
	return out, err
}

func (s *Store) SaveConversationPreferences(ctx context.Context, owner Owner, binding string, expected int64, next ConversationPreferences) (ConversationPreferences, error) {
	if s.bindings != nil {
		return s.bindings.SaveConversationPreferences(ctx, owner, binding, expected, next)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	current, err := s.ConversationPreferences(ctx, owner, binding)
	if err != nil {
		return current, err
	}
	if expected < 0 || current.Revision != expected {
		return current, ErrConflict
	}
	if len(next.ReasoningByModel) > 128 {
		return current, ErrInvalid
	}
	next.Revision = expected + 1
	raw, err := json.Marshal(next)
	if err != nil || len(raw) > 65536 {
		return current, ErrInvalid
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO conversation_preferences(binding_id,revision,value_json) VALUES(?,?,?) ON CONFLICT(binding_id) DO UPDATE SET revision=excluded.revision,value_json=excluded.value_json`, binding, next.Revision, string(raw))
	return next, err
}
