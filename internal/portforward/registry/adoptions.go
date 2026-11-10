package registry

import (
	"context"
	"database/sql"
)

func applyAdoptionsSchema(tx *sql.Tx) error {
	_, err := tx.Exec(`CREATE TABLE managed_web_service_adoptions (template_id TEXT PRIMARY KEY NOT NULL,occurred_at INTEGER NOT NULL CHECK(occurred_at>0));`)
	return err
}
func migrateRegistryV8ToV9(tx *sql.Tx) error {
	if err := verifyRegistryVersion(tx, 8); err != nil {
		return err
	}
	if err := applyAdoptionsSchema(tx); err != nil {
		return err
	}
	return verifyRegistryVersion(tx, 9)
}

// Successful source deployments are retained independently of service deletion.
// Capturing in the terminal-operation transaction closes the crash/uninstall gap.
func recordTemplateAdoption(tx *sql.Tx, op ManagedOperation) error {
	if op.State != "succeeded" || (op.Action != "install" && op.Action != "retry_install") {
		return nil
	}
	_, err := tx.Exec(`INSERT INTO managed_web_service_adoptions(template_id,occurred_at) SELECT s.template_id,? FROM managed_web_services s JOIN managed_web_service_template_sources t ON t.template_id=s.template_id WHERE s.service_id=? ON CONFLICT(template_id) DO NOTHING`, op.FinishedAtUnixMs, op.ServiceID)
	return err
}
func (r *Registry) CollectTemplateAdoptions(ctx context.Context, record func(context.Context, string, string, int64) error) error {
	rows, err := r.db.QueryContext(ctx, "SELECT template_id,occurred_at FROM managed_web_service_adoptions ORDER BY template_id")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var at int64
		if err := rows.Scan(&id, &at); err != nil {
			return err
		}
		if err := record(ctx, "template", id, at); err != nil {
			return err
		}
	}
	return rows.Err()
}
