package projects

import (
	"context"
	"database/sql"
	"maps"
	"regexp"
	"strings"
)

var schemaV21 = func() map[string]string {
	current := maps.Clone(schemaV20)
	current["project_worker_models"] = `CREATE TABLE project_worker_models(item_id TEXT PRIMARY KEY NOT NULL REFERENCES project_work_items(id), model TEXT NOT NULL CHECK(length(model)>0))`
	return current
}()

func createWorkerModels(tx *sql.Tx) error {
	_, err := tx.Exec(schema["project_worker_models"])
	return err
}

const workerModelPath = `[A-Za-z0-9_][A-Za-z0-9_.:+@-]*(/[A-Za-z0-9_][A-Za-z0-9_.:+@-]*)*`

var (
	workerModelID = regexp.MustCompile("^" + workerModelPath + "$")
	claudeModelID = regexp.MustCompile("^" + workerModelPath + `(\[[A-Za-z0-9]+\])?$`)
)

// ValidWorkerModel checks syntax. The provider or CLI owns availability.
func ValidWorkerModel(worker, model string) bool {
	if worker == NativeWorker {
		// A desktop model is an opaque directory ID. The authenticated session
		// must still resolve it at execution, just like a provider/model pair.
		if strings.HasPrefix(model, "desktop:") {
			id, ok := strings.CutPrefix(model, "desktop:model_")
			return ok && len(model) <= 512 && !strings.Contains(id, "/") && workerModelID.MatchString(id)
		}
		provider, name, ok := strings.Cut(model, "/")
		return ok && provider != "" && name != "" && len(model) <= 512 && strings.TrimSpace(model) == model && !strings.ContainsAny(model, "\r\n\x00")
	}
	if len(model) > 256 {
		return false
	}
	// Claude Code accepts extended-context aliases and provider resource names.
	if worker == "claude_code" {
		return claudeModelID.MatchString(model)
	}
	if !workerModelID.MatchString(model) {
		return false
	}
	switch worker {
	case "codex", "antigravity":
		return true
	case "opencode", "pi":
		return strings.Contains(model, "/")
	}
	return false
}

func checkWorkerModel(ctx context.Context, tx *sql.Tx, project, role, worker, model, roleModel string) error {
	policy, err := loadExecution(ctx, tx, project)
	if err != nil {
		return err
	}
	if policy.bindings[role].Agent != worker || policy.WorkerModel(role, worker, roleModel) != model || worker == NativeWorker && !ValidWorkerModel(worker, model) {
		return ErrConflict
	}
	return nil
}

// A missing row on reviewed or previously started work pins the CLI default,
// including for work predating model selection.
func bindWorkerModel(ctx context.Context, tx *sql.Tx, project, role, item, worker, model, roleModel string) error {
	if err := checkWorkerModel(ctx, tx, project, role, worker, model, roleModel); err != nil {
		return err
	}
	if model == "" {
		return nil
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO project_worker_models(item_id,model) VALUES(?,?)`, item, model)
	return err
}

func reserveWorkerModel(ctx context.Context, tx *sql.Tx, w WorkerRun, queued bool) error {
	var reviewed bool
	var model string
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_delivery_scopes WHERE item_id=?), COALESCE((SELECT model FROM project_worker_models WHERE item_id=?),'')`, w.WorkItemID, w.WorkItemID).Scan(&reviewed, &model); err != nil {
		return err
	}
	// Older material attempts predate model pins. Bind their first continuation.
	if w.WorkerID == NativeWorker && model == "" && w.Predecessor != "" && !reviewed {
		_, err := tx.ExecContext(ctx, `INSERT INTO project_worker_models(item_id,model) VALUES(?,?)`, w.WorkItemID, w.WorkerModel)
		return err
	}
	if !reviewed && w.Predecessor == "" && queued {
		if w.WorkerModel == "" {
			return nil
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO project_worker_models(item_id,model) VALUES(?,?)`, w.WorkItemID, w.WorkerModel)
		return err
	}
	if !reviewed && w.Predecessor == "" {
		return bindWorkerModel(ctx, tx, w.ProjectID, w.RoleID, w.WorkItemID, w.WorkerID, w.WorkerModel, w.WorkerModel)
	}
	if w.WorkerModel != model {
		return ErrConflict
	}
	return nil
}
