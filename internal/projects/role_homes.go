package projects

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"maps"

	"github.com/floegence/redeven/internal/session"
)

var schemaV26 = func() map[string]string {
	current := maps.Clone(schemaV25)
	current["project_role_homes"] = "CREATE TABLE project_role_homes (project_id TEXT NOT NULL, role_id TEXT NOT NULL, role_version INTEGER NOT NULL, thread_id TEXT NOT NULL UNIQUE REFERENCES project_threads(thread_id), PRIMARY KEY(project_id,role_id,role_version), FOREIGN KEY(project_id,role_id,role_version) REFERENCES project_role_versions(project_id,id,version))"
	current["project_worker_review_notes"] = "CREATE TABLE project_worker_review_notes (run_id TEXT NOT NULL REFERENCES project_worker_runs(id), request TEXT NOT NULL, note TEXT NOT NULL, PRIMARY KEY(run_id,request))"
	return current
}()

func createRoleHomes(tx *sql.Tx) error {
	if _, err := tx.Exec(schema["project_role_homes"]); err != nil {
		return err
	}
	if _, err := tx.Exec(schema["project_worker_review_notes"]); err != nil {
		return err
	}
	_, err := tx.Exec(`INSERT INTO project_role_homes SELECT project_id,role_id,role_version,thread_id FROM (
  SELECT pt.*,row_number() OVER (PARTITION BY project_id,role_id,role_version ORDER BY created DESC,thread_id DESC) AS position
  FROM project_threads pt WHERE NOT EXISTS (SELECT 1 FROM project_work_threads WHERE thread_id=pt.thread_id)
 ) WHERE position=1`)
	return err
}

type roleHomeKey struct{}

func WithRoleHome(ctx context.Context) context.Context {
	return context.WithValue(ctx, roleHomeKey{}, true)
}

func (store *Store) RoleHomeForRequest(ctx context.Context, owner session.PersonalDataOwner, project, role string, version int64, request string, digest []byte) (string, error) {
	if !validOwner(owner) || project == "" || role == "" || version < 1 || request == "" || len(digest) != sha256.Size {
		return "", ErrInvalid
	}
	var conversation string
	err := store.db.QueryRowContext(ctx, `SELECT COALESCE(home.thread_id,'') FROM projects p
 JOIN project_team member ON member.project_id=p.id AND member.role_id=? AND member.disabled=0
 LEFT JOIN project_role_homes home ON home.project_id=p.id AND home.role_id=member.role_id AND home.role_version=?
 WHERE `+owned+` AND p.id=? AND p.archived=0 AND ?=(SELECT MAX(version) FROM project_role_versions WHERE project_id=p.id AND id=member.role_id)
 AND NOT EXISTS (SELECT 1 FROM project_thread_intents intent WHERE intent.namespace=p.namespace AND intent.environment=p.environment AND intent.actor=p.actor AND intent.request=? AND (intent.digest<>? OR intent.thread_id IS NOT NULL AND intent.thread_id IS NOT home.thread_id))
 AND NOT EXISTS (SELECT 1 FROM project_work_threads WHERE thread_id=home.thread_id)`, role, version, owner.Namespace, owner.Environment, owner.User, project, version, request, digest).Scan(&conversation)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrConflict
	}
	return conversation, err
}

func (store *Store) RoleHomes(ctx context.Context, owner session.PersonalDataOwner, project string) (map[string]string, error) {
	if !validOwner(owner) || project == "" {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, `SELECT home.role_id,home.thread_id FROM project_role_homes home JOIN projects p ON p.id=home.project_id
  WHERE `+owned+` AND p.id=? AND home.role_version=(SELECT MAX(version) FROM project_role_versions WHERE project_id=p.id AND id=home.role_id)`, owner.Namespace, owner.Environment, owner.User, project)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	homes := make(map[string]string)
	for rows.Next() {
		var role, conversation string
		if err := rows.Scan(&role, &conversation); err != nil {
			return nil, err
		}
		homes[role] = conversation
	}
	return homes, rows.Err()
}
