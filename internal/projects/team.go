package projects

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"regexp"
	"slices"
	"strings"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

const ManagerName = "Manager Redi"

var schemaV28 = func() map[string]string {
	current := maps.Clone(schemaV27)
	current["project_role_greetings"] = `CREATE TABLE project_role_greetings (project_id TEXT NOT NULL, role_id TEXT NOT NULL, greeting TEXT NOT NULL, PRIMARY KEY(project_id,role_id), FOREIGN KEY(project_id,role_id) REFERENCES project_team(project_id,role_id))`
	return current
}()

func createRoleGreetings(tx *sql.Tx) error {
	_, err := tx.Exec(schema["project_role_greetings"])
	return err
}

func setRoleGreeting(ctx context.Context, tx *sql.Tx, project, role, greeting string) error {
	if greeting == "" {
		_, err := tx.ExecContext(ctx, `DELETE FROM project_role_greetings WHERE project_id=? AND role_id=?`, project, role)
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO project_role_greetings(project_id,role_id,greeting) VALUES(?,?,?) ON CONFLICT(project_id,role_id) DO UPDATE SET greeting=excluded.greeting`, project, role, greeting)
	return err
}

func CreatedRoleID(project, request string) string {
	return uuid.NewSHA1(uuid.NameSpaceOID, []byte("project-role\x00"+project+"\x00"+request)).String()
}

const managerSoul = `You are the project manager. Own outcomes across conversations. Understand the user's goal, check the current team and progress, reuse existing roles and split sustained work into bounded assignments with explicit acceptance criteria. Give specialists only the context and tools needed. Use the user's language. Track dependencies, decisions and risks. Verify evidence before reporting completion. Never assume an interrupted action was rolled back, repeat uncertain work, or grant yourself permissions.`

var teamSchema = map[string]string{
	"project_team":        `CREATE TABLE project_team (project_id TEXT NOT NULL REFERENCES projects(id), role_id TEXT NOT NULL, manager INTEGER NOT NULL DEFAULT 0 CHECK(manager IN (0,1)), disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1) AND manager+disabled<=1), avatar TEXT NOT NULL DEFAULT '', PRIMARY KEY(project_id,role_id))`,
	"project_one_manager": `CREATE UNIQUE INDEX project_one_manager ON project_team(project_id) WHERE manager=1`,
	"project_assignments": `CREATE TABLE project_assignments (item_id TEXT PRIMARY KEY NOT NULL REFERENCES project_work_items(id), source_thread TEXT NOT NULL REFERENCES project_threads(thread_id), target_thread TEXT UNIQUE NOT NULL REFERENCES project_threads(thread_id), request TEXT UNIQUE NOT NULL, digest BLOB NOT NULL, status TEXT NOT NULL DEFAULT 'pending', summary TEXT NOT NULL DEFAULT '')`,
	"project_decisions":   `CREATE TABLE project_decisions (project_id TEXT NOT NULL REFERENCES projects(id), request TEXT NOT NULL, thread_id TEXT NOT NULL REFERENCES project_threads(thread_id), note TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(project_id,request))`,
}

var schemaV7 = func() map[string]string {
	current := maps.Clone(schemaV6)
	maps.Copy(current, teamSchema)
	return current
}()

func RoleIcons() []string {
	return []string{"architect", "fullstack", "mobile", "operations", "quality", "product", "design"}
}

var portraitID = regexp.MustCompile(`^(portrait-(00[1-9]|0[1-9][0-9]|100)|(animal|object)-(0[1-9]|1[0-9]|20))$`)

func validAvatar(value string) bool {
	switch value {
	case "", "clay-default", "pixel-default", "bloom", "iris", "aster", "lotus", "daisy", "poppy", "cosmos":
		return true
	}
	value = strings.TrimPrefix(value, "pixel-")
	return slices.Contains(RoleIcons(), value) || portraitID.MatchString(value)
}

func createProjectTeams(tx *sql.Tx) error {
	for _, name := range []string{"project_team", "project_one_manager", "project_assignments", "project_decisions"} {
		if _, err := tx.Exec(teamSchema[name]); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`INSERT INTO project_team(project_id,role_id) SELECT DISTINCT project_id,id FROM project_role_versions`); err != nil {
		return err
	}
	rows, err := tx.Query(`SELECT id FROM projects`)
	if err != nil {
		return err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		if err := insertManager(context.Background(), tx, id, []string{NativeWorker}); err != nil {
			return err
		}
	}
	return nil
}

func insertManager(ctx context.Context, tx *sql.Tx, project string, agents []string) error {
	id := uuid.NewString()
	if _, err := tx.ExecContext(ctx, `INSERT INTO project_team(project_id,role_id,manager) VALUES(?,?,1)`, project, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO project_role_versions(project_id,id,version,name,soul) VALUES(?,?,1,?,?)`, project, id, ManagerName, managerSoul); err != nil {
		return err
	}
	workers, err := json.Marshal(agents)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO project_role_extensions(project_id,role_id,version,skills,mcp_connections,agent_plugins,worker_agents) VALUES(?,?,1,'[]','[]','[]',?)`, project, id, string(workers))
	return err
}

type Decision struct {
	ThreadID string `json:"thread_id"`
	Note     string `json:"note"`
	Created  int64  `json:"created_at_ms"`
}

func (store *Store) Decisions(ctx context.Context, owner session.PersonalDataOwner, project string, limit, offset int) ([]Decision, error) {
	if !validOwner(owner) || limit < 1 || limit > 50 || offset < 0 {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, `SELECT d.thread_id,d.note,d.created FROM project_decisions d JOIN projects p ON p.id=d.project_id WHERE `+owned+` AND p.id=? ORDER BY d.created DESC,d.rowid DESC LIMIT ? OFFSET ?`, owner.Namespace, owner.Environment, owner.User, project, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Decision{}
	for rows.Next() {
		var item Decision
		if err := rows.Scan(&item.ThreadID, &item.Note, &item.Created); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (store *Store) RecordDecision(ctx context.Context, owner session.PersonalDataOwner, project, thread, request, note string) error {
	if !validOwner(owner) || strings.TrimSpace(note) == "" || len(note) > 2048 || request == "" || len(request) > 128 {
		return ErrInvalid
	}
	return workerChanged(store.db.ExecContext(ctx, `INSERT INTO project_decisions(project_id,request,thread_id,note,created) SELECT p.id,?,t.thread_id,?,? FROM projects p JOIN project_threads t ON t.project_id=p.id JOIN project_team m ON m.project_id=p.id AND m.role_id=t.role_id WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.manager=1 AND t.thread_id=? ON CONFLICT(project_id,request) DO UPDATE SET note=excluded.note WHERE thread_id=excluded.thread_id AND note=excluded.note`, request, note, nowUnixMilli(), owner.Namespace, owner.Environment, owner.User, project, thread))
}

func roleEnabled(ctx context.Context, tx *sql.Tx, project, role string) error {
	var active bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_team WHERE project_id=? AND role_id=? AND disabled=0)`, project, role).Scan(&active); err != nil {
		return err
	}
	if !active {
		return ErrMissing
	}
	return nil
}

type WorkDependency struct {
	Item string `json:"work_item_id"`
	Run  string `json:"last_run_id,omitempty"`
}

type Assignment struct {
	Parent       string
	Dependencies []WorkDependency
	Source       string
	Repository   string
	Goal         string
	Criteria     string
}

type assignmentKey struct{}

func WithAssignment(ctx context.Context, assignment Assignment) context.Context {
	return context.WithValue(ctx, assignmentKey{}, assignment)
}

func bindAssignment(ctx context.Context, tx *sql.Tx, owner session.PersonalDataOwner, project, role, thread, request string, assignment Assignment) error {
	var digest []byte
	err := tx.QueryRowContext(ctx, `SELECT intent.digest FROM project_thread_intents intent JOIN project_threads src ON src.thread_id=? AND src.project_id=intent.project_id JOIN project_team m ON m.project_id=src.project_id AND m.role_id=src.role_id JOIN project_team target ON target.project_id=m.project_id AND target.role_id=intent.role_id WHERE intent.namespace=? AND intent.environment=? AND intent.actor=? AND intent.project_id=? AND intent.request=? AND m.manager=1 AND target.manager=0 AND target.disabled=0 AND intent.role_id=? AND intent.role_version=(SELECT MAX(version) FROM project_role_versions WHERE project_id=? AND id=?)`, assignment.Source, owner.Namespace, owner.Environment, owner.User, project, request, role, project, role).Scan(&digest)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrConflict
	}
	if err != nil {
		return err
	}
	var previous []byte
	err = tx.QueryRowContext(ctx, `SELECT digest FROM project_assignments WHERE target_thread=? AND request=?`, thread, request).Scan(&previous)
	if err == nil {
		if !bytes.Equal(previous, digest) {
			return ErrConflict
		}
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	item, err := openWorkItem(ctx, tx, owner, project, role, thread, assignment.Repository, assignment.Goal, assignment.Criteria)
	if err != nil {
		return err
	}
	if len(assignment.Dependencies) > 0 {
		if len(assignment.Dependencies) > 16 {
			return ErrInvalid
		}
		seen := map[string]bool{}
		for _, dependency := range assignment.Dependencies {
			if dependency.Item == "" || seen[dependency.Item] {
				return ErrInvalid
			}
			seen[dependency.Item] = true
			var ready bool
			err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_work_items WHERE project_id=? AND id=? AND accepted_thread IS NOT NULL AND COALESCE(accepted_run,'')=? AND evidence<>'')`, project, dependency.Item, dependency.Run).Scan(&ready)
			if err != nil {
				return err
			}
			if !ready {
				return ErrConflict
			}
		}
		data, err := json.Marshal(assignment.Dependencies)
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO project_work_progress(item_id,dependencies) VALUES(?,?)`, item, string(data)); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO project_assignments(item_id,source_thread,target_thread,request,digest) VALUES(?,?,?,?,?)`, item, assignment.Source, thread, request, digest)
	if err != nil || assignment.Parent == "" {
		return err
	}
	return bindWorkGroup(ctx, tx, project, assignment.Source, assignment.Parent, item)
}

func (store *Store) UpdateWork(ctx context.Context, owner session.PersonalDataOwner, project, thread, item, goal, criteria string, revision int64) error {
	if strings.TrimSpace(goal) == "" || strings.TrimSpace(criteria) == "" || len(goal) > 2048 || len(criteria) > 2048 {
		return ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = workerChanged(tx.ExecContext(ctx, `UPDATE project_work_items AS i SET goal=?,criteria=? WHERE project_id=? AND id=? AND accepted_thread IS NULL AND NOT EXISTS(SELECT 1 FROM project_work_attempts WHERE item_id=i.id) AND NOT EXISTS(SELECT 1 FROM project_assignments WHERE item_id=i.id) AND NOT EXISTS(SELECT 1 FROM project_work_children WHERE parent=i.id) AND NOT EXISTS(SELECT 1 FROM project_deliveries WHERE item_id=i.id) AND EXISTS(SELECT 1 FROM projects p JOIN project_threads t ON t.project_id=p.id JOIN project_team m ON m.project_id=p.id AND m.role_id=t.role_id WHERE `+owned+` AND p.id=i.project_id AND p.revision=? AND p.archived=0 AND t.thread_id=? AND m.manager=1)`, goal, criteria, project, item, owner.Namespace, owner.Environment, owner.User, revision, thread)); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE projects SET revision=revision+1,updated=? WHERE id=?`, nowUnixMilli(), project); err != nil {
		return err
	}
	return tx.Commit()
}

func (store *Store) ClaimAssignment(ctx context.Context, thread, request string) error {
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_assignments SET status='running' WHERE target_thread=? AND request=? AND status='pending'`, thread, request))
}

func (store *Store) FinishAssignment(ctx context.Context, thread, request, status, summary string) error {
	if status == "" || status == "pending" || len(summary) > 2048 {
		return ErrInvalid
	}
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_assignments SET status=?,summary=? WHERE target_thread=? AND request=? AND status='running'`, status, summary, thread, request))
}

func (store *Store) ManagerAccept(ctx context.Context, owner session.PersonalDataOwner, project, thread, item, run, evidence string) error {
	if strings.TrimSpace(evidence) == "" || len(evidence) > 2048 || !validOwner(owner) {
		return ErrInvalid
	}
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_work_items AS i SET accepted_run=NULLIF(?,''),accepted_thread=?,evidence=? WHERE id=? AND project_id=? AND accepted_thread IS NULL AND EXISTS(SELECT 1 FROM projects p JOIN project_threads t ON t.project_id=p.id JOIN project_team m ON m.project_id=p.id AND m.role_id=t.role_id WHERE `+owned+` AND p.id=i.project_id AND p.archived=0 AND t.thread_id=? AND m.manager=1) AND (?<>'' OR EXISTS(SELECT 1 FROM project_assignment_reports WHERE item_id=i.id) OR NOT EXISTS(SELECT 1 FROM project_assignments WHERE item_id=i.id AND (status<>'completed' OR trim(summary)='')))`+acceptLatestAttempt, run, thread, strings.TrimSpace(evidence), item, project, owner.Namespace, owner.Environment, owner.User, thread, run, run, run, run))
}
