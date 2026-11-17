package pluginflower

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

// InstallationLifecycle is accepted only from the installed Host's durable
// audit exporter. It contains no caller-selected owner or restoration target.
// The platform remains authoritative for installation and data recovery.
type InstallationLifecycle struct {
	EventID, Installation, SourceInstallation, PlanHash, Operation, Outcome string
	DeleteData                                                              bool
	// RecoveryState is set only after the Host validates the exact original plan.
	RecoveryState string
}

// ApplyInstallationLifecycle atomically projects the upstream receipt onto
// product-owned conversations. Retrying audit export never exchanges data twice.
// Canonical deletion is intentionally deferred to the existing cleanup worker.
func (s *Store) ApplyInstallationLifecycle(ctx context.Context, event InstallationLifecycle) error {
	if event.EventID == "" || event.Installation == "" {
		return ErrInvalid
	}
	if event.Outcome == "not_committed" {
		return nil
	}
	if event.Outcome != "committed" && event.Outcome != "unknown" {
		return ErrInvalid
	}
	switch event.Operation {
	case "uninstalled", "installed", "retained_deleted", "retained_recovered":
	default:
		return ErrInvalid
	}
	if event.Operation == "retained_recovered" && (event.SourceInstallation == "" || event.SourceInstallation == event.Installation) {
		return ErrInvalid
	}
	if event.RecoveryState != "" && (event.Operation != "retained_recovered" || event.PlanHash == "" || event.Outcome != "committed" || event.RecoveryState != "applied") {
		return ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	raw, err := json.Marshal(event)
	if err != nil {
		return err
	}
	digest := Digest(raw)
	receipt, err := tx.ExecContext(ctx, `INSERT INTO installation_lifecycle_receipts(event_id,installation,source_installation,plan_hash,operation,outcome,payload_digest,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`, event.EventID, event.Installation, event.SourceInstallation, event.PlanHash, event.Operation, event.Outcome, digest, time.Now().UnixMilli())
	if err != nil {
		return err
	}
	count, err := receipt.RowsAffected()
	if err != nil {
		return err
	}
	if count == 0 {
		var prior string
		if err := tx.QueryRowContext(ctx, `SELECT payload_digest FROM installation_lifecycle_receipts WHERE event_id=?`, event.EventID).Scan(&prior); err != nil {
			return err
		}
		if prior != digest {
			return ErrConflict
		}
		return tx.Commit()
	}
	now := time.Now().UnixMilli()
	suspend := func(installation string) error {
		_, err := tx.ExecContext(ctx, `UPDATE bindings SET lifecycle='suspended',grants_json='{}',revision=revision+1,updated_at=? WHERE installation=? AND lifecycle IN ('active','suspended')`, now, installation)
		return err
	}
	if event.Operation == "retained_recovered" && event.PlanHash != "" {
		var target, source, state string
		err := tx.QueryRowContext(ctx, `SELECT installation,source_installation,state FROM installation_recovery_resolutions WHERE plan_hash=?`, event.PlanHash).Scan(&target, &source, &state)
		if err == nil {
			if target != event.Installation || source != event.SourceInstallation {
				return ErrConflict
			}
			if state == "applied" {
				return tx.Commit()
			}
		} else if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if event.Outcome == "committed" {
			if _, err := tx.ExecContext(ctx, `DELETE FROM installation_lifecycle_holds WHERE event_id IN (SELECT event_id FROM installation_lifecycle_receipts WHERE plan_hash=? AND installation=? AND source_installation=?)`, event.PlanHash, event.Installation, event.SourceInstallation); err != nil {
				return err
			}
		}
	}
	if event.Outcome == "unknown" {
		if _, err := tx.ExecContext(ctx, `INSERT INTO installation_lifecycle_holds(binding_id,event_id) SELECT id,? FROM bindings WHERE installation IN (?,?) AND lifecycle IN ('active','suspended') ON CONFLICT DO NOTHING`, event.EventID, event.Installation, event.SourceInstallation); err != nil {
			return err
		}
		// Uncertainty fences admission without guessing whether deletion or a data
		// exchange occurred. A later authoritative lifecycle receipt may restore it.
		if err := suspend(event.Installation); err != nil {
			return err
		}
		if event.SourceInstallation != "" {
			if err := suspend(event.SourceInstallation); err != nil {
				return err
			}
		}
		return tx.Commit()
	}
	// Installation readiness cannot prove an uncertain exchange. Only an exact
	// platform plan readback can remove its holds; unrelated uncertainty stays sealed.
	if event.Operation == "installed" || event.Operation == "retained_recovered" {
		var uncertain int
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM installation_lifecycle_holds h JOIN bindings b ON h.binding_id=b.id WHERE b.lifecycle IN ('active','suspended') AND b.installation IN (?,?)`, event.Installation, event.SourceInstallation).Scan(&uncertain); err != nil {
			return err
		}
		if uncertain > 0 {
			if event.RecoveryState != "" {
				return ErrConflict
			}
			if err := suspend(event.Installation); err != nil {
				return err
			}
			if event.SourceInstallation != "" {
				if err := suspend(event.SourceInstallation); err != nil {
					return err
				}
			}
			return tx.Commit()
		}
	}
	switch event.Operation {
	case "installed":
		// Same-instance reinstall is already verified by the platform. Prior grants
		// stay cleared; a new installation ID never inherits another one's history.
		_, err = tx.ExecContext(ctx, `UPDATE bindings SET lifecycle='active',grants_json='{}',revision=revision+1,updated_at=? WHERE installation=? AND lifecycle='suspended'`, now, event.Installation)
	case "uninstalled", "retained_deleted":
		if event.Operation == "retained_deleted" || event.DeleteData {
			_, err = tx.ExecContext(ctx, `UPDATE bindings SET lifecycle='deleting',grants_json='{}',revision=revision+1,updated_at=? WHERE installation=? AND lifecycle IN ('active','suspended')`, now, event.Installation)
			if err == nil {
				_, err = tx.ExecContext(ctx, `UPDATE conversations SET lifecycle='deleting',revision=revision+1,updated_at=? WHERE binding_id IN (SELECT id FROM bindings WHERE installation=? AND lifecycle='deleting') AND lifecycle NOT IN ('deleting','deleted')`, now, event.Installation)
			}
		} else {
			err = suspend(event.Installation)
		}
	case "retained_recovered":
		// The platform recovery contract exchanges the active and retained datasets.
		// Preserve both product datasets with that same exchange and no grant reuse.
		var deleting int
		if e := tx.QueryRowContext(ctx, `SELECT count(*) FROM bindings WHERE installation IN (?,?) AND lifecycle='deleting'`, event.Installation, event.SourceInstallation).Scan(&deleting); e != nil {
			return e
		}
		if deleting != 0 {
			return ErrConflict
		}
		temporary := "lifecycle:" + event.EventID
		var existing int
		if e := tx.QueryRowContext(ctx, `SELECT count(*) FROM bindings WHERE installation=?`, temporary).Scan(&existing); e != nil {
			return e
		}
		if existing != 0 {
			return errors.New("installation lifecycle temporary identity conflicts")
		}
		_, err = tx.ExecContext(ctx, `UPDATE bindings SET installation=? WHERE installation=? AND lifecycle<>'deleted'`, temporary, event.Installation)
		if err == nil {
			_, err = tx.ExecContext(ctx, `UPDATE bindings SET installation=?,lifecycle='active',grants_json='{}',revision=revision+1,updated_at=? WHERE installation=? AND lifecycle IN ('active','suspended')`, event.Installation, now, event.SourceInstallation)
		}
		if err == nil {
			_, err = tx.ExecContext(ctx, `UPDATE bindings SET installation=?,lifecycle='suspended',grants_json='{}',revision=revision+1,updated_at=? WHERE installation=? AND lifecycle IN ('active','suspended')`, event.SourceInstallation, now, temporary)
		}
	}
	if err != nil {
		return err
	}
	if event.Operation == "retained_recovered" && event.PlanHash != "" {
		state := event.RecoveryState
		if state == "" {
			state = "applied"
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO installation_recovery_resolutions(plan_hash,installation,source_installation,state) VALUES(?,?,?,?) ON CONFLICT(plan_hash) DO UPDATE SET state=excluded.state`, event.PlanHash, event.Installation, event.SourceInstallation, state); err != nil {
			return err
		}
	}
	return tx.Commit()
}
