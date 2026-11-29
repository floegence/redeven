package threadstore

import (
	"context"
	"database/sql"
	"errors"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

type ScopeInventoryRow struct {
	EndpointID        string `json:"endpoint_id"`
	NamespacePublicID string `json:"namespace_public_id"`
	Settings          int    `json:"settings"`
	RootCandidates    int    `json:"root_candidates"`
}

func InspectScopeInventory(ctx context.Context, path string) ([]ScopeInventoryRow, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	inventory := []ScopeInventoryRow{}
	spec := threadstoreSchemaSpec()
	validate := spec.ValidateExisting
	spec.ValidateExisting = func(tx *sql.Tx) error {
		if err := validate(tx); err != nil {
			return err
		}
		var version int
		if err := tx.QueryRowContext(ctx, `PRAGMA user_version`).Scan(&version); err != nil {
			return err
		}
		if version < 17 {
			return errors.New("scope inventory requires a verified Flower schema at version 17 or newer")
		}
		rows, err := tx.QueryContext(ctx, `SELECT endpoint_id, namespace_public_id, COUNT(*), SUM(parent_thread_id = '') FROM ai_thread_settings GROUP BY endpoint_id, namespace_public_id ORDER BY endpoint_id, namespace_public_id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var row ScopeInventoryRow
			if err := rows.Scan(&row.EndpointID, &row.NamespacePublicID, &row.Settings, &row.RootCandidates); err != nil {
				return err
			}
			inventory = append(inventory, row)
		}
		return rows.Err()
	}
	inspection, err := sqliteutil.Inspect(path, spec)
	if err != nil {
		return nil, err
	}
	if !inspection.Exists {
		return nil, errors.New("an initialized Flower settings store is required")
	}
	return inventory, nil
}
