package threadstore

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"
)

// deleteThreadScopedRowsTx removes only Redeven-owned product resources. Floret
// owns conversation, run, approval, projection, and todo lifecycle cleanup.
func deleteThreadScopedRowsTx(ctx context.Context, tx *sql.Tx, endpointID string, threadID string) error {
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	if endpointID == "" || threadID == "" {
		return fmt.Errorf("invalid thread scope")
	}
	steps := []struct {
		query string
		args  []any
	}{
		{`DELETE FROM ai_upload_staging_scopes WHERE endpoint_id = ? AND target_id = ?`, []any{endpointID, threadID}},
		{`DELETE FROM ai_flower_execution_authority WHERE thread_id = ?`, []any{threadID}},
	}
	for _, step := range steps {
		if _, err := tx.ExecContext(ctx, step.query, step.args...); err != nil {
			return fmt.Errorf("delete thread product rows: %w", err)
		}
	}
	return nil
}

func releaseOtherThreadUploadsTx(ctx context.Context, tx *sql.Tx, catalog, thread string) error {
	rows, err := tx.QueryContext(ctx, `SELECT endpoint_id, upload_id FROM ai_upload_refs WHERE target_id = ? AND ref_id = ? AND ref_kind = ? AND endpoint_id <> ?`, thread, thread, UploadRefKindThread, catalog)
	if err != nil {
		return err
	}
	defer rows.Close()
	partitions := map[string][]string{}
	for rows.Next() {
		var endpoint, upload string
		if err := rows.Scan(&endpoint, &upload); err != nil {
			return err
		}
		partitions[endpoint] = append(partitions[endpoint], upload)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for endpoint, ids := range partitions {
		if _, err := tx.ExecContext(ctx, `DELETE FROM ai_upload_refs WHERE endpoint_id = ? AND target_id = ? AND ref_id = ? AND ref_kind = ?`, endpoint, thread, thread, UploadRefKindThread); err != nil {
			return err
		}
		if _, err := collectUnreferencedUploadsTx(ctx, tx, endpoint, ids, time.Now().UnixMilli()); err != nil {
			return err
		}
	}
	return nil
}
