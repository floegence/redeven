package projects

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/session"
)

var schemaV15 = func() map[string]string {
	current := maps.Clone(schemaV14)
	current["project_execution"] = `CREATE TABLE project_execution(project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id), policy TEXT NOT NULL CHECK(json_valid(policy)))`
	current["project_patch_receipts"] = `CREATE TABLE project_patch_receipts(run_id TEXT PRIMARY KEY NOT NULL REFERENCES project_delivery_evidence(run_id), status TEXT NOT NULL CHECK(status IN ('unknown','applied')), created INTEGER NOT NULL)`
	current["project_work_progress"] = `CREATE TABLE project_work_progress(item_id TEXT PRIMARY KEY NOT NULL REFERENCES project_work_items(id), dependencies TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(dependencies)), seen TEXT NOT NULL DEFAULT '')`
	current["project_reply_grants"] = `CREATE TABLE project_reply_grants(route TEXT PRIMARY KEY NOT NULL REFERENCES project_channel_routes(id), revision INTEGER NOT NULL, role_version INTEGER NOT NULL, issued INTEGER NOT NULL, expires INTEGER NOT NULL, after_row INTEGER NOT NULL)`
	return current
}()

func createExecution(tx *sql.Tx) error {
	for _, table := range []string{"project_execution", "project_patch_receipts", "project_reply_grants", "project_work_progress"} {
		if _, err := tx.Exec(schema[table]); err != nil {
			return err
		}
	}
	return nil
}

type WorkerPreference struct {
	Mode        string `json:"mode"`
	Worker      string `json:"worker,omitempty"`
	Instruction string `json:"instruction,omitempty"`
}

// AntigravityLauncher selects a fixed, supported entry point. Empty keeps
// existing projects on the standalone CLI.
type AntigravityLauncher string

const Magpie AntigravityLauncher = "magpie"

// The reviewed CLI identity also distinguishes launches through Magpie from
// the same version of standalone agy. Legacy standalone identities stay valid.
const MagpieVersionPrefix = "magpie agy run · "

func (launcher AntigravityLauncher) Valid() bool { return launcher == "" || launcher == Magpie }

type ExecutionPolicy struct {
	AntigravityLauncher AntigravityLauncher         `json:"antigravity_launcher,omitempty"`
	WorkerModels        map[string]string           `json:"worker_models,omitempty"`
	Default             WorkerPreference            `json:"default"`
	Roles               map[string]WorkerPreference `json:"roles"`
	Concurrent          int                         `json:"concurrent"`
	PerDay              int                         `json:"per_day"`
	Revision            int64                       `json:"revision,omitempty"`
}

func (policy ExecutionPolicy) ForRole(role string) WorkerPreference {
	if override, ok := policy.Roles[role]; ok && policy.Default.Mode != "fixed" {
		return override
	}
	return policy.Default
}

// WorkerRoute is the live policy and the overlap between this conversation's
// pinned permissions and the enabled role. Never grant a newly added Worker.
type WorkerRoute struct {
	AntigravityLauncher AntigravityLauncher
	WorkerModels        map[string]string
	Preference          WorkerPreference
	Workers             []string
	Revision            int64
}

func (policy ExecutionPolicy) Route(role string, workers []string) WorkerRoute {
	return WorkerRoute{AntigravityLauncher: policy.AntigravityLauncher, WorkerModels: policy.WorkerModels, Preference: policy.ForRole(role), Revision: policy.Revision, Workers: workers}
}

func (store *Store) WorkerRoute(ctx context.Context, owner session.PersonalDataOwner, project, role string, pinned []string) (WorkerRoute, error) {
	var route WorkerRoute
	if !validOwner(owner) {
		return route, ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return route, err
	}
	defer tx.Rollback()
	var raw string
	err = tx.QueryRowContext(ctx, `SELECT e.worker_agents FROM projects p JOIN project_team m ON m.project_id=p.id
 JOIN project_role_extensions e ON e.project_id=p.id AND e.role_id=m.role_id
 WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.role_id=? AND m.disabled=0 ORDER BY e.version DESC LIMIT 1`, owner.Namespace, owner.Environment, owner.User, project, role).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return route, ErrMissing
	}
	if err != nil {
		return route, err
	}
	var current []string
	if err := json.Unmarshal([]byte(raw), &current); err != nil {
		return route, err
	}
	policy, err := loadExecution(ctx, tx, project)
	if err != nil {
		return route, err
	}
	return policy.Route(role, slices.DeleteFunc(current, func(id string) bool { return !slices.Contains(pinned, id) })), nil
}

// DevelopmentWorkers gives the stable tie order for equal loads. Append new
// adapters so installing one does not reorder existing choices.
func DevelopmentWorkers() []string {
	return []string{"codex", "opencode", "pi", "claude_code", "antigravity"}
}

func (pref WorkerPreference) valid() bool {
	if pref.Mode == "instruction" {
		return pref.Worker == "" && strings.TrimSpace(pref.Instruction) != "" && utf8.ValidString(pref.Instruction) && utf8.RuneCountInString(pref.Instruction) <= 280 && !strings.ContainsRune(pref.Instruction, 0)
	}
	if pref.Instruction != "" {
		return false
	}
	if pref.Mode == "auto" {
		return pref.Worker == ""
	}
	return (pref.Mode == "prefer" || pref.Mode == "fixed") && slices.Contains(DevelopmentWorkers(), pref.Worker)
}

func saveExecution(ctx context.Context, tx *sql.Tx, project string, change Change) error {
	if change.Execution == nil {
		return ErrInvalid
	}
	policy := *change.Execution
	if !policy.AntigravityLauncher.Valid() || !policy.Default.valid() || policy.Concurrent < 1 || policy.Concurrent > 8 || policy.PerDay < 0 || policy.PerDay > 10000 || len(policy.Roles) > 128 || policy.Default.Mode == "fixed" && len(policy.Roles) > 0 {
		return ErrInvalid
	}
	for worker, model := range policy.WorkerModels {
		if !ValidWorkerModel(worker, model) {
			return ErrInvalid
		}
	}
	for role, override := range policy.Roles {
		if !override.valid() || roleEnabled(ctx, tx, project, role) != nil {
			return ErrInvalid
		}
		if override.Worker != "" {
			var allowed bool
			if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM json_each((SELECT worker_agents FROM project_role_extensions WHERE project_id=? AND role_id=? ORDER BY version DESC LIMIT 1)) WHERE value=?)`, project, role, override.Worker).Scan(&allowed); err != nil || !allowed {
				return ErrInvalid
			}
		}
	}
	policy.Revision = change.Revision + 1
	data, err := json.Marshal(policy)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO project_execution VALUES(?,?) ON CONFLICT(project_id) DO UPDATE SET policy=excluded.policy`, project, string(data))
	return err
}

func loadExecution(ctx context.Context, tx *sql.Tx, project string) (ExecutionPolicy, error) {
	var policy ExecutionPolicy
	var data string
	err := tx.QueryRowContext(ctx, `SELECT policy FROM project_execution WHERE project_id=?`, project).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return ExecutionPolicy{Default: WorkerPreference{Mode: "auto"}, Roles: map[string]WorkerPreference{}, Concurrent: 8}, nil
	}
	if err != nil {
		return policy, err
	}
	err = json.Unmarshal([]byte(data), &policy)
	return policy, err
}

var ErrCapacity = errors.New("project worker concurrency limit reached")
var ErrBudget = errors.New("project worker start budget exhausted for the rolling 24 hours")

func checkExecution(ctx context.Context, tx *sql.Tx, project, role, worker string) error {
	return checkRoutedExecution(ctx, tx, project, role, worker, nil)
}

func checkRoutedExecution(ctx context.Context, tx *sql.Tx, project, role, worker string, revision *int64) error {
	policy, err := loadExecution(ctx, tx, project)
	if err != nil {
		return err
	}
	if revision != nil && policy.Revision != *revision {
		return ErrConflict
	}
	if preference := policy.ForRole(role); preference.Mode == "fixed" && worker != preference.Worker {
		return ErrConflict
	}
	var active, recent int
	err = tx.QueryRowContext(ctx, `SELECT count(*) FILTER(WHERE status IN ('accepted','running','unknown')),count(*) FILTER(WHERE started>=?) FROM project_worker_runs WHERE project_id=?`, time.Now().Add(-24*time.Hour).UnixMilli(), project).Scan(&active, &recent)
	if err != nil {
		return err
	}
	if policy.PerDay > 0 && recent >= policy.PerDay {
		return ErrBudget
	}
	if active >= policy.Concurrent {
		return ErrCapacity
	}
	return nil
}

func (store *Store) CheckExecution(ctx context.Context, owner session.PersonalDataOwner, project, role, worker string) error {
	if err := store.ProjectExists(ctx, owner, project, false); err != nil {
		return err
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	err = checkExecution(ctx, tx, project, role, worker)
	if errors.Is(err, ErrCapacity) {
		var running bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_worker_runs WHERE project_id=? AND ended=0)`, project).Scan(&running); err != nil {
			return err
		}
		if running {
			return nil
		}
	}
	return err
}
