package projects

import (
	"context"
	"database/sql"
	"encoding/json"
	"maps"
	"slices"
	"strings"
	"unicode"
)

var schema = func() map[string]string {
	current := maps.Clone(schemaV28)
	current["project_role_models"] = `CREATE TABLE project_role_models(project_id TEXT NOT NULL,role_id TEXT NOT NULL,chat TEXT NOT NULL,agent TEXT NOT NULL,model TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=0),PRIMARY KEY(project_id,role_id),FOREIGN KEY(project_id,role_id) REFERENCES project_team(project_id,role_id))`
	return current
}()

// Model choices are live role preferences. Only grants belong to immutable role versions.
type RoleModels struct {
	Chat     string `json:"chat_model_id"`
	Agent    string `json:"worker_agent_id"`
	Worker   string `json:"worker_model"`
	Revision int64  `json:"revision"`
}

func createRoleModels(tx *sql.Tx) error {
	if _, err := tx.Exec(schema["project_role_models"]); err != nil {
		return err
	}
	rows, err := tx.Query(`SELECT e.project_id,e.role_id,e.worker_agents,COALESCE(p.policy,'{}') FROM project_role_extensions e LEFT JOIN project_execution p ON e.project_id=p.project_id WHERE e.version=(SELECT max(version) FROM project_role_extensions x WHERE x.project_id=e.project_id AND x.role_id=e.role_id)`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var project, role, raw, data string
		if err := rows.Scan(&project, &role, &raw, &data); err != nil {
			return err
		}
		var grants []string
		var p ExecutionPolicy
		if err := json.Unmarshal([]byte(raw), &grants); err != nil {
			return err
		}
		if err := json.Unmarshal([]byte(data), &p); err != nil {
			return err
		}
		// Preserve historical grants and defaults. Ambiguous choices need an explicit selection.
		pref := p.ForRole(role)
		agent := ""
		if pref.Mode == "fixed" {
			if slices.Contains(grants, pref.Worker) {
				agent = pref.Worker
			}
		} else if len(grants) == 1 {
			agent = grants[0]
		}
		if _, err := tx.Exec(`INSERT INTO project_role_models VALUES(?,?,'',?,?,0)`, project, role, agent, p.WorkerModels[agent]); err != nil {
			return err
		}
	}
	return rows.Err()
}

func (p ExecutionPolicy) RoleRevision(role string) int64 {
	return max(p.Revision, p.bindings[role].Revision)
}

func (p ExecutionPolicy) ChatModel(role, initial string) string {
	if model := p.bindings[role].Chat; model != "" {
		return model
	}
	return initial
}

func (p ExecutionPolicy) WorkerModel(role, agent, chat string) string {
	b := p.bindings[role]
	if b.Agent != agent {
		return ""
	}
	if b.Worker != "" || agent != NativeWorker {
		return b.Worker
	}
	return chat
}

func validRoleChat(id string) bool {
	return id == "" || len(id) <= 512 && strings.TrimSpace(id) == id && strings.IndexFunc(id, unicode.IsControl) < 0 && (ValidWorkerModel(NativeWorker, id) || strings.HasPrefix(id, "desktop:") && len(id) > len("desktop:"))
}

func saveRoleModels(ctx context.Context, tx *sql.Tx, project, role string, grants []string, change Change) error {
	policy, err := loadExecution(ctx, tx, project)
	if err != nil {
		return err
	}
	previous, exists := policy.bindings[role]
	next := previous
	if grants != nil && len(grants) <= 1 {
		agent := ""
		if len(grants) == 1 {
			agent = grants[0]
		}
		if agent != "" && policy.Default.Mode == "fixed" && policy.Default.Worker != agent {
			return ErrConflict
		}
		if agent != previous.Agent {
			next.Agent = agent
			next.Worker = ""
		}
	}
	if m := change.Models; m != nil {
		if m.Agent != "" && m.Agent != next.Agent {
			// A migrated role may still have multiple historical grants. Restrict its
			// first explicit selection to that ceiling. New grants require a role edit.
			if grants != nil || previous.Agent != "" || !slices.Contains(DevelopmentWorkers(), m.Agent) || policy.Default.Mode == "fixed" && policy.Default.Worker != m.Agent {
				return ErrInvalid
			}
			var allowed bool
			if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM json_each((SELECT worker_agents FROM project_role_extensions WHERE project_id=? AND role_id=? ORDER BY version DESC LIMIT 1)) WHERE value=?)`, project, role, m.Agent).Scan(&allowed); err != nil {
				return err
			}
			if !allowed {
				return ErrInvalid
			}
			next.Agent = m.Agent
		}
		if !validRoleChat(m.Chat) || m.Worker != "" && !ValidWorkerModel(next.Agent, m.Worker) {
			return ErrInvalid
		}
		if m.Revision != previous.Revision {
			return ErrConflict
		}
		next.Chat = m.Chat
		next.Worker = m.Worker
		// On the first chat selection, initialize an unconfigured built-in Worker once.
		if next.Agent == NativeWorker && next.Worker == "" && next.Chat != "" {
			next.Worker = previous.Chat
			if next.Worker == "" {
				next.Worker = next.Chat
			}
		}
	}
	if exists && next == previous {
		return nil
	}
	if next.Worker != "" && !ValidWorkerModel(next.Agent, next.Worker) {
		return ErrInvalid
	}
	next.Revision = change.Revision + 1
	_, err = tx.ExecContext(ctx, `INSERT INTO project_role_models VALUES(?,?,?,?,?,?) ON CONFLICT(project_id,role_id) DO UPDATE SET chat=excluded.chat,agent=excluded.agent,model=excluded.model,revision=excluded.revision`, project, role, next.Chat, next.Agent, next.Worker, next.Revision)
	return err
}

func loadRoleModels(ctx context.Context, tx *sql.Tx, project string) (map[string]RoleModels, error) {
	rows, err := tx.QueryContext(ctx, `SELECT role_id,chat,agent,model,revision FROM project_role_models WHERE project_id=?`, project)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := map[string]RoleModels{}
	for rows.Next() {
		var role string
		var m RoleModels
		if err := rows.Scan(&role, &m.Chat, &m.Agent, &m.Worker, &m.Revision); err != nil {
			return nil, err
		}
		result[role] = m
	}
	return result, rows.Err()
}
