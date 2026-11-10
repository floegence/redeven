package registry

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

func TestAdoptionMigrationFromV8PreservesRecordsAndRollsBack(t *testing.T) {
	for _, rollback := range []bool{false, true} {
		t.Run(map[bool]string{false: "commit", true: "rollback"}[rollback], func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "registry.sqlite")
			spec := registrySchemaSpec()
			spec.CurrentVersion = 8
			spec.MinimumVersion = 8
			spec.Migrations = nil
			spec.Initialize = func(tx *sql.Tx) error {
				if err := initializeRegistryV1(tx); err != nil {
					return err
				}
				if _, err := tx.Exec(addDefaultAppPath); err != nil {
					return err
				}
				if err := applyManagementSchema(tx); err != nil {
					return err
				}
				if err := applyTemplateSourcesSchema(tx); err != nil {
					return err
				}
				if err := applyTemplateVersionsSchema(tx); err != nil {
					return err
				}
				return applyTemplateBasesSchema(tx)
			}
			spec.Verify = func(tx *sql.Tx) error { return verifyRegistryVersion(tx, 8) }
			db, err := sqliteutil.Open(path, spec)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec(`INSERT INTO port_forwards(forward_id,target_url,created_at_unix_ms,updated_at_unix_ms,last_opened_at_unix_ms) VALUES('retained','http://127.0.0.1:3080',1,1,0)`); err != nil {
				t.Fatal(err)
			}
			db.Close()
			upgrade := registrySchemaSpec()
			if rollback {
				upgrade.Migrations[7].Apply = func(tx *sql.Tx) error {
					if err := migrateRegistryV8ToV9(tx); err != nil {
						return err
					}
					return errors.New("injected adoption migration failure")
				}
			}
			db, err = sqliteutil.Open(path, upgrade)
			if rollback {
				if err == nil {
					db.Close()
					t.Fatal("failed migration committed")
				}
				db, err = sql.Open("sqlite", path)
			}
			if err != nil {
				t.Fatal(err)
			}
			var version int
			if err = db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
				t.Fatal(err)
			}
			want := 9
			if rollback {
				want = 8
			}
			if version != want {
				t.Fatal(version, want)
			}
			var target string
			if err = db.QueryRow("SELECT target_url FROM port_forwards WHERE forward_id='retained'").Scan(&target); err != nil || target != "http://127.0.0.1:3080" {
				t.Fatal(target, err)
			}
			tx, err := db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			if err = verifyRegistryVersion(tx, want); err != nil {
				t.Fatal(err)
			}
			tx.Rollback()
			db.Close()
			reopened, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer reopened.Close()
			count := 0
			if err = reopened.CollectTemplateAdoptions(t.Context(), func(_ context.Context, _, _ string, _ int64) error { count++; return nil }); err != nil || count != 0 {
				t.Fatal("migration invented historical statistics", err, count)
			}
		})
	}
}
