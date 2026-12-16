package threadstore

import (
	"context"
	"errors"
	"strings"
)

func (s *Store) ProjectRootSettings(ctx context.Context, endpointID, namespace string, threadIDs []string) ([]ThreadSettings, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("store not initialized")
	}
	endpointID = strings.TrimSpace(endpointID)
	namespace = strings.TrimSpace(namespace)
	if endpointID == "" || namespace == "" || len(threadIDs) > 200 {
		return nil, errors.New("invalid project thread query")
	}
	ids := make([]string, 0, len(threadIDs))
	seen := make(map[string]struct{}, len(threadIDs))
	for _, id := range threadIDs {
		id = strings.TrimSpace(id)
		if id == "" {
			return nil, errors.New("invalid project thread query")
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		return []ThreadSettings{}, nil
	}
	args := []any{endpointID, namespace}
	placeholders := make([]string, len(ids))
	for index, id := range ids {
		placeholders[index] = "?"
		args = append(args, id)
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+threadSelectColumnsSQL+` FROM ai_thread_settings WHERE endpoint_id=? AND namespace_public_id=? AND parent_thread_id='' AND side_of_thread_id='' AND thread_id IN (`+strings.Join(placeholders, ",")+")", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byID := make(map[string]ThreadSettings, len(ids))
	for rows.Next() {
		var settings ThreadSettings
		if err := scanThreadRow(rows, &settings); err != nil {
			return nil, err
		}
		byID[settings.ThreadID] = settings
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]ThreadSettings, 0, len(byID))
	for _, id := range ids {
		if settings, ok := byID[id]; ok {
			out = append(out, settings)
		}
	}
	return out, nil
}
