package projects

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"fmt"
	"maps"
	"time"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var schemaV16 = func() map[string]string {
	current := maps.Clone(schemaV15)
	current["project_handoffs"] = `CREATE TABLE project_handoffs(run_id TEXT PRIMARY KEY NOT NULL REFERENCES project_delivery_evidence(run_id), edit_id TEXT UNIQUE NOT NULL, started INTEGER NOT NULL, returned INTEGER NOT NULL DEFAULT 0, generation TEXT NOT NULL DEFAULT '', patch TEXT NOT NULL DEFAULT '', digest TEXT NOT NULL DEFAULT '')`
	current["project_scope_renewals"] = `CREATE TABLE project_scope_renewals(item_id TEXT NOT NULL REFERENCES project_delivery_scopes(item_id), previous INTEGER NOT NULL, run_id TEXT NOT NULL REFERENCES project_delivery_evidence(run_id), digest TEXT NOT NULL, granted INTEGER NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(item_id,previous))`
	return current
}()

func createHandoffs(tx *sql.Tx) error {
	if _, err := tx.Exec(schema["project_handoffs"]); err != nil {
		return err
	}
	_, err := tx.Exec(schema["project_scope_renewals"])
	return err
}

func (store *Store) RenewDelivery(ctx context.Context, owner session.PersonalDataOwner, project, id, run, digest string, previous int64) (int64, error) {
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	item, err := scanItem(tx.QueryRowContext(ctx, itemSelect+` AND i.id=? AND p.archived=0`, owner.Namespace, owner.Environment, owner.User, project, id))
	now := nowUnixMilli()
	if err != nil || item.Scope == nil || item.Scope.Expires != previous || previous > now || item.LastRun != run || item.Editing || (item.Status != "interrupted" && item.Status != "cancelled" && item.Status != "failed") || roleEnabled(ctx, tx, project, item.RoleID) != nil {
		return 0, ErrConflict
	}
	if err := checkExecution(ctx, tx, project, item.RoleID, item.Scope.Worker); err != nil {
		return 0, err
	}
	expires := now + (30 * time.Minute).Milliseconds()
	if err := workerChanged(tx.ExecContext(ctx, `INSERT INTO project_scope_renewals SELECT ?,?,e.run_id,?,?,? FROM project_delivery_evidence e LEFT JOIN project_handoffs h ON h.run_id=e.run_id WHERE e.run_id=? AND COALESCE(h.digest,e.digest)=? AND EXISTS(SELECT 1 FROM json_each((SELECT worker_agents FROM project_role_extensions WHERE project_id=? AND role_id=? ORDER BY version DESC LIMIT 1)) WHERE value=?)`, id, previous, digest, now, expires, run, digest, project, item.RoleID, item.Scope.Worker)); err != nil {
		return 0, err
	}
	if err := workerChanged(tx.ExecContext(ctx, `UPDATE project_delivery_scopes SET expires=? WHERE item_id=? AND expires=?`, expires, id, previous)); err != nil {
		return 0, err
	}
	if err := authorizeNativeDelivery(ctx, tx, id); err != nil {
		return 0, err
	}
	return expires, tx.Commit()
}

const currentCopySQL = `COALESCE((SELECT h.generation FROM project_handoffs h JOIN project_work_attempts a ON a.run_id=h.run_id WHERE a.item_id=i.id AND h.returned>0 ORDER BY a.rowid DESC LIMIT 1),'')`

func (item WorkItem) CopyID() string {
	if item.Generation != "" {
		return item.Generation
	}
	return item.ID
}

func (store *Store) BeginHandoff(ctx context.Context, owner session.PersonalDataOwner, project, item, run, digest, edit string) error {
	if uuid.Validate(edit) != nil {
		return ErrInvalid
	}
	return workerChanged(store.db.ExecContext(ctx, `INSERT INTO project_handoffs(run_id,edit_id,started)
	 SELECT w.id,?,? FROM projects p JOIN project_work_items i ON i.project_id=p.id JOIN project_delivery_scopes s ON s.item_id=i.id
	 JOIN project_worker_runs w ON w.id=(SELECT run_id FROM project_work_attempts WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1)
	 JOIN project_delivery_evidence e ON e.run_id=w.id WHERE `+owned+` AND p.id=? AND p.archived=0 AND i.id=? AND i.accepted_thread IS NULL
	 AND w.id=? AND w.ended>0 AND w.status IN ('interrupted','cancelled','failed') AND e.digest=? AND e.patch!='' ON CONFLICT DO NOTHING`,
		edit, nowUnixMilli(), owner.Namespace, owner.Environment, owner.User, project, item, run, digest))
}

func (store *Store) EndHandoff(ctx context.Context, owner session.PersonalDataOwner, project, item, run, edit, generation, patch string) error {
	const scope = ` WHERE run_id=? AND edit_id=? AND returned=0 AND EXISTS(SELECT 1 FROM project_work_items i JOIN projects p ON p.id=i.project_id WHERE ` + owned + ` AND p.id=? AND i.id=? AND i.accepted_thread IS NULL AND project_handoffs.run_id=(SELECT run_id FROM project_work_attempts WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1)`
	args := []any{run, edit, owner.Namespace, owner.Environment, owner.User, project, item}
	if generation == "" && patch == "" {
		return workerChanged(store.db.ExecContext(ctx, `DELETE FROM project_handoffs`+scope+`)`, args...))
	}
	if uuid.Validate(generation) != nil || len(patch) > 1<<20 || !utf8.ValidString(patch) {
		return ErrInvalid
	}
	values := []any{nowUnixMilli(), generation, patch, fmt.Sprintf("%x", sha256.Sum256([]byte(patch)))}
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_handoffs SET returned=?,generation=?,patch=?,digest=?`+scope+` AND p.archived=0)`, append(values, args...)...))
}
