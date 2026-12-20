package projects

import (
	"context"
	"database/sql"
	"maps"
)

var schema = func() map[string]string {
	current := maps.Clone(schemaV22)
	current["project_redi_steps"] = `CREATE TABLE project_redi_steps(run_id TEXT NOT NULL REFERENCES project_worker_runs(id),seq INTEGER NOT NULL,tool TEXT NOT NULL,PRIMARY KEY(run_id,seq))`
	return current
}()

func createRediWorkers(tx *sql.Tx) error {
	_, err := tx.Exec(schema["project_redi_steps"])
	return err
}

// Store only the names of admitted tools, never their inputs or internal thread IDs.
func (s *Store) RecordRediStep(ctx context.Context, work, tool string) error {
	err := workerChanged(s.db.ExecContext(ctx, `INSERT INTO project_redi_steps SELECT id,(SELECT COUNT(*) FROM project_redi_steps WHERE run_id=?),? FROM project_worker_runs WHERE id=? AND worker_id='redi' AND status='running'`, work, tool, work))
	if err == nil {
		s.WorkerOutputChanged(work)
	}
	return err
}
