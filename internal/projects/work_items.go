package projects

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"
	"strings"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var workItemSchema = map[string]string{
	"project_work_items":            `CREATE TABLE project_work_items (id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id), role_id TEXT NOT NULL, repository_id TEXT NOT NULL, goal TEXT NOT NULL, criteria TEXT NOT NULL, created INTEGER NOT NULL, accepted_run TEXT REFERENCES project_worker_runs(id), accepted_thread TEXT REFERENCES project_threads(thread_id), evidence TEXT NOT NULL DEFAULT '')`,
	"project_work_items_role_idx":   `CREATE INDEX project_work_items_role_idx ON project_work_items(project_id,role_id,created)`,
	"project_work_threads":          `CREATE TABLE project_work_threads (thread_id TEXT PRIMARY KEY NOT NULL REFERENCES project_threads(thread_id), item_id TEXT NOT NULL REFERENCES project_work_items(id))`,
	"project_work_threads_item_idx": `CREATE INDEX project_work_threads_item_idx ON project_work_threads(item_id)`,
	"project_work_intents":          `CREATE TABLE project_work_intents (namespace TEXT NOT NULL, environment TEXT NOT NULL, actor TEXT NOT NULL, request TEXT NOT NULL, item_id TEXT NOT NULL REFERENCES project_work_items(id), PRIMARY KEY(namespace,environment,actor,request), FOREIGN KEY(namespace,environment,actor,request) REFERENCES project_thread_intents(namespace,environment,actor,request))`,
	"project_work_attempts":         `CREATE TABLE project_work_attempts (run_id TEXT PRIMARY KEY NOT NULL REFERENCES project_worker_runs(id), item_id TEXT NOT NULL REFERENCES project_work_items(id), predecessor TEXT NOT NULL, reviewed_seq INTEGER NOT NULL DEFAULT 0, UNIQUE(item_id,predecessor))`,
}

func createWorkItems(tx *sql.Tx) error {
	for _, name := range []string{"project_work_items", "project_work_items_role_idx", "project_work_threads", "project_work_threads_item_idx", "project_work_intents", "project_work_attempts"} {
		if _, err := tx.Exec(workItemSchema[name]); err != nil {
			return err
		}
	}
	return nil
}

type WorkItem struct {
	NeedsCoordination  bool             `json:"needs_coordination,omitempty"`
	Conversations      []string         `json:"conversation_ids,omitempty"`
	ExecutionThread    string           `json:"execution_thread_id,omitempty"`
	SourceThread       string           `json:"source_thread_id,omitempty"`
	WorkerModel        string           `json:"worker_model,omitempty"`
	Parent             string           `json:"parent_work_item_id,omitempty"`
	Children           int              `json:"child_count,omitempty"`
	VerifiedChildren   int              `json:"verified_children,omitempty"`
	ReportThread       string           `json:"report_thread_id,omitempty"`
	Report             string           `json:"role_report,omitempty"`
	WorkerAcknowledged bool             `json:"worker_acknowledged,omitempty"`
	WorkerReviewed     bool             `json:"reviewed_and_acknowledged,omitempty"`
	Generation         string           `json:"-"`
	Editing            bool             `json:"user_editing,omitempty"`
	ReturnedDigest     string           `json:"returned_sha256,omitempty"`
	Queued             *WaitingWorker   `json:"queued_worker,omitempty"`
	Dependencies       []WorkDependency `json:"depends_on,omitempty"`
	Update             string           `json:"unread_update,omitempty"`
	Scope              *DeliveryScope   `json:"execution_scope,omitempty"`
	HasEvidence        bool             `json:"has_evidence,omitempty"`
	DeliveryStatus     string           `json:"delivery_status,omitempty"`
	AssignmentStatus   string           `json:"assignment_status,omitempty"`
	AssignmentSummary  string           `json:"assignment_summary,omitempty"`
	ID                 string           `json:"work_item_id"`
	RoleID             string           `json:"role_id"`
	RepositoryID       string           `json:"repository_id"`
	Goal               string           `json:"goal"`
	Criteria           string           `json:"acceptance_criteria"`
	ThreadID           string           `json:"latest_thread_id"`
	LastRun            string           `json:"last_run_id,omitempty"`
	LastWorker         string           `json:"last_worker_agent_id,omitempty"`
	Status             string           `json:"status"`
	Evidence           string           `json:"acceptance_evidence,omitempty"`
	AcceptedThread     string           `json:"accepted_thread_id,omitempty"`
}

type workItemCreationKey struct{}

func WithWorkItemCreation(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, workItemCreationKey{}, id)
}

const itemSelect = `SELECT EXISTS(SELECT 1 FROM project_redi_steps WHERE run_id=w.id AND w.status='interrupted' AND w.worker_id='redi' AND tool='worker_needs_input'), (SELECT json_group_array(conversation_id) FROM project_conversation_work WHERE item_id=i.id),COALESCE(delivery.origin,assignment.target_thread,''),COALESCE(s.source_thread,assignment.source_thread,''),` + workGroupFields + `COALESCE(delivery.admission,''),COALESCE(assignment.status,''),CASE WHEN w.worker_id='redi' AND assignment.item_id IS NOT NULL THEN CASE WHEN w.status='completed' AND w.ack_thread<>'' AND EXISTS(SELECT 1 FROM project_work_attempts WHERE run_id=w.id AND reviewed_seq>0) THEN w.notice ELSE '' END ELSE COALESCE(assignment.summary,'') END,i.id,i.role_id,i.repository_id,i.goal,i.criteria,
 COALESCE((SELECT thread_id FROM project_work_threads WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1),(SELECT conversation_id FROM project_conversation_work WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1)),
 COALESCE(w.id,''),COALESCE(w.worker_id,''),COALESCE(w.ack_thread<>'',0),CASE WHEN i.accepted_thread IS NOT NULL THEN 'verified' WHEN w.status='completed' THEN 'review' ELSE COALESCE(w.status,'open') END,i.evidence,COALESCE(i.accepted_thread,''),
 COALESCE(wm.model,''),COALESCE(s.source_thread,''),COALESCE(s.baseline,''),COALESCE(s.worker,''),COALESCE(s.version,''),COALESCE(s.reason,''),COALESCE(s.expires,0),EXISTS(SELECT 1 FROM project_delivery_evidence WHERE run_id=w.id),
 COALESCE((SELECT dependencies FROM project_work_progress WHERE item_id=i.id),'[]'),COALESCE((SELECT seen FROM project_work_progress WHERE item_id=i.id),''),
 ` + currentCopySQL + `,EXISTS(SELECT 1 FROM project_handoffs WHERE run_id=w.id AND returned=0),COALESCE((SELECT digest FROM project_handoffs WHERE run_id=w.id),'')
 FROM project_work_items i JOIN projects p ON p.id=i.project_id LEFT JOIN project_deliveries delivery ON delivery.item_id=i.id LEFT JOIN project_assignments assignment ON assignment.item_id=i.id
 LEFT JOIN project_assignment_reports report ON report.item_id=i.id LEFT JOIN project_delivery_scopes s ON s.item_id=i.id LEFT JOIN project_worker_models wm ON wm.item_id=i.id LEFT JOIN project_worker_runs w ON w.id=(SELECT a.run_id FROM project_work_attempts a WHERE a.item_id=i.id ORDER BY a.rowid DESC LIMIT 1) WHERE ` + owned + ` AND p.id=?`

func scanItem(row interface{ Scan(...any) error }) (WorkItem, error) {
	var item WorkItem
	var scope DeliveryScope
	var dependencies, seen, conversations string
	err := row.Scan(&item.NeedsCoordination, &conversations, &item.ExecutionThread, &item.SourceThread, &item.Parent, &item.Children, &item.VerifiedChildren, &item.ReportThread, &item.Report, &item.WorkerReviewed, &item.DeliveryStatus, &item.AssignmentStatus, &item.AssignmentSummary, &item.ID, &item.RoleID, &item.RepositoryID, &item.Goal, &item.Criteria, &item.ThreadID, &item.LastRun, &item.LastWorker, &item.WorkerAcknowledged, &item.Status, &item.Evidence, &item.AcceptedThread, &item.WorkerModel, &scope.SourceThread, &scope.Baseline, &scope.Worker, &scope.Version, &scope.Reason, &scope.Expires, &item.HasEvidence, &dependencies, &seen, &item.Generation, &item.Editing, &item.ReturnedDigest)
	if err == nil {
		if err = json.Unmarshal([]byte(conversations), &item.Conversations); err != nil {
			return WorkItem{}, err
		}
		if err = json.Unmarshal([]byte(dependencies), &item.Dependencies); err != nil {
			return WorkItem{}, err
		}
		if update := item.updateKey(); update != seen {
			item.Update = update
		}
	}
	if scope.SourceThread != "" {
		item.Scope = &scope
	}
	if errors.Is(err, sql.ErrNoRows) {
		return item, ErrMissing
	}
	return item, err
}

func (item WorkItem) updateKey() string {
	switch item.Status {
	case "running", "accepted":
		return ""
	case "open":
		if item.Children == 0 && item.DeliveryStatus != "unknown" && (item.AssignmentStatus == "" || item.AssignmentStatus == "pending" || item.AssignmentStatus == "running") {
			return ""
		}
	}
	stamp := item.Status
	if item.ReportThread != "" && stamp == "open" {
		stamp += ":report:" + item.ReportThread
	}
	if item.WorkerReviewed && stamp == "review" {
		stamp += ":received"
	}
	if item.Children > 0 && stamp == "open" {
		stamp += ":" + strconv.Itoa(item.VerifiedChildren) + "/" + strconv.Itoa(item.Children)
	}
	if item.Editing {
		stamp += ":editing"
	} else if item.ReturnedDigest != "" {
		stamp += ":" + item.ReturnedDigest
	}
	if stamp == "open" {
		stamp += ":" + item.AssignmentStatus + ":" + item.DeliveryStatus
	}
	sum := sha256.Sum256([]byte(item.ID + "\x00" + item.LastRun + "\x00" + stamp))
	return hex.EncodeToString(sum[:])
}

func (store *Store) MarkWorkSeen(ctx context.Context, owner session.PersonalDataOwner, project, id, update string) error {
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	item, err := scanItem(tx.QueryRowContext(ctx, itemSelect+` AND i.id=? AND p.archived=0`, owner.Namespace, owner.Environment, owner.User, project, id))
	if err != nil {
		return err
	}
	if update == "" || item.updateKey() != update {
		return ErrConflict
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO project_work_progress(item_id,seen) VALUES(?,?) ON CONFLICT(item_id) DO UPDATE SET seen=excluded.seen`, id, update); err != nil {
		return err
	}
	return tx.Commit()
}

func (store *Store) WorkItems(ctx context.Context, owner session.PersonalDataOwner, project string) ([]WorkItem, error) {
	if err := store.ProjectExists(ctx, owner, project, true); err != nil {
		return nil, err
	}
	rows, err := store.db.QueryContext(ctx, itemSelect+` ORDER BY i.accepted_thread IS NOT NULL,i.created DESC,i.id`, owner.Namespace, owner.Environment, owner.User, project)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []WorkItem{}
	for rows.Next() {
		item, err := scanItem(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	store.admissions.annotate(owner, project, items)
	return items, nil
}

func (store *Store) ThreadWorkItem(ctx context.Context, owner session.PersonalDataOwner, project, role, thread string) (WorkItem, error) {
	return scanItem(store.db.QueryRowContext(ctx, itemSelect+` AND i.role_id=? AND i.id=(SELECT min(item_id) FROM project_work_links WHERE thread_id=? HAVING count(*)=1)`, owner.Namespace, owner.Environment, owner.User, project, role, thread))
}

func (store *Store) RoleWorkItem(ctx context.Context, owner session.PersonalDataOwner, project, role, id string) (WorkItem, error) {
	return scanItem(store.db.QueryRowContext(ctx, itemSelect+` AND i.role_id=? AND i.id=?`, owner.Namespace, owner.Environment, owner.User, project, role, id))
}

func (store *Store) ProjectWorkItem(ctx context.Context, owner session.PersonalDataOwner, project, id string) (WorkItem, error) {
	return scanItem(store.db.QueryRowContext(ctx, itemSelect+` AND i.id=?`, owner.Namespace, owner.Environment, owner.User, project, id))
}

func openWorkItem(ctx context.Context, tx *sql.Tx, owner session.PersonalDataOwner, project, role, thread, repo, goal, criteria string) (string, error) {
	return insertWorkItem(ctx, tx, owner, project, role, thread, repo, goal, criteria, "")
}

func insertWorkItem(ctx context.Context, tx *sql.Tx, owner session.PersonalDataOwner, project, role, thread, repo, goal, criteria, request string) (string, error) {
	if err := roleEnabled(ctx, tx, project, role); err != nil {
		return "", err
	}
	goal, criteria = strings.TrimSpace(goal), strings.TrimSpace(criteria)
	if goal == "" || len(goal) > 2048 || criteria == "" || len(criteria) > 2048 {
		return "", ErrInvalid
	}
	id := uuid.NewString()
	if err := workerChanged(tx.ExecContext(ctx, `INSERT INTO project_work_items(id,project_id,role_id,repository_id,goal,criteria,created) SELECT ?,p.id,t.role_id,?,?,?,? FROM projects p JOIN project_threads t ON t.project_id=p.id WHERE `+owned+` AND p.id=? AND p.archived=0 AND t.role_id=? AND t.thread_id=? AND (?='' OR EXISTS(SELECT 1 FROM project_repositories WHERE project_id=p.id AND id=?)) AND NOT EXISTS(SELECT 1 FROM project_work_threads WHERE thread_id=t.thread_id) AND (? OR (NOT EXISTS(SELECT 1 FROM project_conversation_work WHERE conversation_id=t.thread_id) AND NOT EXISTS(SELECT 1 FROM project_worker_runs WHERE thread_id=t.thread_id)))`, id, repo, goal, criteria, nowUnixMilli(), owner.Namespace, owner.Environment, owner.User, project, role, thread, repo, repo, request != "")); err != nil {
		return "", err
	}
	if request != "" {
		_, err := tx.ExecContext(ctx, `INSERT INTO project_conversation_work(conversation_id,item_id,request) VALUES(?,?,?)`, thread, id, request)
		return id, err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO project_work_threads(thread_id,item_id) VALUES(?,?)`, thread, id)
	return id, err
}

func (store *Store) OpenWorkItem(ctx context.Context, owner session.PersonalDataOwner, project, role, thread, repo, goal, criteria string) (string, error) {
	return store.OpenConversationWork(ctx, owner, project, role, thread, repo, goal, criteria, uuid.NewString())
}

func (store *Store) RecordWorkOutputRead(ctx context.Context, owner session.PersonalDataOwner, project, role, thread, run string, seq int64) error {
	if seq < 1 {
		return ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := workerChanged(tx.ExecContext(ctx, acknowledgeWorkerSQL+` AND w.status='completed'`, thread, run, project, role, owner.Namespace, owner.Environment, owner.User, project, thread, role, thread, thread)); err != nil {
		return err
	}
	if err := workerChanged(tx.ExecContext(ctx, `UPDATE project_work_attempts SET reviewed_seq=MAX(reviewed_seq,?) WHERE run_id=? AND EXISTS(SELECT 1 FROM project_work_links WHERE item_id=project_work_attempts.item_id AND thread_id=?)`, seq, run, thread)); err != nil {
		return err
	}
	return tx.Commit()
}

const acceptLatestAttempt = requireCompleteGroup + noPendingQuestion + ` AND (NOT EXISTS(SELECT 1 FROM project_deliveries WHERE item_id=i.id) OR EXISTS(SELECT 1 FROM project_work_attempts WHERE item_id=i.id)) AND ?=COALESCE((SELECT run_id FROM project_work_attempts WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1),'')
    AND (?='' OR EXISTS(SELECT 1 FROM project_worker_runs w JOIN project_work_attempts a ON a.run_id=w.id WHERE w.id=? AND a.item_id=i.id AND w.status='completed' AND w.ack_thread!='' AND a.reviewed_seq>0 AND (NOT EXISTS(SELECT 1 FROM project_delivery_scopes WHERE item_id=i.id) OR EXISTS(SELECT 1 FROM project_delivery_evidence WHERE run_id=w.id AND exit_code=0))))`

func (store *Store) AcceptWorkItem(ctx context.Context, owner session.PersonalDataOwner, project, role, thread, run, evidence string) error {
	item, err := store.WorkForAcceptance(ctx, owner, project, role, thread, "", run)
	if err != nil {
		return ErrConflict
	}
	return store.AcceptConversationWork(ctx, owner, project, role, thread, item.ID, run, evidence)
}

func (store *Store) WorkForAcceptance(ctx context.Context, owner session.PersonalDataOwner, project, role, thread, id, run string) (WorkItem, error) {
	if run != "" {
		record, err := store.ThreadWorker(ctx, owner, project, role, thread, run)
		if err != nil || record.WorkItemID == "" || id != "" && record.WorkItemID != id {
			return WorkItem{}, ErrConflict
		}
		id = record.WorkItemID
	}
	if id == "" {
		return store.ThreadWorkItem(ctx, owner, project, role, thread)
	}
	return store.ConversationItem(ctx, owner, project, role, thread, id)
}

func (store *Store) AcceptConversationWork(ctx context.Context, owner session.PersonalDataOwner, project, role, thread, id, run, evidence string) error {
	evidence = strings.TrimSpace(evidence)
	if evidence == "" || len(evidence) > 2048 {
		return ErrInvalid
	}
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_work_items AS i SET accepted_run=NULLIF(?,''),accepted_thread=?,evidence=? WHERE accepted_thread IS NULL AND project_id=? AND role_id=? AND EXISTS(SELECT 1 FROM projects p JOIN project_team m ON m.project_id=p.id AND m.role_id=i.role_id WHERE `+owned+` AND p.id=i.project_id AND p.archived=0 AND m.disabled=0) AND i.id=? AND EXISTS(SELECT 1 FROM project_work_links WHERE thread_id=? AND item_id=i.id) AND (?<>'' OR NOT EXISTS(SELECT 1 FROM project_assignments WHERE item_id=i.id))`+acceptLatestAttempt, run, thread, evidence, project, role, owner.Namespace, owner.Environment, owner.User, id, thread, run, run, run, run))
}
