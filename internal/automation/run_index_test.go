package automation

import (
	"database/sql"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestActiveRunsIndexMigratesWithoutChangingRunHistory(t *testing.T) {
	path := filepath.Join(t.TempDir(), "automation.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := legacy.Exec(`DROP INDEX IF EXISTS runs_active; PRAGMA user_version=8`); err != nil {
		t.Fatal(err)
	}
	states := []string{"completed", "running", "partial", "failed", "canceling", "canceled", "skipped", "pending"}
	bodies := make([]string, 0, len(states))
	for _, state := range states {
		body := `{"retained":"` + strings.Repeat("history ", 512) + `","status":"` + state + `","id":"` + state + `"}`
		bodies = append(bodies, body)
		if _, err := legacy.Exec(`INSERT INTO runs VALUES(?, 'workflow', 'user', 'env', ?, 'hash', ?)`, state, state, body); err != nil {
			t.Fatal(err)
		}
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	for attempt := range 2 {
		store, err = Open(path)
		if err != nil {
			t.Fatal(err)
		}
		func() {
			defer store.Close()
			var version int
			if err := store.db.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil || version != 9 {
				t.Fatalf("open %d: version %d, %v", attempt, version, err)
			}
			plan, err := store.db.Query("EXPLAIN QUERY PLAN " + activeRunsQuery)
			if err != nil {
				t.Fatal(err)
			}
			var operations []string
			for plan.Next() {
				var step, parent, unused int
				var detail string
				if err := plan.Scan(&step, &parent, &unused, &detail); err != nil {
					t.Fatal(err)
				}
				operations = append(operations, detail)
			}
			if err := plan.Err(); err != nil {
				t.Fatal(err)
			}
			if err := plan.Close(); err != nil {
				t.Fatal(err)
			}
			if len(operations) != 1 || !strings.Contains(operations[0], "SEARCH runs USING INDEX runs_active") {
				t.Fatalf("unexpected active poll plan: %v", operations)
			}
			for index, state := range states {
				var value string
				if err := store.db.QueryRow(`SELECT body FROM runs WHERE id=?`, state).Scan(&value); err != nil || value != bodies[index] {
					t.Fatalf("rewrote %s: %v", state, err)
				}
			}
			check := func(expected ...string) {
				t.Helper()
				items, err := store.ActiveRuns(t.Context())
				if err != nil {
					t.Fatal(err)
				}
				var ids []string
				for _, item := range items {
					if item.Owner != (Owner{User: "user", Environment: "env"}) {
						t.Fatal(item.Owner)
					}
					ids = append(ids, item.Run.ID)
				}
				if !slices.Equal(ids, expected) {
					t.Fatalf("ids %v, expected %v", ids, expected)
				}
			}
			check("running", "canceling", "pending")
			if _, err := store.db.Exec(`UPDATE runs SET body=json_set(body,'$.status','completed') WHERE id='running'`); err != nil {
				t.Fatal(err)
			}
			check("canceling", "pending")
			if _, err := store.db.Exec(`UPDATE runs SET body=? WHERE id='running'`, bodies[1]); err != nil {
				t.Fatal(err)
			}
			check("running", "canceling", "pending")
		}()
	}
}

func TestActiveRunIndexMigrationRejectsInvalidBodiesAtomically(t *testing.T) {
	path := filepath.Join(t.TempDir(), "invalid.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := legacy.Exec(`DROP INDEX runs_active; PRAGMA user_version=8; INSERT INTO runs VALUES('a','w','user','env','r','hash','invalid json')`); err != nil {
		t.Fatal(err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	if store, err := Open(path); err == nil {
		store.Close()
		t.Fatal("accepted invalid run JSON")
	}
	legacy, err = sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer legacy.Close()
	var version, indexes int
	var body string
	if err := legacy.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil {
		t.Fatal(err)
	}
	if err := legacy.QueryRow(`SELECT count(*) FROM sqlite_master WHERE name='runs_active'`).Scan(&indexes); err != nil {
		t.Fatal(err)
	}
	if err := legacy.QueryRow(`SELECT body FROM runs WHERE id='a'`).Scan(&body); err != nil {
		t.Fatal(err)
	}
	if version != 8 || indexes != 0 || body != "invalid json" {
		t.Fatalf("partial migration: version=%d indexes=%d body=%q", version, indexes, body)
	}
}
