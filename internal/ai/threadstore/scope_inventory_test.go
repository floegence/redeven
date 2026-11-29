package threadstore

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestScopeInventoryKeepsNamespacesAndRootCountsDistinct(t *testing.T) {
	path := filepath.Join(t.TempDir(), "threads.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.db.Exec(`INSERT INTO ai_thread_settings(thread_id,parent_thread_id,endpoint_id,namespace_public_id,settings_created_at_unix_ms,settings_updated_at_unix_ms) VALUES ('local','','env_local','ns_local',1,1),('child','local','env_local','ns_local',2,2),('team','','other','team',3,3),('retired','','other','retired',4,4)`)
	if closeErr := store.Close(); err != nil || closeErr != nil {
		t.Fatalf("create fixture: %v, close: %v", err, closeErr)
	}
	want := []ScopeInventoryRow{{"env_local", "ns_local", 2, 1}, {"other", "retired", 1, 1}, {"other", "team", 1, 1}}
	for range 2 {
		got, err := InspectScopeInventory(t.Context(), path)
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("inventory = %+v, error = %v", got, err)
		}
	}
}

func TestScopeInventoryRejectsUnavailableStore(t *testing.T) {
	for _, scenario := range []string{"missing", "empty file", "future", "older", "wrong kind", "drift", "cancelled"} {
		t.Run(scenario, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "threads.sqlite")
			ctx := t.Context()
			switch scenario {
			case "missing":
			case "empty file":
				if err := os.WriteFile(path, nil, 0600); err != nil {
					t.Fatal(err)
				}
			case "cancelled":
				var cancel context.CancelFunc
				ctx, cancel = context.WithCancel(ctx)
				cancel()
			default:
				createReviewedVersionDatabaseForTest(t, path, 16)
				statements := map[string]string{"future": "PRAGMA user_version=9999", "wrong kind": "UPDATE __redeven_db_meta SET db_kind='other'", "drift": "ALTER TABLE ai_thread_settings ADD COLUMN unexpected TEXT"}
				if statement := statements[scenario]; statement != "" {
					db, err := sql.Open("sqlite", path)
					if err != nil {
						t.Fatal(err)
					}
					_, err = db.Exec(statement)
					if closeErr := db.Close(); err != nil || closeErr != nil {
						t.Fatalf("modify fixture: %v, close: %v", err, closeErr)
					}
				}
			}
			if rows, err := InspectScopeInventory(ctx, path); err == nil || rows != nil {
				t.Fatalf("unexpected result: %+v, %v", rows, err)
			}
			if scenario == "missing" {
				if _, err := os.Stat(path); !os.IsNotExist(err) {
					t.Fatalf("missing store was created: %v", err)
				}
			}
		})
	}
}
