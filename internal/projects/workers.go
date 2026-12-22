package projects

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

const workerRunsSchema = `CREATE TABLE project_worker_runs (id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, role_id TEXT NOT NULL, thread_id TEXT NOT NULL, turn_id TEXT NOT NULL, run_id TEXT NOT NULL, call_id TEXT NOT NULL, worker_id TEXT NOT NULL, cli_version TEXT NOT NULL, cwd TEXT NOT NULL, task TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('accepted','running','completed','failed','cancelled','interrupted','unknown')), started INTEGER NOT NULL, ended INTEGER NOT NULL DEFAULT 0, notice TEXT NOT NULL DEFAULT '', ack_thread TEXT NOT NULL DEFAULT '', UNIQUE(thread_id,turn_id,call_id), FOREIGN KEY(project_id,thread_id) REFERENCES project_threads(project_id,thread_id))`
const workerInboxIndex = `CREATE INDEX project_worker_inbox_idx ON project_worker_runs(project_id,role_id,ack_thread,ended,id)`

func createWorkerRuns(tx *sql.Tx) error {
	if _, err := tx.Exec(workerRunsSchema); err != nil {
		return err
	}
	_, err := tx.Exec(workerInboxIndex)
	return err
}

type WorkerProgress struct {
	Revision string `json:"revision,omitempty"`
	changed  chan struct{}
	PID      int    `json:"pid,omitempty"`
	Phase    string `json:"phase"`
	Since    int64  `json:"since_ms"`
}

func (store *Store) SetWorkerProgress(id, phase string, pid int) {
	var previous any
	if phase == "" {
		previous, _ = store.workerProgress.LoadAndDelete(id)
	} else {
		previous, _ = store.workerProgress.Swap(id, &WorkerProgress{Phase: phase, Since: nowUnixMilli(), PID: pid, Revision: uuid.NewString(), changed: make(chan struct{})})
	}
	if previous != nil {
		close(previous.(*WorkerProgress).changed)
	}
}

func (store *Store) WorkerOutputChanged(id string) {
	if value, ok := store.workerProgress.Load(id); ok {
		previous := value.(*WorkerProgress)
		next := *previous
		next.Revision, next.changed = uuid.NewString(), make(chan struct{})
		if store.workerProgress.CompareAndSwap(id, previous, &next) {
			close(previous.changed)
		}
	}
}

func (progress *WorkerProgress) Wait(ctx context.Context, revision string) bool {
	if progress == nil || revision == "" || revision != progress.Revision {
		return false
	}
	select {
	case <-ctx.Done():
	case <-progress.changed:
	case <-time.After(10 * time.Second):
	}
	return true
}

type WorkerRun struct {
	Scratch            bool            `json:"-"`
	WorkerModel        string          `json:"worker_model,omitempty"`
	Tools              []string        `json:"worker_tools,omitempty"`
	Ended              int64           `json:"ended_at_ms,omitempty"`
	RouteRevision      *int64          `json:"-"`
	Progress           *WorkerProgress `json:"progress,omitempty"`
	DevelopmentRequest string          `json:"-"`
	ReturnedDigest     string          `json:"-"`
	WorkItemID         string          `json:"work_item_id,omitempty"`
	Predecessor        string          `json:"previous_run_id,omitempty"`
	Acknowledged       bool            `json:"acknowledged"`
	RepositoryID       string          `json:"repository_id"`
	ID                 string          `json:"work_id"`
	ProjectID          string          `json:"project_id"`
	RoleID             string          `json:"role_id"`
	ThreadID           string          `json:"thread_id"`
	WorkerID           string          `json:"worker_agent_id"`
	Task               string          `json:"task"`
	Status             string          `json:"status"`
	Notice             string          `json:"notice,omitempty"`
	Started            int64           `json:"started_at_ms"`
}

func (store *Store) WorkerRepositories(ctx context.Context, owner session.PersonalDataOwner, projectID string) ([]Repository, error) {
	rows, err := store.db.QueryContext(ctx, `SELECT r.id,r.name,r.path FROM project_repositories r JOIN projects p ON p.id=r.project_id WHERE `+owned+` AND p.id=? AND p.archived=0 ORDER BY r.name,r.id`, owner.Namespace, owner.Environment, owner.User, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var repositories []Repository
	for rows.Next() {
		var repo Repository
		if err := rows.Scan(&repo.ID, &repo.Name, &repo.Path); err != nil {
			return nil, err
		}
		repositories = append(repositories, repo)
	}
	return repositories, rows.Err()
}

const NativeWorker = "redi"

func (store *Store) ReserveWorker(ctx context.Context, owner session.PersonalDataOwner, w WorkerRun, turn, run, call, version, cwd string) error {
	redi := w.WorkerID == NativeWorker
	withoutDirectory := redi && w.RepositoryID == ""
	if w.Scratch && (redi || w.RepositoryID != "" || w.DevelopmentRequest != "" || !slices.Contains(DevelopmentWorkers(), w.WorkerID)) {
		return ErrInvalid
	}
	if redi && (!ValidWorkerModel(NativeWorker, w.WorkerModel) || version != "native") || withoutDirectory && (cwd != "" || w.DevelopmentRequest != "") {
		return ErrInvalid
	}
	if !validOwner(owner) || w.ID == "" || turn == "" || run == "" || call == "" || version == "" || !withoutDirectory && !validRepoPath(cwd) {
		return ErrInvalid
	}
	queued := false
	if w.RouteRevision != nil && w.Predecessor == "" {
		gate := &store.admissions
		gate.mu.Lock()
		ticket := gate.starting
		queued = ticket != nil && ticket.owner == owner && ticket.project == w.ProjectID && ticket.role == w.RoleID && ticket.item == w.WorkItemID && ticket.ID == w.ID && ticket.Worker == w.WorkerID && ticket.Model == w.WorkerModel
		gate.mu.Unlock()
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := roleEnabled(ctx, tx, w.ProjectID, w.RoleID); err != nil {
		if err == ErrMissing {
			return ErrConflict
		}
		return err
	}
	if w.DevelopmentRequest == "" {
		var unattended bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_delivery_scopes WHERE item_id=? AND reason='unattended' AND NOT EXISTS(SELECT 1 FROM project_scope_renewals WHERE item_id=?))`, w.WorkItemID, w.WorkItemID).Scan(&unattended); err != nil {
			return err
		}
		if unattended {
			return ErrConflict
		}
	} else {
		job, err := checkDevelopment(ctx, tx, owner, w.DevelopmentRequest, w.ThreadID)
		if err != nil || w.Predecessor != "" || job.Project != w.ProjectID || job.Role != w.RoleID || job.Grant.WorkerModel != w.WorkerModel || job.Grant.Worker != w.WorkerID || job.Grant.Version != version || job.Grant.Repository != w.RepositoryID {
			return ErrConflict
		}
	}
	if err := checkRoutedExecution(ctx, tx, w.ProjectID, w.RoleID, w.WorkerID, w.RouteRevision); err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `INSERT INTO project_worker_runs(id,project_id,role_id,thread_id,turn_id,run_id,call_id,worker_id,cli_version,cwd,task,status,started) SELECT ?,p.id,t.role_id,t.thread_id,?,?,?,?,?,?,?,'accepted',? FROM projects p JOIN project_threads t ON t.project_id=p.id JOIN project_role_extensions e ON e.project_id=p.id AND e.role_id=t.role_id AND e.version=t.role_version WHERE `+owned+` AND p.id=? AND p.archived=0 AND t.role_id=? AND t.thread_id=? AND (? OR ((? OR EXISTS(SELECT 1 FROM project_repositories WHERE project_id=p.id AND path=? AND id=?)) AND EXISTS(SELECT 1 FROM json_each(e.worker_agents) WHERE value=?) AND EXISTS(SELECT 1 FROM json_each((SELECT worker_agents FROM project_role_extensions WHERE project_id=p.id AND role_id=t.role_id ORDER BY version DESC LIMIT 1)) WHERE value=?))) ON CONFLICT DO NOTHING`, w.ID, turn, run, call, w.WorkerID, version, cwd, w.Task, time.Now().UnixMilli(), owner.Namespace, owner.Environment, owner.User, w.ProjectID, w.RoleID, w.ThreadID, withoutDirectory, w.Scratch, cwd, w.RepositoryID, w.WorkerID, w.WorkerID)
	if err := workerChanged(result, err); err != nil {
		return err
	}
	var blocked bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_deliveries d WHERE d.item_id=? AND (NOT EXISTS(SELECT 1 FROM project_native_deliveries n WHERE n.item_id=d.item_id) OR NOT EXISTS(SELECT 1 FROM json_each(d.workers) WHERE value=?)))
	 OR EXISTS(SELECT 1 FROM project_delivery_scopes WHERE item_id=? AND (worker<>? OR version<>? OR expires<=?))
	 OR (NOT EXISTS(SELECT 1 FROM project_delivery_scopes WHERE item_id=?) AND EXISTS(SELECT 1 FROM project_worker_runs w WHERE w.id<>? AND w.cwd<>'' AND w.cwd=? AND w.status IN ('accepted','running','unknown') AND NOT EXISTS(SELECT 1 FROM project_work_attempts a JOIN project_delivery_scopes s ON s.item_id=a.item_id WHERE a.run_id=w.id)))`, w.WorkItemID, w.WorkerID, w.WorkItemID, w.WorkerID, version, nowUnixMilli(), w.WorkItemID, w.ID, cwd).Scan(&blocked); err != nil {
		return err
	}
	if blocked {
		return ErrConflict
	}
	if err := reserveWorkerModel(ctx, tx, w, queued); err != nil {
		return err
	}
	if withoutDirectory || w.Scratch {
		var denied bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_deliveries WHERE item_id=?) OR EXISTS(SELECT 1 FROM project_worker_runs WHERE id=? AND worker_id<>?)`, w.WorkItemID, w.Predecessor, w.WorkerID).Scan(&denied); err != nil {
			return err
		}
		if denied {
			return ErrConflict
		}
	}
	if w.Predecessor != "" {
		var digest string
		err := tx.QueryRowContext(ctx, `SELECT COALESCE((SELECT CASE WHEN returned=0 THEN NULL ELSE digest END FROM project_handoffs WHERE run_id=?),''), EXISTS(SELECT 1 FROM project_handoffs WHERE run_id=? AND returned=0)`, w.Predecessor, w.Predecessor).Scan(&digest, &blocked)
		if err != nil {
			return err
		}
		if blocked || digest != w.ReturnedDigest {
			return ErrConflict
		}
	}
	if err := workerChanged(tx.ExecContext(ctx, `INSERT INTO project_work_attempts(run_id,item_id,predecessor) SELECT ?,i.id,? FROM project_work_items i JOIN project_work_links t ON t.item_id=i.id WHERE i.project_id=? AND i.role_id=? AND i.id=? AND i.repository_id=? AND t.thread_id=? AND i.accepted_thread IS NULL AND NOT EXISTS(SELECT 1 FROM project_assignment_reports WHERE item_id=i.id) AND ?=COALESCE((SELECT run_id FROM project_work_attempts WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1),'') AND (?='' OR EXISTS(SELECT 1 FROM project_worker_runs WHERE id=? AND ended>0 AND ack_thread!='' AND status!='unknown'))`+noPendingQuestion+` ON CONFLICT DO NOTHING`, w.ID, w.Predecessor, w.ProjectID, w.RoleID, w.WorkItemID, w.RepositoryID, w.ThreadID, w.Predecessor, w.Predecessor, w.Predecessor)); err != nil {
		return err
	}
	return tx.Commit()
}

func workerChanged(result sql.Result, err error) error {
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err == nil && count != 1 {
		return ErrConflict
	}
	return err
}

func (store *Store) WorkerStarted(ctx context.Context, id string) error {
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_worker_runs SET status='running' WHERE id=? AND status='accepted'`, id))
}

func (store *Store) SettleWorker(ctx context.Context, id, status, notice string) error {
	switch status {
	case "failed", "interrupted", "completed", "unknown", "cancelled":
	default:
		return ErrInvalid
	}
	if notice == "" || len(notice) > 2048 {
		return ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := nowUnixMilli()
	if err := workerChanged(tx.ExecContext(ctx, `UPDATE project_worker_runs SET status=?,notice=?,ended=CASE WHEN ended=0 THEN ? ELSE ended END WHERE id=? AND (ended=0 OR (status=? AND notice=?))`, status, notice, now, id, status, notice)); err != nil {
		return err
	}
	if status != "completed" {
		if _, err := tx.ExecContext(ctx, `UPDATE project_delivery_scopes SET expires=min(expires,?) WHERE reason='unattended' AND item_id=(SELECT item_id FROM project_work_attempts WHERE run_id=?) AND NOT EXISTS(SELECT 1 FROM project_scope_renewals renewed WHERE renewed.item_id=project_delivery_scopes.item_id)`, now, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (store *Store) RecoverWorkerObservation(ctx context.Context) error {
	if _, err := store.db.ExecContext(ctx, `UPDATE project_development_jobs SET failed=1 WHERE failed=0 AND NOT EXISTS(SELECT 1 FROM project_channel_requests q JOIN project_work_items item ON item.id=q.item_id WHERE q.id=project_development_jobs.request AND item.accepted_thread IS NOT NULL)`); err != nil {
		return err
	}
	if _, err := store.db.ExecContext(ctx, `UPDATE project_assignments SET status='unknown' WHERE status='running'`); err != nil {
		return err
	}
	_, err := store.db.ExecContext(ctx, `UPDATE project_worker_runs SET status='unknown',ended=?,notice='Executor observation was lost. Process state, changes and partial output are unconfirmed. Inspect the repository; do not automatically retry.' WHERE ended=0`, time.Now().UnixMilli())
	return err
}

func (store *Store) workerSummaries(ctx context.Context, owner session.PersonalDataOwner, projectID, condition string, args ...any) ([]WorkerRun, error) {
	return store.queryWorkerRows(ctx, owner, projectID, false, condition, args...)
}

// Only the owner's item history needs the original assignment. Keep the active
// list and model-facing receipts bounded, including follow-up inspections.
func (store *Store) queryWorkerRows(ctx context.Context, owner session.PersonalDataOwner, projectID string, fullTask bool, condition string, args ...any) ([]WorkerRun, error) {
	params := append([]any{fullTask, owner.Namespace, owner.Environment, owner.User, projectID}, args...)
	rows, err := store.db.QueryContext(ctx, `SELECT w.id,p.id,w.role_id,w.thread_id,w.worker_id,CASE WHEN ? THEN w.task ELSE substr(w.task,1,200) END,w.status,w.notice,w.started,w.ended,COALESCE(i.repository_id,r.id,''),COALESCE(a.item_id,''),COALESCE(a.predecessor,''),w.ack_thread!='',COALESCE((SELECT model FROM project_worker_models WHERE item_id=a.item_id),''),(SELECT json_group_array(tool ORDER BY seq) FROM project_redi_steps WHERE run_id=w.id) FROM projects p JOIN project_worker_runs w ON w.project_id=p.id LEFT JOIN project_work_attempts a ON a.run_id=w.id LEFT JOIN project_work_items i ON i.id=a.item_id LEFT JOIN project_repositories r ON r.project_id=p.id AND r.path=w.cwd WHERE `+owned+` AND p.id=? AND `+condition, params...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []WorkerRun{}
	for rows.Next() {
		var item WorkerRun
		var tools string
		if err := rows.Scan(&item.ID, &item.ProjectID, &item.RoleID, &item.ThreadID, &item.WorkerID, &item.Task, &item.Status, &item.Notice, &item.Started, &item.Ended, &item.RepositoryID, &item.WorkItemID, &item.Predecessor, &item.Acknowledged, &item.WorkerModel, &tools); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(tools), &item.Tools); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (store *Store) withProgress(runs []WorkerRun) []WorkerRun {
	for index, item := range runs {
		if progress, ok := store.workerProgress.Load(item.ID); ok && item.Status == "running" {
			value := *progress.(*WorkerProgress)
			runs[index].Progress = &value
		}
	}
	return runs
}

func (store *Store) ActiveWorkers(ctx context.Context, owner session.PersonalDataOwner, projectID string) ([]WorkerRun, error) {
	if err := store.ProjectExists(ctx, owner, projectID, true); err != nil {
		return nil, err
	}
	rows, err := store.workerSummaries(ctx, owner, projectID, "w.ended=0 ORDER BY w.started DESC,w.id")
	return store.withProgress(rows), err
}

type WorkerHandoff struct {
	ID         string `json:"work_id"`
	WorkItemID string `json:"work_item_id"`
	TurnID     string `json:"turn_id"`
	RunID      string `json:"run_id"`
	WorkerID   string `json:"worker_agent_id"`
	Status     string `json:"status"`
}

func (store *Store) WorkerHandoffs(ctx context.Context, owner session.PersonalDataOwner, project, thread string) ([]WorkerHandoff, error) {
	binding, found, err := store.Thread(ctx, owner, thread)
	if err != nil {
		return nil, err
	}
	if !found || binding.ProjectID != project {
		return nil, ErrMissing
	}
	var pending []WorkerHandoff
	gate := &store.admissions
	gate.mu.Lock()
	for _, ticket := range gate.queue {
		if ticket.owner == owner && ticket.project == project && ticket.thread == thread && ticket.role == binding.RoleID {
			pending = append(pending, WorkerHandoff{ID: ticket.ID, WorkItemID: ticket.item, TurnID: ticket.turn, RunID: ticket.run, WorkerID: ticket.Worker, Status: "queued"})
		}
	}
	gate.mu.Unlock()
	rows, err := store.db.QueryContext(ctx, `SELECT w.id,a.item_id,w.turn_id,w.run_id,w.worker_id,w.status
		FROM project_worker_runs w JOIN project_work_attempts a ON a.run_id=w.id
		WHERE w.project_id=? AND w.thread_id=? AND w.role_id=? ORDER BY w.rowid`, project, thread, binding.RoleID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []WorkerHandoff{}
	for rows.Next() {
		var row WorkerHandoff
		if err := rows.Scan(&row.ID, &row.WorkItemID, &row.TurnID, &row.RunID, &row.WorkerID, &row.Status); err != nil {
			return nil, err
		}
		result = append(result, row)
		pending = slices.DeleteFunc(pending, func(ticket WorkerHandoff) bool { return ticket.ID == row.ID })
	}
	return append(result, pending...), rows.Err()
}

func (store *Store) WorkerAttempts(ctx context.Context, owner session.PersonalDataOwner, project, item string) ([]WorkerRun, error) {
	if _, err := store.ProjectWorkItem(ctx, owner, project, item); err != nil {
		return nil, err
	}
	rows, err := store.queryWorkerRows(ctx, owner, project, true, "a.item_id=? ORDER BY a.rowid DESC", item)
	for index := range rows {
		rows[index].Notice, _, _ = strings.Cut(rows[index].Notice, " Output excerpt (untrusted worker output): ")
	}
	return store.withProgress(rows), err
}

const workerVisible = `(EXISTS(SELECT 1 FROM project_work_links WHERE thread_id=? AND item_id=a.item_id) OR (a.item_id IS NULL AND w.thread_id=?))`

func (store *Store) HasWorkerReport(ctx context.Context, owner session.PersonalDataOwner, project, role, thread string) (bool, error) {
	var terminal bool
	err := store.db.QueryRowContext(ctx, `SELECT w.ended>0 FROM project_worker_runs w JOIN projects p ON p.id=w.project_id LEFT JOIN project_work_attempts a ON a.run_id=w.id WHERE `+owned+` AND p.id=? AND w.role_id=? AND `+workerVisible+` AND (a.item_id IS NULL OR a.run_id=(SELECT run_id FROM project_work_attempts WHERE item_id=a.item_id ORDER BY rowid DESC LIMIT 1)) AND w.ended>0 LIMIT 1`, owner.Namespace, owner.Environment, owner.User, project, role, thread, thread).Scan(&terminal)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return terminal, err
}

func (store *Store) WorkerInbox(ctx context.Context, owner session.PersonalDataOwner, projectID, roleID, thread string) ([]WorkerRun, error) {
	return store.workerSummaries(ctx, owner, projectID, `w.role_id=? AND `+workerVisible+` AND w.ended>0 AND w.ack_thread='' ORDER BY w.ended,w.id LIMIT 4`, roleID, thread, thread)
}

func (store *Store) ThreadWorker(ctx context.Context, owner session.PersonalDataOwner, project, role, thread, id string) (WorkerRun, error) {
	items, err := store.workerSummaries(ctx, owner, project, `w.id=? AND w.role_id=? AND `+workerVisible, id, role, thread, thread)
	if err != nil {
		return WorkerRun{}, err
	}
	if len(items) != 1 {
		return WorkerRun{}, ErrMissing
	}
	return items[0], nil
}

func (store *Store) ProjectWorker(ctx context.Context, owner session.PersonalDataOwner, projectID, id string) (WorkerRun, error) {
	items, err := store.workerSummaries(ctx, owner, projectID, `w.id=?`, id)
	if err != nil {
		return WorkerRun{}, err
	}
	if len(items) != 1 {
		return WorkerRun{}, ErrMissing
	}
	return items[0], nil
}

const acknowledgeWorkerSQL = `UPDATE project_worker_runs AS w SET ack_thread=CASE WHEN ack_thread='' THEN ? ELSE ack_thread END WHERE id=? AND project_id=? AND role_id=? AND ended>0 AND EXISTS(SELECT 1 FROM projects p JOIN project_threads t ON t.project_id=p.id LEFT JOIN project_work_attempts a ON a.run_id=w.id WHERE ` + owned + ` AND p.id=? AND t.thread_id=? AND t.role_id=? AND ` + workerVisible + `)`

func (store *Store) AcknowledgeWorker(ctx context.Context, owner session.PersonalDataOwner, projectID, roleID, threadID, id string) error {
	return workerChanged(store.db.ExecContext(ctx, acknowledgeWorkerSQL, threadID, id, projectID, roleID, owner.Namespace, owner.Environment, owner.User, projectID, threadID, roleID, threadID, threadID))
}
