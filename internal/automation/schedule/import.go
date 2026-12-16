package schedule

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

func Layout() []string {
	return []string{layout[1], layout[2], layout[0], "CREATE INDEX timers_pending ON timer_receipts(plan_id) WHERE state='queued'", "CREATE INDEX workflow_plans ON timer_plans(owner,json_extract(body,'$.payload.workflow_id'))"}
}
func Shared(db *sql.DB) *Store { return &Store{db: db} }

// Import only runs inside the workflow migration. Legacy handoff and crash
// recovery operate on a private SQLite snapshot, never the source file.
func Import(tx *sql.Tx, path string, previous PreviousLedger) error {
	if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	dir, err := os.MkdirTemp(filepath.Dir(path), ".timer-import-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	ctx := context.Background()
	tmp := filepath.Join(dir, "source.sqlite")
	if err = sqliteutil.Backup(ctx, path, tmp, ledgerSpec(previous)); err != nil {
		return err
	}
	source, err := OpenWithPreviousLedger(tmp, previous)
	if err != nil {
		return err
	}
	defer source.Close()
	for _, table := range []string{"timer_plans", "timer_receipts"} {
		rows, err := source.db.Query("SELECT * FROM " + table + " ORDER BY rowid")
		if err != nil {
			return err
		}
		defer rows.Close()
		cols, err := rows.Columns()
		if err != nil {
			return err
		}
		args := make([]any, len(cols))
		dest := make([]any, len(cols))
		for i := range args {
			dest[i] = &args[i]
		}
		for rows.Next() {
			if err = rows.Scan(dest...); err != nil {
				return err
			}
			query := "INSERT INTO timer_plans VALUES(?,?,?,?)"
			if table == "timer_receipts" {
				query = "INSERT INTO timer_receipts VALUES(?,?,?,?,?,?,?,?,?)"
			}
			if _, err = tx.Exec(query, args...); err != nil {
				return err
			}
		}
		if err = rows.Err(); err != nil {
			return err
		}
	}
	return nil
}

// VisitReceipts validates the full migration history, not the public page.
func VisitReceipts(tx *sql.Tx, visit func(Claim) error) error {
	rows, err := tx.Query("SELECT " + claimFields + " FROM timer_receipts ORDER BY rowid")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		c, err := scanClaim(rows)
		if err != nil {
			return err
		}
		if !c.validSnapshot() {
			return ErrInvalid
		}
		if err = visit(c); err != nil {
			return err
		}
	}
	return rows.Err()
}
