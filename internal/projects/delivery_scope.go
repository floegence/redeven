package projects

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"maps"
	"strings"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/session"
)

var schemaV14 = func() map[string]string {
	current := maps.Clone(schemaV13)
	current["project_delivery_scopes"] = `CREATE TABLE project_delivery_scopes(item_id TEXT PRIMARY KEY NOT NULL REFERENCES project_deliveries(item_id), source_thread TEXT NOT NULL REFERENCES project_threads(thread_id), baseline TEXT NOT NULL, worker TEXT NOT NULL, version TEXT NOT NULL, reason TEXT NOT NULL, expires INTEGER NOT NULL)`
	current["project_delivery_evidence"] = `CREATE TABLE project_delivery_evidence(run_id TEXT PRIMARY KEY NOT NULL REFERENCES project_work_attempts(run_id), patch TEXT NOT NULL, digest TEXT NOT NULL, command TEXT NOT NULL, output TEXT NOT NULL, exit_code INTEGER NOT NULL)`
	return current
}()

func createDeliveryScopes(tx *sql.Tx) error {
	for _, name := range []string{"project_delivery_scopes", "project_delivery_evidence"} {
		if _, err := tx.Exec(schema[name]); err != nil {
			return err
		}
	}
	return nil
}

type DeliveryScope struct {
	SourceThread string `json:"source_thread"`
	Baseline     string `json:"baseline"`
	Worker       string `json:"worker"`
	Version      string `json:"version"`
	Reason       string `json:"reason"`
	Expires      int64  `json:"expires_at_ms"`
}

type DeliveryEvidence struct {
	EditID         string `json:"edit_id,omitempty"`
	ReturnedPatch  string `json:"returned_patch,omitempty"`
	ReturnedDigest string `json:"returned_sha256,omitempty"`
	Application    string `json:"application,omitempty"`
	RunID          string `json:"work_id"`
	Patch          string `json:"patch"`
	Digest         string `json:"digest"`
	Command        string `json:"command"`
	Output         string `json:"output"`
	ExitCode       int    `json:"exit_code"`
}

func bindDeliveryScope(ctx context.Context, tx *sql.Tx, project, role, item string, delivery Delivery) error {
	scope := delivery.Scope
	if scope == nil {
		return nil
	}
	if len(delivery.Workers) != 1 || delivery.Workers[0] != scope.Worker || scope.Version == "" || scope.Expires <= nowUnixMilli() || (len(scope.Baseline) != 40 && len(scope.Baseline) != 64) {
		return ErrInvalid
	}
	if _, err := hex.DecodeString(scope.Baseline); err != nil {
		return ErrInvalid
	}
	if err := bindWorkerModel(ctx, tx, project, role, item, scope.Worker, delivery.WorkerModel, delivery.RoleModel); err != nil {
		return err
	}
	if delivery.Source != "" {
		return workerChanged(tx.ExecContext(ctx, `INSERT INTO project_delivery_scopes SELECT d.item_id,d.origin,?,?,?,?,? FROM project_deliveries d JOIN project_channel_requests q ON q.item_id=d.item_id WHERE d.item_id=? AND q.id=?`, scope.Baseline, scope.Worker, scope.Version, scope.Reason, scope.Expires, item, delivery.Source))
	}
	return workerChanged(tx.ExecContext(ctx, `INSERT INTO project_delivery_scopes SELECT ?,thread_id,?,?,?,?,? FROM project_threads WHERE project_id=? AND thread_id=? AND NOT EXISTS(SELECT 1 FROM project_work_threads WHERE thread_id=?)`, item, scope.Baseline, scope.Worker, scope.Version, scope.Reason, scope.Expires, project, scope.SourceThread, scope.SourceThread))
}

func (store *Store) RecordDeliveryEvidence(ctx context.Context, evidence DeliveryEvidence) error {
	if len(evidence.Patch) > 1<<20 || !utf8.ValidString(evidence.Patch) || len(evidence.Output) > 16384 || len(evidence.Command) > 8192 || evidence.ExitCode == 0 && (strings.TrimSpace(evidence.Command) == "" || strings.TrimSpace(evidence.Patch) == "") {
		return ErrInvalid
	}
	digest := sha256.Sum256([]byte(evidence.Patch))
	return workerChanged(store.db.ExecContext(ctx, `INSERT INTO project_delivery_evidence SELECT a.run_id,?,?,?,?,? FROM project_work_attempts a JOIN project_worker_runs w ON w.id=a.run_id JOIN project_delivery_scopes s ON s.item_id=a.item_id WHERE w.id=? AND w.status='running'`, evidence.Patch, hex.EncodeToString(digest[:]), evidence.Command, evidence.Output, evidence.ExitCode, evidence.RunID))
}

func (store *Store) DeliveryEvidence(ctx context.Context, owner session.PersonalDataOwner, project, item string) (DeliveryEvidence, error) {
	var evidence DeliveryEvidence
	err := store.db.QueryRowContext(ctx, `SELECT e.run_id,e.patch,e.digest,e.command,e.output,e.exit_code,COALESCE(receipt.status,''),COALESCE(h.edit_id,''),COALESCE(h.patch,''),COALESCE(h.digest,'') FROM project_work_items i JOIN projects p ON p.id=i.project_id JOIN project_delivery_evidence e ON e.run_id=(SELECT run_id FROM project_work_attempts WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1) LEFT JOIN project_patch_receipts receipt ON receipt.run_id=e.run_id LEFT JOIN project_handoffs h ON h.run_id=e.run_id WHERE `+owned+` AND p.id=? AND i.id=?`, owner.Namespace, owner.Environment, owner.User, project, item).Scan(&evidence.RunID, &evidence.Patch, &evidence.Digest, &evidence.Command, &evidence.Output, &evidence.ExitCode, &evidence.Application, &evidence.EditID, &evidence.ReturnedPatch, &evidence.ReturnedDigest)
	if err == sql.ErrNoRows {
		return evidence, ErrMissing
	}
	return evidence, err
}

func (store *Store) ClaimPatch(ctx context.Context, owner session.PersonalDataOwner, project, item, run, digest, baseline, repo, path string) error {
	return workerChanged(store.db.ExecContext(ctx, `INSERT INTO project_patch_receipts SELECT e.run_id,'unknown',? FROM project_work_items i JOIN projects p ON p.id=i.project_id JOIN project_delivery_scopes s ON s.item_id=i.id JOIN project_delivery_evidence e ON e.run_id=i.accepted_run JOIN project_repositories r ON r.id=i.repository_id AND r.project_id=p.id WHERE `+owned+` AND p.id=? AND p.archived=0 AND i.id=? AND i.accepted_thread IS NOT NULL AND e.run_id=? AND e.digest=? AND e.exit_code=0 AND s.baseline=? AND r.id=? AND r.path=? ON CONFLICT DO NOTHING`, nowUnixMilli(), owner.Namespace, owner.Environment, owner.User, project, item, run, digest, baseline, repo, path))
}

func (store *Store) PatchApplied(ctx context.Context, run string) error {
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_patch_receipts SET status='applied' WHERE run_id=? AND status='unknown'`, run))
}
