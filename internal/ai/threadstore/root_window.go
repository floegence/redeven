package threadstore

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"slices"
)

type RootScope struct{ Endpoint, Namespace string }

type RootPosition struct {
	ThreadID string
	Rank     int64
	Activity int64
}

func compareRoot(left, right RootPosition) int {
	return cmp.Or(cmp.Compare(right.Rank, left.Rank), cmp.Compare(right.Activity, left.Activity), cmp.Compare(left.ThreadID, right.ThreadID))
}

type RootClock struct {
	epoch    string
	revision int64
	external int64
}

var ErrRootWindowExpired = errors.New("conversation cursor expired; refresh the conversation list")

const rootWindowFormat = `CREATE TEMP TABLE root_clock(epoch TEXT NOT NULL);
INSERT INTO root_clock VALUES(hex(randomblob(16)));
CREATE TEMP TABLE root_edits(seq INTEGER PRIMARY KEY, thread TEXT NOT NULL, endpoint TEXT, namespace TEXT, rank INTEGER, activity INTEGER);
CREATE TEMP TRIGGER trim_root_edits AFTER INSERT ON root_edits BEGIN
 DELETE FROM root_edits WHERE seq = NEW.seq - 4096;
END;
CREATE TEMP TRIGGER inserted_root AFTER INSERT ON main.ai_thread_settings WHEN (NEW.parent_thread_id='' AND NEW.side_of_thread_id='') BEGIN
 INSERT INTO root_edits(thread) VALUES(NEW.thread_id);
END;
CREATE TEMP TRIGGER deleted_root AFTER DELETE ON main.ai_thread_settings WHEN (OLD.parent_thread_id='' AND OLD.side_of_thread_id='') BEGIN
 INSERT INTO root_edits(thread,endpoint,namespace,rank,activity) VALUES(OLD.thread_id,OLD.endpoint_id,OLD.namespace_public_id,OLD.pin_rank,MAX(OLD.interaction_at_unix_ms,OLD.settings_created_at_unix_ms));
END;
CREATE TEMP TRIGGER reordered_root AFTER UPDATE OF pin_rank,interaction_at_unix_ms,settings_created_at_unix_ms,endpoint_id,namespace_public_id,parent_thread_id ON main.ai_thread_settings
WHEN ((OLD.parent_thread_id='' AND OLD.side_of_thread_id='') OR (NEW.parent_thread_id='' AND NEW.side_of_thread_id='')) AND (OLD.pin_rank,MAX(OLD.interaction_at_unix_ms,OLD.settings_created_at_unix_ms),OLD.endpoint_id,OLD.namespace_public_id,OLD.parent_thread_id) IS NOT (NEW.pin_rank,MAX(NEW.interaction_at_unix_ms,NEW.settings_created_at_unix_ms),NEW.endpoint_id,NEW.namespace_public_id,NEW.parent_thread_id) BEGIN
 INSERT INTO root_edits(thread,endpoint,namespace,rank,activity) VALUES(OLD.thread_id,CASE WHEN (OLD.parent_thread_id='' AND OLD.side_of_thread_id='') THEN OLD.endpoint_id END,OLD.namespace_public_id,OLD.pin_rank,MAX(OLD.interaction_at_unix_ms,OLD.settings_created_at_unix_ms));
END;`

const rootActivity = `MAX(interaction_at_unix_ms,settings_created_at_unix_ms)`
const rootSelect = `SELECT thread_id,pin_rank,` + rootActivity + ` FROM ai_thread_settings WHERE endpoint_id=? AND namespace_public_id=? AND parent_thread_id='' AND side_of_thread_id=''`
const rootSort = ` ORDER BY pin_rank DESC,` + rootActivity + ` DESC,thread_id LIMIT ?`

func (s *Store) RootWindow(ctx context.Context, scopes []RootScope, clock RootClock, after RootPosition, limit int) ([]RootPosition, RootClock, error) {
	if len(scopes) == 0 || len(scopes) > 2 || limit < 1 || limit > 201 {
		return nil, clock, errors.New("invalid root directory request")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, clock, err
	}
	defer tx.Rollback()
	var initialized bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM sqlite_temp_schema WHERE name='root_clock')`).Scan(&initialized); err != nil {
		return nil, clock, err
	}
	if !initialized {
		if _, err := tx.ExecContext(ctx, rootWindowFormat); err != nil {
			return nil, clock, err
		}
	}
	var current RootClock
	if err := tx.QueryRowContext(ctx, `SELECT epoch,COALESCE((SELECT MAX(seq) FROM root_edits),0),data_version FROM root_clock,pragma_data_version`).Scan(&current.epoch, &current.revision, &current.external); err != nil {
		return nil, clock, err
	}
	if clock.epoch == "" {
		clock = current
	}
	if current.epoch != clock.epoch || current.external != clock.external || current.revision-clock.revision > 4096 {
		return nil, clock, ErrRootWindowExpired
	}
	var candidates []RootPosition
	for _, scope := range scopes {
		if scope.Endpoint == "" || scope.Namespace == "" {
			return nil, clock, errors.New("invalid root directory scope")
		}
		rows, err := rootWindowInScope(ctx, tx, scope, clock.revision, current.revision, after, limit)
		if err != nil {
			return nil, clock, err
		}
		candidates = append(candidates, rows...)
	}
	slices.SortFunc(candidates, compareRoot)
	candidates = slices.CompactFunc(candidates, func(left, right RootPosition) bool { return left.ThreadID == right.ThreadID })
	return candidates[:min(limit, len(candidates))], clock, tx.Commit()
}

func rootWindowInScope(ctx context.Context, tx *sql.Tx, scope RootScope, revision, current int64, after RootPosition, limit int) ([]RootPosition, error) {
	seek := rootSelect
	args := []any{scope.Endpoint, scope.Namespace}
	changed := revision != current
	if changed {
		seek += ` AND thread_id NOT IN (SELECT thread FROM root_edits WHERE seq>?)`
		args = append(args, revision)
	}
	var parts []RootPosition
	read := func(query string, values ...any) error {
		rows, err := tx.QueryContext(ctx, query, values...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var key RootPosition
			if err := rows.Scan(&key.ThreadID, &key.Rank, &key.Activity); err != nil {
				return err
			}
			parts = append(parts, key)
		}
		return rows.Err()
	}
	band := func(condition string, values ...any) error {
		if len(parts) == limit {
			return nil
		}
		params := append(slices.Clone(args), values...)
		return read(seek+condition+rootSort, append(params, limit-len(parts))...)
	}
	if after.ThreadID == "" {
		if err := band(""); err != nil {
			return nil, err
		}
	} else {
		if err := band(` AND pin_rank=? AND `+rootActivity+`=? AND thread_id>?`, after.Rank, after.Activity, after.ThreadID); err != nil {
			return nil, err
		}
		if err := band(` AND pin_rank=? AND `+rootActivity+`<?`, after.Rank, after.Activity); err != nil {
			return nil, err
		}
		if err := band(` AND pin_rank<?`, after.Rank); err != nil {
			return nil, err
		}
	}
	if changed {
		query := `WITH edited AS (SELECT thread,endpoint,namespace,rank,activity,ROW_NUMBER() OVER (PARTITION BY thread ORDER BY seq) AS ordinal FROM root_edits WHERE seq>?) SELECT thread,rank,activity FROM edited WHERE ordinal=1 AND endpoint=? AND namespace=?`
		params := []any{revision, scope.Endpoint, scope.Namespace}
		if after.ThreadID != "" {
			query += ` AND (rank<? OR (rank=? AND (activity<? OR (activity=? AND thread>?))))`
			params = append(params, after.Rank, after.Rank, after.Activity, after.Activity, after.ThreadID)
		}
		if err := read(query+` ORDER BY rank DESC,activity DESC,thread LIMIT ?`, append(params, limit)...); err != nil {
			return nil, err
		}
	}
	return parts, nil
}
