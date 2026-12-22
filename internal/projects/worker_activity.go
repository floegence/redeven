package projects

import (
	"context"
	"database/sql"
	"encoding/json"
	"maps"

	"github.com/floegence/redeven/internal/session"
)

var schemaV27 = func() map[string]string {
	current := maps.Clone(schemaV26)
	current["project_worker_activity"] = "CREATE TABLE project_worker_activity (run_id TEXT PRIMARY KEY NOT NULL REFERENCES project_worker_runs(id), snapshot TEXT NOT NULL)"
	return current
}()

func createWorkerActivity(tx *sql.Tx) error {
	_, err := tx.Exec(schema["project_worker_activity"])
	return err
}

// A bounded, display-only projection. Neither a role receipt nor evidence of acceptance.
type WorkerActivity struct {
	Steps   []WorkerStep `json:"steps"`
	Omitted int          `json:"omitted,omitempty"`
}

type WorkerStep struct {
	Seq      int    `json:"seq"`
	Tool     string `json:"tool"`
	Kind     string `json:"kind"`
	State    string `json:"state"`
	Detail   string `json:"detail,omitempty"`
	Output   string `json:"output,omitempty"`
	ExitCode *int   `json:"exit_code,omitempty"`
	Clipped  bool   `json:"clipped,omitempty"`
}

func (s *Store) SaveWorkerActivity(ctx context.Context, id string, activity *WorkerActivity) error {
	raw, err := json.Marshal(activity)
	if err != nil || len(raw) > 1<<20 {
		return ErrInvalid
	}
	return workerChanged(s.db.ExecContext(ctx, `INSERT INTO project_worker_activity SELECT id,? FROM project_worker_runs WHERE id=? AND ended=0`, string(raw), id))
}

func (s *Store) WorkerActivity(ctx context.Context, owner session.PersonalDataOwner, project, item, id string) *WorkerActivity {
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT activity.snapshot FROM project_worker_activity activity JOIN project_worker_runs w ON w.id=activity.run_id JOIN project_work_attempts a ON a.run_id=w.id JOIN projects p ON p.id=w.project_id WHERE `+owned+` AND p.id=? AND a.item_id=? AND w.id=?`, owner.Namespace, owner.Environment, owner.User, project, item, id).Scan(&raw)
	var activity WorkerActivity
	if err != nil || json.Unmarshal([]byte(raw), &activity) != nil {
		return nil
	}
	return &activity
}
