package threadstore

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

func TestThreadWorkspaceMigrationPreservesHistoricalAdmission(t *testing.T) {
	path := filepath.Join(t.TempDir(), "history.sqlite")
	createReviewedVersionDatabaseForTest(t, path, 13)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	const frozen = `{"Model":"test/model","Options":{"permission_type":"approval_required"}}`
	_, err = db.Exec(`INSERT INTO ai_thread_settings(thread_id,endpoint_id,namespace_public_id,model_id,working_dir,settings_created_at_unix_ms,settings_updated_at_unix_ms) VALUES('thread','env','ns','test/model','/original/project',1,2);
INSERT INTO ai_flower_execution_authority(request_key,thread_id,turn_id,endpoint_id,user_public_id,permission_type,execution_config_json,created_at_unix_ms) VALUES('pending','thread','turn','env','user','approval_required',?,3)`, frozen)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	for range 2 {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		settings, err := store.GetThreadSettings(t.Context(), "env", "thread")
		if err != nil || settings.WorkingDir != "/original/project" || settings.WorkingDirBound || settings.WorkspaceReady || settings.SettingsUpdatedAtUnixMs != 2 {
			t.Fatalf("history changed: %+v %v", settings, err)
		}
		authority, err := store.GetExecutionAuthority(t.Context(), "pending")
		if err != nil || authority.ExecutionConfigJSON != frozen || authority.TurnID != "turn" {
			t.Fatalf("pending admission changed: %+v %v", authority, err)
		}
		store.Close()
	}
}

func TestThreadWorkspaceMigrationRollback(t *testing.T) {
	for _, edge := range []struct {
		version int
		column  string
	}{{13, "workspace_ready"}, {15, "working_dir_bound"}, {16, "interaction_at_unix_ms"}} {
		t.Run(fmt.Sprint(edge.version), func(t *testing.T) {
			testThreadWorkspaceMigrationRollback(t, edge.version, edge.column)
		})
	}
}

func testThreadWorkspaceMigrationRollback(t *testing.T, versionBefore int, addedColumn string) {
	for _, mode := range []string{"write_failure", "cancel", "panic"} {
		t.Run(mode, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "history.sqlite")
			createReviewedVersionDatabaseForTest(t, path, versionBefore)
			spec := threadstoreSchemaSpec()
			for i := range spec.Migrations {
				if spec.Migrations[i].FromVersion == versionBefore {
					apply := spec.Migrations[i].Apply
					spec.Migrations[i].Apply = func(tx *sql.Tx) error {
						if err := apply(tx); err != nil {
							return err
						}
						if mode == "panic" {
							panic("injected rollback")
						}
						if mode == "write_failure" {
							_, err := tx.Exec(`INSERT INTO ai_thread_settings(thread_id) VALUES(NULL)`)
							return err
						}
						return context.Canceled
					}
				}
			}
			func() {
				defer func() {
					if v := recover(); v != nil && mode != "panic" {
						t.Fatalf("unexpected panic: %v", v)
					}
				}()
				db, err := sqliteutil.Open(path, spec)
				if db != nil {
					db.Close()
				}
				if err == nil {
					t.Fatal("injected failure succeeded")
				}
			}()
			db, err := sql.Open("sqlite", path)
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			var version, columns int
			if err := db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
				t.Fatal(err)
			}
			if err := db.QueryRow("SELECT count(*) FROM pragma_table_info('ai_thread_settings') WHERE name=?", addedColumn).Scan(&columns); err != nil {
				t.Fatal(err)
			}
			if version != versionBefore || columns != 0 {
				t.Fatalf("partial migration: version=%d columns=%d", version, columns)
			}
			store, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			store.Close()
		})
	}
}

func TestWorkspaceModeRemovalPreservesBothAdmissionModes(t *testing.T) {
	path := filepath.Join(t.TempDir(), "history.sqlite")
	createReviewedVersionDatabaseForTest(t, path, 14)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	for _, mode := range []int{0, 1} {
		if _, err := db.Exec(`INSERT INTO ai_flower_execution_authority(request_key,thread_id,endpoint_id,user_public_id,permission_type,thread_workspace,created_at_unix_ms) VALUES(?, 'thread', 'env', 'user', 'approval_required', ?, 3)`, fmt.Sprint(mode), mode); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	for range 2 {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		for _, key := range []string{"0", "1"} {
			record, err := store.GetExecutionAuthority(t.Context(), key)
			if err != nil || record == nil || record.ThreadID != "thread" || record.CreatedAtUnixMs != 3 {
				t.Fatalf("admission changed: %+v %v", record, err)
			}
		}
		var obsolete int
		if err := store.db.QueryRow(`SELECT count(*) FROM pragma_table_info('ai_flower_execution_authority') WHERE name='thread_workspace'`).Scan(&obsolete); err != nil || obsolete != 0 {
			t.Fatalf("obsolete directory mode remains: %d %v", obsolete, err)
		}
		store.Close()
	}
}
