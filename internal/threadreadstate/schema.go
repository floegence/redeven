package threadreadstate

import (
	"database/sql"
	"fmt"
	"slices"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

const (
	schemaKind           = "thread_read_state"
	currentSchemaVersion = 5
)

func schemaSpec() sqliteutil.Spec {
	return sqliteutil.Spec{
		Kind:             schemaKind,
		ValidateExisting: validateExisting,
		CurrentVersion:   currentSchemaVersion,
		Pragmas:          []string{`PRAGMA journal_mode=WAL;`, `PRAGMA busy_timeout=3000;`},
		Migrations: []sqliteutil.Migration{
			{FromVersion: 0, ToVersion: 1, Apply: migrateToV1},
			{FromVersion: 1, ToVersion: 2, Apply: migrateToV2},
			{FromVersion: 2, ToVersion: 3, Apply: migrateToV3},
			{FromVersion: 3, ToVersion: 4, Apply: migrateToV4},
			{FromVersion: 4, ToVersion: 5, Apply: migrateToV5},
		},
		Verify: verifySchema,
	}
}

func migrateToV5(tx *sql.Tx) error {
	if err := verifyReceiptKeys(tx, 4); err != nil {
		return err
	}
	var invalid bool
	if err := tx.QueryRow(`SELECT EXISTS (
  SELECT 1 FROM thread_read_state WHERE surface <> 'flower'
    OR trim(endpoint_id) = '' OR trim(scope_id) = '' OR trim(thread_id) = ''
    OR typeof(last_seen_activity_revision) <> 'integer' OR last_seen_activity_revision < 0
    OR typeof(updated_at_unix_ms) <> 'integer' OR updated_at_unix_ms < 0
) OR EXISTS (
  SELECT 1 FROM thread_read_state_retirements WHERE surface <> 'flower'
    OR trim(endpoint_id) = '' OR trim(thread_id) = ''
    OR typeof(retired_at_unix_ms) <> 'integer' OR retired_at_unix_ms < 0
)`).Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return fmt.Errorf("unrecognized read receipt authority")
	}
	_, err := tx.Exec(`DROP INDEX idx_thread_read_state_scope;
ALTER TABLE thread_read_state RENAME TO thread_read_state_v4;
` + createGlobalReceipts + `;
INSERT INTO thread_read_state
SELECT endpoint_id,surface,thread_id,MAX(last_seen_activity_revision),MAX(updated_at_unix_ms) FROM thread_read_state_v4 r
WHERE NOT EXISTS (SELECT 1 FROM thread_read_state_retirements t WHERE t.endpoint_id=r.endpoint_id AND t.surface=r.surface AND t.thread_id=r.thread_id)
GROUP BY endpoint_id,surface,thread_id;
DROP TABLE thread_read_state_v4;`)
	return err
}

const createGlobalReceipts = `CREATE TABLE thread_read_state (
  endpoint_id TEXT NOT NULL,
  surface TEXT NOT NULL CHECK(surface='flower'),
  thread_id TEXT NOT NULL,
  last_seen_activity_revision INTEGER NOT NULL CHECK(last_seen_activity_revision>=0),
  updated_at_unix_ms INTEGER NOT NULL CHECK(updated_at_unix_ms>=0),
  PRIMARY KEY(endpoint_id,surface,thread_id)
) STRICT, WITHOUT ROWID`

func verifyReceiptKeys(tx *sql.Tx, version int) error {
	var unexpected bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type IN ('trigger','view'))`).Scan(&unexpected); err != nil {
		return err
	}
	if unexpected {
		return fmt.Errorf("unexpected receipt schema objects")
	}
	for _, table := range []string{"thread_read_state", "thread_read_state_retirements"} {
		expected := "endpoint_id,surface,thread_id"
		if version == 4 && table == "thread_read_state" {
			expected = "endpoint_id,scope_id,surface,thread_id"
		}
		var key string
		if err := tx.QueryRow(`SELECT coalesce(group_concat(name,','),'') FROM (SELECT name FROM pragma_table_info(?) WHERE pk>0 ORDER BY pk)`, table).Scan(&key); err != nil {
			return err
		}
		if key != expected {
			return fmt.Errorf("unexpected primary key on %s: %s", table, key)
		}
	}
	return nil
}

func migrateToV4(tx *sql.Tx) error {
	_, err := tx.Exec(`
DROP INDEX idx_thread_read_state_scope;
ALTER TABLE thread_read_state RENAME TO thread_read_state_v3;
CREATE TABLE thread_read_state (
  endpoint_id TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  surface TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  last_seen_activity_revision INTEGER NOT NULL DEFAULT 0,
  updated_at_unix_ms INTEGER NOT NULL,
  PRIMARY KEY (endpoint_id, scope_id, surface, thread_id)
);
INSERT INTO thread_read_state (
  endpoint_id,
  scope_id,
  surface,
  thread_id,
  last_seen_activity_revision,
  updated_at_unix_ms
)
SELECT
  endpoint_id,
  scope_id,
  surface,
  thread_id,
  last_seen_activity_revision,
  updated_at_unix_ms
FROM thread_read_state_v3;
DROP TABLE thread_read_state_v3;
CREATE INDEX idx_thread_read_state_scope
  ON thread_read_state(endpoint_id, scope_id, surface, updated_at_unix_ms DESC, thread_id DESC);
`)
	return err
}

func migrateToV3(tx *sql.Tx) error {
	if _, err := tx.Exec(`
DELETE FROM thread_read_state
WHERE surface = 'codex';
DELETE FROM thread_read_state_retirements
WHERE surface = 'codex';
`); err != nil {
		return err
	}
	return nil
}

func migrateToV2(tx *sql.Tx) error {
	_, err := tx.Exec(`
CREATE TABLE thread_read_state_retirements (
  endpoint_id TEXT NOT NULL,
  surface TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  retired_at_unix_ms INTEGER NOT NULL,
  PRIMARY KEY (endpoint_id, surface, thread_id)
);
`)
	return err
}

func migrateToV1(tx *sql.Tx) error {
	_, err := tx.Exec(`
	CREATE TABLE thread_read_state (
  endpoint_id TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  surface TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  last_seen_activity_revision INTEGER NOT NULL DEFAULT 0,
  last_read_message_at_unix_ms INTEGER NOT NULL DEFAULT 0,
  last_seen_waiting_prompt_id TEXT NOT NULL DEFAULT '',
  last_read_updated_at_unix_s INTEGER NOT NULL DEFAULT 0,
  last_seen_activity_signature TEXT NOT NULL DEFAULT '',
  updated_at_unix_ms INTEGER NOT NULL,
  PRIMARY KEY (endpoint_id, scope_id, surface, thread_id)
);
	CREATE INDEX idx_thread_read_state_scope
  ON thread_read_state(endpoint_id, scope_id, surface, updated_at_unix_ms DESC, thread_id DESC);
`)
	return err
}

func verifySchema(tx *sql.Tx) error {
	if err := verifyReceiptKeys(tx, currentSchemaVersion); err != nil {
		return err
	}
	var definition string
	if err := tx.QueryRow(`SELECT sql FROM sqlite_schema WHERE type='table' AND name='thread_read_state'`).Scan(&definition); err != nil {
		return err
	}
	if definition != createGlobalReceipts {
		return fmt.Errorf("thread read state definition mismatch")
	}
	tables, err := sqliteutil.ListUserTablesTx(tx)
	if err != nil {
		return err
	}
	if !slices.Equal(tables, []string{"thread_read_state", "thread_read_state_retirements"}) {
		return fmt.Errorf("thread read state table set mismatch: got %v", tables)
	}
	expectedColumns := []string{
		"endpoint_id",
		"surface",
		"thread_id",
		"last_seen_activity_revision",
		"updated_at_unix_ms",
	}
	columns, err := sqliteutil.TableColumnNamesTx(tx, "thread_read_state")
	if err != nil {
		return err
	}
	if !slices.Equal(columns, expectedColumns) {
		return fmt.Errorf("thread read state column mismatch: got %v, want %v", columns, expectedColumns)
	}
	retirementColumns, err := sqliteutil.TableColumnNamesTx(tx, "thread_read_state_retirements")
	if err != nil {
		return err
	}
	if !slices.Equal(retirementColumns, []string{"endpoint_id", "surface", "thread_id", "retired_at_unix_ms"}) {
		return fmt.Errorf("thread read state retirement column mismatch: got %v", retirementColumns)
	}
	indexes, err := sqliteutil.ListUserIndexesTx(tx)
	if err != nil {
		return err
	}
	if len(indexes) != 0 {
		return fmt.Errorf("thread read state index mismatch: got %v", indexes)
	}
	return nil
}
