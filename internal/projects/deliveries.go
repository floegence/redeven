package projects

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"slices"

	"github.com/floegence/redeven/internal/session"
)

var schemaV8 = func() map[string]string {
	current := maps.Clone(schemaV7)
	current["project_deliveries"] = `CREATE TABLE project_deliveries(item_id TEXT PRIMARY KEY NOT NULL REFERENCES project_work_items(id), origin TEXT UNIQUE NOT NULL REFERENCES project_threads(thread_id), workers TEXT NOT NULL CHECK(json_valid(workers) AND json_array_length(workers)>0), admission TEXT NOT NULL DEFAULT 'prepared' CHECK(admission IN ('prepared','unknown','admitted')))`
	return current
}()

func createDeliveries(tx *sql.Tx) error {
	_, err := tx.Exec(schema["project_deliveries"])
	return err
}

// A previous delivery approval covered a restricted adapter. Never infer
// permission to run the native CLI from the old version or Worker ID.
var schemaV22 = func() map[string]string {
	current := maps.Clone(schemaV21)
	current["project_native_deliveries"] = "CREATE TABLE project_native_deliveries(item_id TEXT PRIMARY KEY NOT NULL REFERENCES project_deliveries(item_id))"
	return current
}()

func createNativeDeliveries(tx *sql.Tx) error {
	if _, err := tx.Exec(schema["project_native_deliveries"]); err != nil {
		return err
	}
	now := nowUnixMilli()
	if _, err := tx.Exec("UPDATE project_development_grants SET revoked=? WHERE revoked=0 AND expires>?", now, now); err != nil {
		return err
	}
	_, err := tx.Exec("UPDATE project_delivery_scopes SET expires=? WHERE expires>?", now, now)
	return err
}

func authorizeNativeDelivery(ctx context.Context, tx *sql.Tx, item string) error {
	_, err := tx.ExecContext(ctx, "INSERT INTO project_native_deliveries(item_id) VALUES(?) ON CONFLICT DO NOTHING", item)
	return err
}

type Delivery struct {
	RoleModel   string         `json:"-"`
	WorkerModel string         `json:"worker_model,omitempty"`
	Development bool           `json:"-"`
	Scope       *DeliveryScope `json:"-"`
	Source      string         `json:"source_request_id,omitempty"`
	Repository  string         `json:"repository_id"`
	Goal        string         `json:"goal"`
	Criteria    string         `json:"acceptance_criteria"`
	Workers     []string       `json:"worker_agents"`
}

type deliveryKey struct{}

func WithDelivery(ctx context.Context, delivery Delivery) context.Context {
	return context.WithValue(ctx, deliveryKey{}, delivery)
}

func bindDelivery(ctx context.Context, tx *sql.Tx, owner session.PersonalDataOwner, project, role, thread string, version int64, delivery Delivery) error {
	if delivery.Repository == "" || len(delivery.Workers) == 0 {
		return ErrInvalid
	}
	var configured string
	if err := tx.QueryRowContext(ctx, `SELECT worker_agents FROM project_role_extensions WHERE project_id=? AND role_id=? AND version=? AND version=(SELECT MAX(version) FROM project_role_versions WHERE project_id=? AND id=?)`, project, role, version, project, role).Scan(&configured); err != nil {
		return ErrConflict
	}
	var allowed []string
	if json.Unmarshal([]byte(configured), &allowed) != nil {
		return ErrInvalid
	}
	for _, id := range delivery.Workers {
		if !slices.Contains(allowed, id) {
			return ErrInvalid
		}
	}
	if delivery.Development {
		job, err := checkDevelopment(ctx, tx, owner, delivery.Source, "")
		if err != nil || job.Project != project || job.Role != role || job.Grant.RoleVersion != version || job.Grant.Repository != delivery.Repository || job.Goal != delivery.Goal || delivery.Scope == nil || delivery.Scope.Reason != "unattended" || delivery.Scope.Baseline != job.Grant.Baseline || delivery.Scope.Version != job.Grant.Version || delivery.WorkerModel != job.Grant.WorkerModel || delivery.Scope.Worker != job.Grant.Worker || delivery.Scope.Expires != job.Deadline {
			return ErrConflict
		}
	} else if delivery.Scope != nil && delivery.Scope.Reason == "unattended" {
		return ErrInvalid
	}
	item, err := openWorkItem(ctx, tx, owner, project, role, thread, delivery.Repository, delivery.Goal, delivery.Criteria)
	if err != nil {
		return err
	}
	if delivery.Source != "" {
		if err := attachChannelRequest(ctx, tx, project, role, delivery.Source, item); err != nil {
			return err
		}
	}
	workers, err := json.Marshal(delivery.Workers)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO project_deliveries(item_id,origin,workers) VALUES(?,?,?)`, item, thread, string(workers))
	if err != nil {
		return err
	}
	if err := bindDeliveryScope(ctx, tx, project, role, item, delivery); err != nil {
		return err
	}
	return authorizeNativeDelivery(ctx, tx, item)
}

func (store *Store) DeliveryReceipt(ctx context.Context, owner session.PersonalDataOwner, project, request string, digest []byte) (WorkItem, error) {
	var thread string
	err := store.db.QueryRowContext(ctx, `SELECT d.origin FROM project_thread_intents t JOIN project_deliveries d ON d.origin=t.thread_id WHERE t.namespace=? AND t.environment=? AND t.actor=? AND t.project_id=? AND t.request=? AND t.digest=?`, owner.Namespace, owner.Environment, owner.User, project, request, digest).Scan(&thread)
	if errors.Is(err, sql.ErrNoRows) {
		return WorkItem{}, ErrMissing
	}
	if err != nil {
		return WorkItem{}, err
	}
	return scanItem(store.db.QueryRowContext(ctx, itemSelect+` AND i.id=(SELECT item_id FROM project_deliveries WHERE origin=?)`, owner.Namespace, owner.Environment, owner.User, project, thread))
}

func (store *Store) AdvanceDelivery(ctx context.Context, owner session.PersonalDataOwner, project, thread string, admitted bool) error {
	from, to := "prepared", "unknown"
	if admitted {
		from, to = "unknown", "admitted"
	}
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_deliveries SET admission=? WHERE origin=? AND admission=? AND EXISTS(SELECT 1 FROM project_work_items i JOIN projects p ON p.id=i.project_id JOIN project_team m ON m.project_id=p.id AND m.role_id=i.role_id WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.disabled=0 AND i.id=project_deliveries.item_id)`, to, thread, from, owner.Namespace, owner.Environment, owner.User, project))
}
