package pluginflower

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"

	"github.com/floegence/redeven/internal/directoryfavorites"
)

func (s *Store) DirectoryFavorites(ctx context.Context, owner Owner, binding string) (directoryfavorites.Snapshot, error) {
	if s.bindings != nil {
		return s.bindings.DirectoryFavorites(ctx, owner, binding)
	}
	out := directoryfavorites.Snapshot{Paths: []string{}}
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return out, err
	}
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT revision,paths_json FROM directory_preferences WHERE binding_id=?`, binding).Scan(&out.Revision, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	err = json.Unmarshal([]byte(raw), &out.Paths)
	return out, err
}

func (s *Store) SetDirectoryFavorite(ctx context.Context, owner Owner, binding, path string, favorite bool) (directoryfavorites.Snapshot, error) {
	if s.bindings != nil {
		return s.bindings.SetDirectoryFavorite(ctx, owner, binding, path, favorite)
	}
	path, err := directoryfavorites.NormalizePath(path)
	if err != nil || len(path) > 4096 {
		return directoryfavorites.Snapshot{}, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	out, err := s.DirectoryFavorites(ctx, owner, binding)
	if err != nil {
		return out, err
	}
	if slices.Contains(out.Paths, path) == favorite {
		return out, nil
	}
	if favorite {
		if len(out.Paths) >= 128 {
			return out, ErrInvalid
		}
		out.Paths = append(out.Paths, path)
	} else {
		out.Paths = slices.DeleteFunc(out.Paths, func(item string) bool { return item == path })
	}
	out.Revision++
	raw, _ := json.Marshal(out.Paths)
	_, err = s.db.ExecContext(ctx, `INSERT INTO directory_preferences(binding_id,revision,paths_json) VALUES(?,?,?) ON CONFLICT(binding_id) DO UPDATE SET revision=excluded.revision,paths_json=excluded.paths_json`, binding, out.Revision, string(raw))
	return out, err
}
