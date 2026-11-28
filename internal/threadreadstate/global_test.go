package threadreadstate

import (
	"database/sql"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

func TestSharedWatermarkMigrationRejectsInvalidSourceUnchanged(t *testing.T) {
	for test, damage := range map[string]string{
		"unknown surface":    `INSERT INTO thread_read_state VALUES ('env','user','unknown','foreign',10,1)`,
		"invalid retirement": `INSERT INTO thread_read_state_retirements VALUES ('env','flower','retired',-1)`,
		"unexpected trigger": `CREATE TRIGGER rewrite_watermark AFTER DELETE ON thread_read_state BEGIN DELETE FROM thread_read_state_retirements; END`,
		"missing primary key": `DROP INDEX idx_thread_read_state_scope;
ALTER TABLE thread_read_state RENAME TO original;
CREATE TABLE thread_read_state AS SELECT * FROM original;
DROP TABLE original;
CREATE INDEX idx_thread_read_state_scope ON thread_read_state(endpoint_id,scope_id,surface,updated_at_unix_ms DESC,thread_id DESC)`,
	} {
		t.Run(test, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "source.sqlite")
			spec := schemaSpec()
			spec.CurrentVersion, spec.Migrations, spec.Verify = 4, spec.Migrations[:4], nil
			legacy, err := sqliteutil.Open(path, spec)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := legacy.Exec(`INSERT INTO thread_read_state VALUES ('env','user','flower','keep',9,2); ` + damage); err != nil {
				t.Fatal(err)
			}
			if err := legacy.Close(); err != nil {
				t.Fatal(err)
			}
			if current, err := Open(path); err == nil {
				current.Close()
				t.Fatal("invalid source accepted")
			}
			original, err := sql.Open("sqlite", "file:"+path+"?mode=ro")
			if err != nil {
				t.Fatal(err)
			}
			defer original.Close()
			var version, seen int
			if err := original.QueryRow(`SELECT user_version,last_seen_activity_revision FROM pragma_user_version, thread_read_state WHERE thread_id='keep' AND scope_id='user'`).Scan(&version, &seen); err != nil || version != 4 || seen != 9 {
				t.Fatalf("source version=%d watermark=%d: %v", version, seen, err)
			}
		})
	}
}

func TestListingDoesNotCreateReceipt(t *testing.T) {
	store := openTestStore(t)
	records, err := store.ReadFlower(t.Context(), "environment", []string{"thread"})
	if err != nil {
		t.Fatal(err)
	}
	var rows int
	if err := store.db.QueryRow(`SELECT COUNT(*) FROM thread_read_state`).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if records["thread"].LastSeenActivityRevision != 0 || rows != 0 {
		t.Fatalf("listing acknowledged unseen content: watermark=%d rows=%d", records["thread"].LastSeenActivityRevision, rows)
	}
}

func TestIndependentConnectionsConvergeWithoutRevivingRetiredThread(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "receipts.sqlite")
	var clients [2]*Store
	for index := range clients {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		defer store.Close()
		clients[index] = store
	}
	start := make(chan struct{})
	results := make(chan error, len(clients))
	for index, client := range clients {
		go func() {
			<-start
			for sequence := range 32 {
				revision := int64(sequence*2 + index + 1)
				row, _, err := client.AdvanceFlower(ctx, "env", "thread", FlowerSnapshot{ActivityRevision: revision})
				if err != nil {
					results <- err
					return
				}
				if row.LastSeenActivityRevision < revision {
					results <- errors.New("acknowledged revision regressed")
					return
				}
			}
			results <- nil
		}()
	}
	close(start)
	for range clients {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	for _, client := range clients {
		row, changed, err := client.AdvanceFlower(ctx, "env", "thread", FlowerSnapshot{ActivityRevision: 11})
		if err != nil || changed || row.LastSeenActivityRevision != 64 {
			t.Fatalf("stale ack: %+v changed=%t err=%v", row, changed, err)
		}
	}
	if err := clients[0].RetireFlowerThreadReadState(ctx, "env", "thread"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := clients[1].AdvanceFlower(ctx, "env", "thread", FlowerSnapshot{ActivityRevision: 65}); !errors.Is(err, ErrThreadRetired) {
		t.Fatalf("late receipt resurrected the thread: %v", err)
	}
}

func TestMigrateSharedWatermarks(t *testing.T) {
	path := filepath.Join(t.TempDir(), "receipts.sqlite")
	spec := schemaSpec()
	spec.CurrentVersion = 4
	spec.Migrations = spec.Migrations[:4]
	spec.Verify = nil
	legacy, err := sqliteutil.Open(path, spec)
	if err != nil {
		t.Fatal(err)
	}
	_, err = legacy.Exec(`INSERT INTO thread_read_state VALUES ('env','a','flower','same',12,10),('env','b','flower','same',7,20),('env','b','flower','deleted',21,20),('other','a','flower','same',3,2);
INSERT INTO thread_read_state_retirements VALUES('env','flower','deleted',25)`)
	if err := errors.Join(err, legacy.Close()); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		for env, want := range map[string]int64{"env": 12, "other": 3} {
			result, err := store.ReadFlower(t.Context(), env, []string{"same"})
			if err != nil || result["same"].LastSeenActivityRevision != want {
				t.Fatalf("%s: %+v %v", env, result, err)
			}
		}
		if _, _, err := store.AdvanceFlower(t.Context(), "env", "deleted", FlowerSnapshot{ActivityRevision: 25}); !errors.Is(err, ErrThreadRetired) {
			t.Fatalf("retired confirmation: %v", err)
		}
		var count int
		if err := store.db.QueryRow(`SELECT count(*) FROM thread_read_state`).Scan(&count); err != nil || count != 2 {
			t.Fatalf("receipt count %d: %v", count, err)
		}
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
	}
}
