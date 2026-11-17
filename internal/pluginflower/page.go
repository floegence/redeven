package pluginflower

import "context"

// ConversationPage uses a scoped stable key cursor and bounded reads. Deleted
// entries stay as ownership tombstones and never appear in either listing.
func (s *Store) ConversationPage(ctx context.Context, owner Owner, bindingID, after string, archived bool, limit int) ([]Conversation, string, error) {
	if limit < 1 || limit > 100 {
		return nil, "", ErrInvalid
	}
	if _, err := s.Get(ctx, owner, bindingID); err != nil {
		return nil, "", err
	}
	state := "active"
	if archived {
		state = "archived"
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+conversationColumns+` FROM conversations WHERE binding_id=? AND lifecycle=? AND id>? ORDER BY id LIMIT ?`, bindingID, state, after, limit+1)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()
	out := []Conversation{}
	for rows.Next() {
		c, err := scanConversation(rows)
		if err != nil {
			return nil, "", err
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, "", err
	}
	next := ""
	if len(out) > limit {
		out = out[:limit]
		next = out[len(out)-1].ID
	}
	return out, next, nil
}
