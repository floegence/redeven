package automation

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

// UsageBinding selects only attempt metadata. A journal ID is authoritative
// only when bound by work_threads in the same authorized run.
type UsageBinding struct {
	RunID, NodeID, AttemptID, ThreadID, State, ItemID, Label string
	Number                                                   int
}

func (s *Store) UsageBindings(ctx context.Context, o Owner, workflow string, ids []string) ([]UsageBinding, error) {
	if !o.valid() || len(ids) == 0 || len(ids) > 51 {
		return nil, ErrInvalid
	}
	args := []any{workflow, o.User, o.Environment, o.ProjectID, o.Namespace}
	for _, id := range ids {
		args = append(args, id)
	}
	rows, err := s.db.QueryContext(ctx, `SELECT r.id,json_extract(a.body,'$.node_id'),json_extract(a.body,'$.id'),coalesce(w.thread_id,''),json_extract(a.body,'$.state'),json_extract(a.body,'$.number'),coalesce(json_extract(a.body,'$.item.id'),''),coalesce(json_extract(a.body,'$.item.label'),'')
 FROM runs r JOIN run_records a ON a.run_id=r.id AND a.kind='attempt'
 LEFT JOIN work_threads w ON w.workflow_id=r.workflow_id AND w.run_id=r.id AND w.attempt_id=json_extract(a.body,'$.id') AND w.owner_user=r.owner_user AND w.owner_env=r.owner_env
 WHERE r.workflow_id=? AND r.owner_user=? AND r.owner_env=? AND coalesce(json_extract(r.body,'$.project_id'),'')=? AND coalesce(json_extract(r.body,'$.project_namespace'),'')=?
 AND r.id IN (`+strings.Repeat("?,", len(ids)-1)+`?) AND (w.thread_id IS NOT NULL OR coalesce(json_extract(a.body,'$.thread_id'),'')<>'') ORDER BY r.rowid,a.position`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []UsageBinding
	for rows.Next() {
		var b UsageBinding
		if err := rows.Scan(&b.RunID, &b.NodeID, &b.AttemptID, &b.ThreadID, &b.State, &b.Number, &b.ItemID, &b.Label); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

// UsageReference reads only immutable comparison keys, without expanding a
// definition or loading results. A version freezes the configured models.
func (s *Store) UsageReference(ctx context.Context, o Owner, runID string) (string, string, time.Time, error) {
	if !o.valid() {
		return "", "", time.Time{}, ErrNotFound
	}
	var workflow, previous, at string
	err := s.db.QueryRowContext(ctx, `SELECT r.workflow_id,coalesce(p.id,''),coalesce(json_extract(p.body,'$.scheduled_at'),'')
 FROM runs r LEFT JOIN runs p ON p.rowid=(SELECT b.rowid FROM runs b WHERE b.workflow_id=r.workflow_id AND b.rowid<r.rowid AND b.owner_user=r.owner_user AND b.owner_env=r.owner_env
 AND json_extract(b.body,'$.status')='completed'
 AND json_extract(b.body,'$.definition_version')=json_extract(r.body,'$.definition_version')
 AND json_extract(b.body,'$.entry') IS json_extract(r.body,'$.entry') AND json_extract(b.body,'$.purpose') IS json_extract(r.body,'$.purpose') AND json_extract(b.body,'$.source') IS json_extract(r.body,'$.source')
 AND json_extract(b.body,'$.project_id') IS json_extract(r.body,'$.project_id') AND json_extract(b.body,'$.project_namespace') IS json_extract(r.body,'$.project_namespace') ORDER BY b.rowid DESC LIMIT 1)
 WHERE r.id=? AND r.owner_user=? AND r.owner_env=? AND coalesce(json_extract(r.body,'$.project_id'),'')=? AND coalesce(json_extract(r.body,'$.project_namespace'),'')=?`, runID, o.User, o.Environment, o.ProjectID, o.Namespace).Scan(&workflow, &previous, &at)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	if err != nil || previous == "" {
		return workflow, previous, time.Time{}, err
	}
	date, err := time.Parse(time.RFC3339Nano, at)
	return workflow, previous, date, err
}
