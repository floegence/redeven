package projects

import (
	"context"
	"database/sql"
	"maps"
	"strings"

	"github.com/floegence/redeven/internal/session"
)

var schemaV19 = func() map[string]string {
	current := maps.Clone(schemaV18)
	current["project_work_children"] = `CREATE TABLE project_work_children(child TEXT PRIMARY KEY NOT NULL REFERENCES project_assignments(item_id), parent TEXT NOT NULL REFERENCES project_work_items(id), CHECK(child<>parent))`
	current["project_children_by_parent"] = `CREATE INDEX project_children_by_parent ON project_work_children(parent)`
	return current
}()

var schemaV20 = func() map[string]string {
	current := maps.Clone(schemaV19)
	current["project_assignment_reports"] = `CREATE TABLE project_assignment_reports(item_id TEXT PRIMARY KEY NOT NULL REFERENCES project_assignments(item_id), thread_id TEXT NOT NULL REFERENCES project_work_threads(thread_id), summary TEXT NOT NULL, created INTEGER NOT NULL)`
	return current
}()

func createAssignmentReports(tx *sql.Tx) error {
	_, err := tx.Exec(schema["project_assignment_reports"])
	return err
}

func (store *Store) SubmitAssignmentReport(ctx context.Context, owner session.PersonalDataOwner, project, role, thread, summary string) error {
	summary = strings.TrimSpace(summary)
	if summary == "" || len(summary) > 2048 || !validOwner(owner) {
		return ErrInvalid
	}
	return workerChanged(store.db.ExecContext(ctx, `INSERT INTO project_assignment_reports(item_id,thread_id,summary,created)
 SELECT i.id,b.thread_id,?,? FROM project_work_threads b JOIN project_work_items i ON i.id=b.item_id
 JOIN project_assignments a ON a.item_id=i.id JOIN projects p ON p.id=i.project_id
 JOIN project_team member ON member.project_id=p.id AND member.role_id=i.role_id
 WHERE `+owned+` AND p.id=? AND p.archived=0 AND member.disabled=0 AND member.manager=0
 AND i.role_id=? AND b.thread_id=? AND i.accepted_thread IS NULL AND a.status NOT IN ('pending','running')
 AND (a.status <> 'completed' OR trim(a.summary)='')
 AND NOT EXISTS(SELECT 1 FROM project_work_attempts WHERE item_id=i.id)
 ON CONFLICT(item_id) DO UPDATE SET summary=excluded.summary WHERE thread_id=excluded.thread_id AND summary=excluded.summary`, summary, nowUnixMilli(), owner.Namespace, owner.Environment, owner.User, project, role, thread))
}

func createWorkGroups(tx *sql.Tx) error {
	if _, err := tx.Exec(schema["project_work_children"]); err != nil {
		return err
	}
	_, err := tx.Exec(schema["project_children_by_parent"])
	return err
}

func bindWorkGroup(ctx context.Context, tx *sql.Tx, project, source, parent, child string) error {
	return workerChanged(tx.ExecContext(ctx, `INSERT INTO project_work_children(child,parent)
    SELECT ?,root.id FROM project_work_items root
    JOIN project_threads src ON src.project_id=root.project_id AND src.role_id=root.role_id
    JOIN project_team member ON member.project_id=root.project_id AND member.role_id=root.role_id
    WHERE root.project_id=? AND src.thread_id=? AND member.manager=1 AND member.disabled=0
    AND root.id=? AND root.accepted_thread IS NULL AND root.repository_id=''
    AND NOT EXISTS(SELECT 1 FROM project_deliveries WHERE item_id=root.id)
    AND NOT EXISTS(SELECT 1 FROM project_work_attempts WHERE item_id=root.id)
    AND NOT EXISTS(SELECT 1 FROM project_assignments WHERE item_id=root.id)`, child, project, source, parent))
}

const workGroupFields = `COALESCE((SELECT parent FROM project_work_children WHERE child=i.id),''),
    (SELECT COUNT(*) FROM project_work_children WHERE parent=i.id),
    (SELECT COUNT(*) FROM project_work_children edge JOIN project_work_items child ON edge.child=child.id WHERE edge.parent=i.id AND child.accepted_thread IS NOT NULL AND child.evidence<>''),
    COALESCE(report.thread_id,''),COALESCE(report.summary,''),
    COALESCE(w.ack_thread<>'',0) AND EXISTS(SELECT 1 FROM project_work_attempts WHERE run_id=w.id AND reviewed_seq>0),`

const requireCompleteGroup = ` AND NOT EXISTS(SELECT 1 FROM project_work_children edge JOIN project_work_items child ON child.id=edge.child
    WHERE edge.parent=i.id AND (child.accepted_thread IS NULL OR child.evidence='' OR child.project_id<>i.project_id))`
