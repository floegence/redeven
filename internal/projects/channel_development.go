package projects

import (
	"context"
	"database/sql"
	"encoding/hex"
	"errors"
	"maps"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var schemaV18 = func() map[string]string {
	current := maps.Clone(schemaV17)
	current["project_development_grants"] = `CREATE TABLE project_development_grants(id TEXT PRIMARY KEY NOT NULL, route TEXT NOT NULL REFERENCES project_channel_routes(id), project_id TEXT NOT NULL REFERENCES projects(id), revision INTEGER NOT NULL, account TEXT NOT NULL, role TEXT NOT NULL, role_version INTEGER NOT NULL, repository TEXT NOT NULL, baseline TEXT NOT NULL, worker TEXT NOT NULL, version TEXT NOT NULL, policy INTEGER NOT NULL, model TEXT NOT NULL, profile TEXT NOT NULL, issued INTEGER NOT NULL, expires INTEGER NOT NULL, after_row INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0)`
	current["project_development_jobs"] = `CREATE TABLE project_development_jobs(request TEXT PRIMARY KEY NOT NULL REFERENCES project_channel_requests(id), grant_id TEXT NOT NULL REFERENCES project_development_grants(id), started INTEGER NOT NULL, deadline INTEGER NOT NULL, failed INTEGER NOT NULL DEFAULT 0)`
	return current
}()

func createDevelopment(tx *sql.Tx) error {
	if _, err := tx.Exec(schema["project_development_grants"]); err != nil {
		return err
	}
	_, err := tx.Exec(schema["project_development_jobs"])
	return err
}

type DevelopmentScope struct {
	WorkerModel string `json:"worker_model,omitempty"`
	Repository  string `json:"repository_id"`
	Baseline    string `json:"baseline"`
	Worker      string `json:"worker"`
	Version     string `json:"worker_version"`
	Policy      int64  `json:"policy_revision"`
	RoleVersion int64  `json:"role_version"`
	Model       string `json:"model"`
	Profile     string `json:"profile"`
}

type DevelopmentGrant struct {
	DevelopmentScope
	ID      string `json:"id"`
	Name    string `json:"name"`
	Issued  int64  `json:"issued"`
	Expires int64  `json:"expires"`
	Used    int    `json:"used"`
}

func developmentGrantID(grant *DevelopmentGrant) string {
	if grant == nil {
		return ""
	}
	return grant.ID
}

type DevelopmentJob struct {
	Grant    DevelopmentGrant
	Request  string
	Goal     string
	Deadline int64
	Project  string
	Role     string
	Owner    session.PersonalDataOwner
}

const developmentRoute = answerRoute + ` JOIN project_development_grants g ON g.route=r.id AND g.project_id=p.id AND g.revision=r.revision AND g.account=l.account AND g.role=m.role_id AND g.role_version=v.version
 JOIN project_repositories repo ON repo.id=g.repository AND repo.project_id=p.id
 JOIN project_role_models binding ON binding.project_id=p.id AND binding.role_id=m.role_id LEFT JOIN project_execution policy ON policy.project_id=p.id`
const developmentActive = ` AND p.archived=0 AND m.disabled=0 AND g.worker=binding.agent AND g.revoked=0 AND g.issued<=? AND g.expires>? AND g.policy=max(binding.revision,COALESCE(json_extract(policy.policy,'$.revision'),0))`

func activeDevelopment(ctx context.Context, query answerQuery, owner session.PersonalDataOwner, project, route string) (*DevelopmentGrant, error) {
	var grant DevelopmentGrant
	now := nowUnixMilli()
	err := query.QueryRowContext(ctx, `SELECT g.id,g.role_version,g.repository,repo.name,g.baseline,g.worker,COALESCE(NULLIF(binding.model,''),CASE WHEN g.worker='redi' THEN g.model ELSE '' END),g.version,g.policy,g.model,g.profile,g.issued,g.expires,
 (SELECT count(*) FROM project_development_jobs job JOIN project_development_grants prior ON prior.id=job.grant_id WHERE prior.project_id=p.id AND job.started>?)`+developmentRoute+` WHERE `+owned+` AND p.id=? AND r.id=?`+developmentActive, now-answerDay, owner.Namespace, owner.Environment, owner.User, project, route, now, now).Scan(&grant.ID, &grant.RoleVersion, &grant.Repository, &grant.Name, &grant.Baseline, &grant.Worker, &grant.WorkerModel, &grant.Version, &grant.Policy, &grant.Model, &grant.Profile, &grant.Issued, &grant.Expires, &grant.Used)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &grant, err
}

func (store *Store) GrantDevelopment(ctx context.Context, link ChannelLink, scope DevelopmentScope, authorized func() bool) error {
	if _, err := hex.DecodeString(scope.Baseline); err != nil || len(scope.Baseline) != 40 && len(scope.Baseline) != 64 || scope.Model == "" || scope.Profile == "" || scope.Version == "" || scope.Worker == "" || authorized == nil || !authorized() {
		return ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	active, err := activeDevelopment(ctx, tx, link.Owner, link.Project, link.ID)
	if err != nil {
		return err
	}
	if active != nil {
		return ErrConflict
	}
	if err := checkWorkerModel(ctx, tx, link.Project, link.Role, scope.Worker, scope.WorkerModel, scope.Model); err != nil {
		return err
	}
	if err := checkExecution(ctx, tx, link.Project, link.Role, scope.Worker); err != nil {
		return err
	}
	now := nowUnixMilli()
	err = workerChanged(tx.ExecContext(ctx, `INSERT INTO project_development_grants SELECT ?,r.id,p.id,r.revision,l.account,m.role_id,v.version,repo.id,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(rowid),0) FROM project_channel_requests),0`+answerRoute+`
 JOIN project_repositories repo ON repo.project_id=p.id AND repo.id=?
 JOIN project_role_extensions ext ON ext.project_id=p.id AND ext.role_id=m.role_id AND ext.version=v.version
 JOIN project_role_models binding ON binding.project_id=p.id AND binding.role_id=m.role_id LEFT JOIN project_execution policy ON policy.project_id=p.id
 WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.disabled=0 AND r.id=? AND r.revision=? AND r.role_id=? AND l.account=? AND v.version=?
 AND max(binding.revision,COALESCE(json_extract(policy.policy,'$.revision'),0))=? AND EXISTS(SELECT 1 FROM json_each(ext.worker_agents) WHERE value=?)`, uuid.NewString(), scope.Baseline, scope.Worker, scope.Version, scope.Policy, scope.Model, scope.Profile, now, now+7*answerDay, scope.Repository, link.Owner.Namespace, link.Owner.Environment, link.Owner.User, link.Project, link.ID, link.Revision, link.Role, link.Account, scope.RoleVersion, scope.Policy, scope.Worker))
	if err != nil {
		return err
	}
	if !authorized() {
		return ErrConflict
	}
	return tx.Commit()
}

func (store *Store) RevokeDevelopment(ctx context.Context, link ChannelLink, id string) error {
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_development_grants SET revoked=? WHERE id=? AND revoked=0 AND route=? AND revision=? AND project_id IN (SELECT p.id FROM projects p WHERE `+owned+` AND p.id=?)`, nowUnixMilli(), id, link.ID, link.Revision, link.Owner.Namespace, link.Owner.Environment, link.Owner.User, link.Project))
}

func (store *Store) BeginDevelopment(ctx context.Context, link ChannelLink) (DevelopmentJob, error) {
	var job DevelopmentJob
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return job, err
	}
	defer tx.Rollback()
	grant, err := activeDevelopment(ctx, tx, link.Owner, link.Project, link.ID)
	if err != nil {
		return job, err
	}
	if grant == nil || grant.Used >= 5 {
		return job, ErrMissing
	}
	policy, err := loadExecution(ctx, tx, link.Project)
	if err != nil {
		return job, err
	}
	now := nowUnixMilli()
	job = DevelopmentJob{Grant: *grant, Project: link.Project, Role: link.Role, Owner: link.Owner, Deadline: min(grant.Expires, now+int64(30*time.Minute/time.Millisecond))}
	var body string
	err = tx.QueryRowContext(ctx, `SELECT q.id,q.body FROM project_channel_requests q JOIN project_development_grants g ON g.route=q.route AND g.id=? JOIN project_channel_links l ON l.id=g.route
 WHERE g.revision=? AND g.role=? AND g.account=? AND q.revision=g.revision AND q.created>g.issued AND q.rowid>g.after_row AND q.item_id IS NULL AND q.reply=''
 AND q.body GLOB '/develop *' AND trim(substr(q.body,10),char(9)||char(10)||char(13)||' ')<>'' AND instr(q.body,char(0))=0 AND EXISTS(SELECT 1 FROM json_each(l.plan,'$.Users') WHERE value=q.sender)
 AND NOT EXISTS(SELECT 1 FROM project_development_jobs WHERE request=q.id)
 AND NOT EXISTS(SELECT 1 FROM project_answer_attempts WHERE request=q.id)
 AND (SELECT count(*) FROM project_development_jobs job JOIN project_development_grants old ON old.id=job.grant_id JOIN project_channel_requests src ON src.id=job.request
 LEFT JOIN project_work_items item ON item.id=src.item_id WHERE old.project_id=g.project_id AND job.deadline>? AND job.failed=0 AND old.revoked=0 AND item.accepted_thread IS NULL
 AND NOT EXISTS(SELECT 1 FROM project_work_attempts a JOIN project_worker_runs w ON w.id=a.run_id WHERE a.item_id=item.id AND w.ended>0)) < ?
 ORDER BY q.created,q.rowid LIMIT 1`, grant.ID, link.Revision, link.Role, link.Account, now, min(2, policy.Concurrent)).Scan(&job.Request, &body)
	if errors.Is(err, sql.ErrNoRows) {
		return job, ErrMissing
	}
	if err != nil {
		return job, err
	}
	if err := checkExecution(ctx, tx, link.Project, link.Role, grant.Worker); err != nil {
		return job, err
	}
	job.Goal = strings.TrimSpace(strings.TrimPrefix(body, "/develop "))
	_, err = tx.ExecContext(ctx, `INSERT INTO project_development_jobs(request,grant_id,started,deadline) VALUES(?,?,?,?)`, job.Request, grant.ID, now, job.Deadline)
	if err != nil {
		return job, err
	}
	return job, tx.Commit()
}

func (store *Store) FailDevelopment(ctx context.Context, job DevelopmentJob) error {
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_development_jobs SET failed=1 WHERE request=? AND grant_id=? AND NOT EXISTS(SELECT 1 FROM project_channel_requests WHERE id=? AND item_id IS NOT NULL)`, job.Request, job.Grant.ID, job.Request))
}

func checkDevelopment(ctx context.Context, query answerQuery, owner session.PersonalDataOwner, request, thread string) (DevelopmentJob, error) {
	var job DevelopmentJob
	job.Request, job.Owner = request, owner
	now := nowUnixMilli()
	grant := &job.Grant
	err := query.QueryRowContext(ctx, `SELECT g.id,g.project_id,g.role,g.role_version,g.repository,g.baseline,g.worker,COALESCE(NULLIF(binding.model,''),CASE WHEN g.worker='redi' THEN g.model ELSE '' END),g.version,g.policy,g.model,g.profile,q.body,job.deadline`+developmentRoute+`
 JOIN project_development_jobs job ON job.grant_id=g.id JOIN project_channel_requests q ON q.id=job.request AND q.route=g.route AND q.revision=g.revision
 LEFT JOIN project_deliveries d ON d.item_id=q.item_id
 WHERE `+owned+developmentActive+` AND job.failed=0 AND job.request=? AND job.deadline>? AND q.reply='' AND EXISTS(SELECT 1 FROM json_each(l.plan,'$.Users') WHERE value=q.sender)
 AND ((?='' AND q.item_id IS NULL) OR d.origin=?)`, owner.Namespace, owner.Environment, owner.User, now, now, request, now, thread, thread).Scan(&grant.ID, &job.Project, &job.Role, &grant.RoleVersion, &grant.Repository, &grant.Baseline, &grant.Worker, &grant.WorkerModel, &grant.Version, &grant.Policy, &grant.Model, &grant.Profile, &job.Goal, &job.Deadline)
	if err != nil {
		return DevelopmentJob{}, ErrConflict
	}
	job.Goal = strings.TrimSpace(strings.TrimPrefix(job.Goal, "/develop "))
	return job, nil
}

func (store *Store) Development(ctx context.Context, owner session.PersonalDataOwner, request, thread string) (DevelopmentJob, error) {
	return checkDevelopment(ctx, store.db, owner, request, thread)
}
