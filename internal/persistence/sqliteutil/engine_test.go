package sqliteutil

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func TestOpen_CreatesFreshDatabaseAndMeta(t *testing.T) {
	t.Parallel()

	dbPath := filepath.Join(t.TempDir(), "toy.sqlite")
	db, err := Open(dbPath, toySpec("toy_a"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer func() { _ = db.Close() }()

	var version int
	if err := db.QueryRow(`PRAGMA user_version;`).Scan(&version); err != nil {
		t.Fatalf("PRAGMA user_version: %v", err)
	}
	if version != 1 {
		t.Fatalf("user_version=%d, want 1", version)
	}

	var metaKind string
	if err := db.QueryRow(`SELECT db_kind FROM __redeven_db_meta WHERE singleton = 1`).Scan(&metaKind); err != nil {
		t.Fatalf("read meta kind: %v", err)
	}
	if metaKind != "toy_a" {
		t.Fatalf("meta kind=%q, want %q", metaKind, "toy_a")
	}
}

func TestOpen_RejectsFutureVersion(t *testing.T) {
	t.Parallel()

	dbPath := filepath.Join(t.TempDir(), "future.sqlite")
	db, err := Open(dbPath, toySpec("toy_a"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("close db: %v", err)
	}

	raw, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	if _, err := raw.Exec(`PRAGMA user_version=2;`); err != nil {
		_ = raw.Close()
		t.Fatalf("set future version: %v", err)
	}
	if err := raw.Close(); err != nil {
		t.Fatalf("close raw: %v", err)
	}

	_, err = Open(dbPath, toySpec("toy_a"))
	if err == nil {
		t.Fatalf("Open succeeded, want future version error")
	}
	var tooNew *DatabaseTooNewError
	if !errors.As(err, &tooNew) {
		t.Fatalf("error=%v, want DatabaseTooNewError", err)
	}
}

func TestOpen_RejectsWrongDatabaseKind(t *testing.T) {
	t.Parallel()

	dbPath := filepath.Join(t.TempDir(), "wrong-kind.sqlite")
	db, err := Open(dbPath, toySpec("toy_a"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("close db: %v", err)
	}

	_, err = Open(dbPath, toySpec("toy_b"))
	if err == nil {
		t.Fatalf("Open succeeded, want wrong kind error")
	}
	var wrongKind *WrongDatabaseKindError
	if !errors.As(err, &wrongKind) {
		t.Fatalf("error=%v, want WrongDatabaseKindError", err)
	}
}

func TestOpenPreflightsOnlyNonEmptyExistingDatabase(t *testing.T) {
	t.Parallel()

	var validations atomic.Int32
	spec := toySpec("toy_a")
	spec.ValidateExisting = func(tx *sql.Tx) error {
		validations.Add(1)
		var kind string
		return tx.QueryRow(`SELECT db_kind FROM __redeven_db_meta WHERE singleton = 1`).Scan(&kind)
	}

	dir := t.TempDir()
	missingPath := filepath.Join(dir, "missing", "toy.sqlite")
	db, err := Open(missingPath, spec)
	if err != nil {
		t.Fatalf("Open missing: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	if got := validations.Load(); got != 0 {
		t.Fatalf("missing database validations=%d, want 0", got)
	}

	db, err = Open(missingPath, spec)
	if err != nil {
		t.Fatalf("Open existing: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	if got := validations.Load(); got != 1 {
		t.Fatalf("existing database validations=%d, want 1", got)
	}

	zeroPath := filepath.Join(dir, "zero.sqlite")
	if err := os.WriteFile(zeroPath, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	db, err = Open(zeroPath, spec)
	if err != nil {
		t.Fatalf("Open zero-length: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	if got := validations.Load(); got != 1 {
		t.Fatalf("zero-length database validations=%d, want 1", got)
	}
}

func TestOpenRunsExistingValidationBeforeWritablePragmas(t *testing.T) {
	t.Parallel()

	dbPath := filepath.Join(t.TempDir(), "toy.sqlite")
	db, err := Open(dbPath, toySpec("toy_a"))
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}

	rejected := errors.New("reject existing database")
	spec := toySpec("toy_a")
	spec.ValidateExisting = func(*sql.Tx) error { return rejected }
	spec.Pragmas = append([]string{`PRAGMA application_id=42;`}, spec.Pragmas...)
	if opened, err := Open(dbPath, spec); opened != nil || !errors.Is(err, rejected) {
		if opened != nil {
			_ = opened.Close()
		}
		t.Fatalf("Open result=(%v, %v), want preflight rejection", opened, err)
	}

	raw, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	var applicationID int
	if err := raw.QueryRow(`PRAGMA application_id`).Scan(&applicationID); err != nil {
		t.Fatal(err)
	}
	if applicationID != 0 {
		t.Fatalf("application_id=%d, want 0", applicationID)
	}
}

func TestOpen_AppliesLegacyKindMigrationAtomically(t *testing.T) {
	t.Parallel()

	dbPath := filepath.Join(t.TempDir(), "legacy-kind.sqlite")
	db, err := Open(dbPath, toySpec("toy_a"))
	if err != nil {
		t.Fatalf("Open legacy: %v", err)
	}
	if _, err := db.Exec(`INSERT INTO toy_data(id, name) VALUES(1, 'keep')`); err != nil {
		_ = db.Close()
		t.Fatalf("seed legacy data: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("close legacy: %v", err)
	}

	spec := toySpec("toy_b")
	spec.LegacyKindMigrations = []LegacyKindMigration{
		{
			FromKind:    "toy_a",
			FromVersion: 1,
			ToKind:      "toy_b",
			ToVersion:   1,
			Apply: func(tx *sql.Tx) error {
				if _, err := tx.Exec(`ALTER TABLE toy_data RENAME TO legacy_toy_data`); err != nil {
					return err
				}
				if _, err := tx.Exec(`CREATE TABLE toy_data(id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '')`); err != nil {
					return err
				}
				_, err := tx.Exec(`INSERT INTO toy_data(id, name) SELECT id, name FROM legacy_toy_data`)
				return err
			},
		},
	}

	db, err = Open(dbPath, spec)
	if err != nil {
		t.Fatalf("Open migrated: %v", err)
	}
	defer func() { _ = db.Close() }()

	var name string
	if err := db.QueryRow(`SELECT name FROM toy_data WHERE id = 1`).Scan(&name); err != nil {
		t.Fatalf("read migrated data: %v", err)
	}
	if name != "keep" {
		t.Fatalf("migrated name=%q, want keep", name)
	}
	var kind string
	if err := db.QueryRow(`SELECT db_kind FROM __redeven_db_meta WHERE singleton = 1`).Scan(&kind); err != nil {
		t.Fatalf("read migrated kind: %v", err)
	}
	if kind != "toy_b" {
		t.Fatalf("migrated kind=%q, want toy_b", kind)
	}
}

func TestOpenContinuesVersionChainAfterLegacyKindMigration(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "legacy-then-version.sqlite")
	db, err := Open(dbPath, toySpec("toy_a"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO toy_data(id, name) VALUES(1, 'keep')`); err != nil {
		_ = db.Close()
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}

	spec := Spec{
		Kind:           "toy_b",
		CurrentVersion: 2,
		Pragmas:        []string{`PRAGMA busy_timeout=3000;`},
		Migrations: []Migration{
			{FromVersion: 0, ToVersion: 1, Apply: func(tx *sql.Tx) error {
				_, err := tx.Exec(`CREATE TABLE toy_data(id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '')`)
				return err
			}},
			{FromVersion: 1, ToVersion: 2, Apply: func(tx *sql.Tx) error {
				_, err := tx.Exec(`ALTER TABLE toy_data ADD COLUMN note TEXT NOT NULL DEFAULT ''`)
				return err
			}},
		},
		LegacyKindMigrations: []LegacyKindMigration{{
			FromKind: "toy_a", FromVersion: 1, ToKind: "toy_b", ToVersion: 1,
			Apply: func(*sql.Tx) error { return nil },
		}},
		Verify: func(tx *sql.Tx) error {
			columns, err := TableColumnNamesTx(tx, "toy_data")
			if err != nil {
				return err
			}
			if len(columns) != 3 || columns[2] != "note" {
				return fmt.Errorf("unexpected toy_data columns %v", columns)
			}
			return nil
		},
	}
	db, err = Open(dbPath, spec)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name, note string
	if err := db.QueryRow(`SELECT name, note FROM toy_data WHERE id = 1`).Scan(&name, &note); err != nil {
		t.Fatal(err)
	}
	if name != "keep" || note != "" {
		t.Fatalf("migrated row = name %q note %q", name, note)
	}
}

func TestOpen_RollsBackFailedLegacyKindMigration(t *testing.T) {
	t.Parallel()

	dbPath := filepath.Join(t.TempDir(), "legacy-kind-failure.sqlite")
	db, err := Open(dbPath, toySpec("toy_a"))
	if err != nil {
		t.Fatalf("Open legacy: %v", err)
	}
	if _, err := db.Exec(`INSERT INTO toy_data(id, name) VALUES(1, 'keep')`); err != nil {
		_ = db.Close()
		t.Fatalf("seed legacy data: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("close legacy: %v", err)
	}

	spec := toySpec("toy_b")
	spec.LegacyKindMigrations = []LegacyKindMigration{{
		FromKind:    "toy_a",
		FromVersion: 1,
		ToKind:      "toy_b",
		ToVersion:   1,
		Apply: func(tx *sql.Tx) error {
			if _, err := tx.Exec(`ALTER TABLE toy_data RENAME TO legacy_toy_data`); err != nil {
				return err
			}
			return errors.New("deliberate migration failure")
		},
	}}
	if _, err := Open(dbPath, spec); err == nil {
		t.Fatal("Open succeeded, want failed legacy migration")
	}

	raw, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("reopen raw database: %v", err)
	}
	defer func() { _ = raw.Close() }()
	var kind string
	if err := raw.QueryRow(`SELECT db_kind FROM __redeven_db_meta WHERE singleton = 1`).Scan(&kind); err != nil {
		t.Fatalf("read rolled-back kind: %v", err)
	}
	if kind != "toy_a" {
		t.Fatalf("rolled-back kind=%q, want toy_a", kind)
	}
	var name string
	if err := raw.QueryRow(`SELECT name FROM toy_data WHERE id = 1`).Scan(&name); err != nil {
		t.Fatalf("read rolled-back data: %v", err)
	}
	if name != "keep" {
		t.Fatalf("rolled-back name=%q, want keep", name)
	}
	var staged int
	if err := raw.QueryRow(`SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND name = 'legacy_toy_data'`).Scan(&staged); err != nil {
		t.Fatalf("check staged table: %v", err)
	}
	if staged != 0 {
		t.Fatalf("staged table count=%d, want 0", staged)
	}
}

func TestOpen_RejectsInvalidMigrationChain(t *testing.T) {
	t.Parallel()

	dbPath := filepath.Join(t.TempDir(), "invalid.sqlite")
	_, err := Open(dbPath, Spec{
		Kind:           "broken",
		CurrentVersion: 2,
		Pragmas:        []string{`PRAGMA journal_mode=WAL;`, `PRAGMA busy_timeout=3000;`},
		Migrations: []Migration{
			{FromVersion: 0, ToVersion: 1, Apply: func(tx *sql.Tx) error {
				_, err := tx.Exec(`CREATE TABLE toy_data(id INTEGER PRIMARY KEY)`)
				return err
			}},
		},
	})
	if err == nil {
		t.Fatalf("Open succeeded, want invalid migration chain error")
	}
	var invalid *InvalidMigrationChainError
	if !errors.As(err, &invalid) {
		t.Fatalf("error=%v, want InvalidMigrationChainError", err)
	}
}

func TestOpen_RejectsUnversionedNonEmptyDatabaseWithoutClaimingIt(t *testing.T) {
	t.Parallel()

	dbPath := filepath.Join(t.TempDir(), "unversioned.sqlite")
	raw, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := raw.Exec(`CREATE TABLE user_data(id INTEGER PRIMARY KEY)`); err != nil {
		_ = raw.Close()
		t.Fatal(err)
	}
	if err := raw.Close(); err != nil {
		t.Fatal(err)
	}

	if _, err := Open(dbPath, toySpec("toy_a")); err == nil {
		t.Fatal("Open succeeded, want unversioned non-empty database error")
	}
	raw, err = sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	var metaTables int
	if err := raw.QueryRow(`SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND name = '__redeven_db_meta'`).Scan(&metaTables); err != nil {
		t.Fatal(err)
	}
	if metaTables != 0 {
		t.Fatalf("metadata table count = %d, want 0", metaTables)
	}
}

func TestOpen_RejectsMalformedMetadataTable(t *testing.T) {
	t.Parallel()

	dbPath := filepath.Join(t.TempDir(), "malformed-meta.sqlite")
	raw, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := raw.Exec(`
CREATE TABLE __redeven_db_meta(singleton INTEGER PRIMARY KEY, db_kind TEXT NOT NULL);
INSERT INTO __redeven_db_meta(singleton, db_kind) VALUES(1, 'toy_a');
CREATE TABLE toy_data(id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '');
PRAGMA user_version=1;
`); err != nil {
		_ = raw.Close()
		t.Fatal(err)
	}
	if err := raw.Close(); err != nil {
		t.Fatal(err)
	}

	if _, err := Open(dbPath, toySpec("toy_a")); err == nil {
		t.Fatal("Open succeeded, want malformed metadata error")
	}
}

func TestOpenSerializesConcurrentMigrationVersionReads(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "concurrent.sqlite")
	started := make(chan struct{})
	release := make(chan struct{})
	var applyCount atomic.Int32
	spec := Spec{
		Kind:           "concurrent",
		CurrentVersion: 1,
		Pragmas:        []string{`PRAGMA busy_timeout=3000;`},
		Migrations: []Migration{{FromVersion: 0, ToVersion: 1, Apply: func(tx *sql.Tx) error {
			if applyCount.Add(1) == 1 {
				close(started)
				<-release
			}
			_, err := tx.Exec(`CREATE TABLE concurrent_data(id INTEGER PRIMARY KEY)`)
			return err
		}}},
		Verify: func(tx *sql.Tx) error {
			exists, err := TableExistsTx(tx, "concurrent_data")
			if err != nil {
				return err
			}
			if !exists {
				return errors.New("missing concurrent_data")
			}
			return nil
		},
	}

	results := make(chan error, 2)
	go func() {
		db, err := Open(dbPath, spec)
		if db != nil {
			_ = db.Close()
		}
		results <- err
	}()
	<-started
	go func() {
		db, err := Open(dbPath, spec)
		if db != nil {
			_ = db.Close()
		}
		results <- err
	}()
	time.Sleep(50 * time.Millisecond)
	close(release)
	for range 2 {
		if err := <-results; err != nil {
			t.Fatalf("concurrent Open: %v", err)
		}
	}
	if got := applyCount.Load(); got != 1 {
		t.Fatalf("migration apply count = %d, want 1", got)
	}
}

func TestOpenUsesCurrentInitializerAndRejectsVersionsBelowMinimum(t *testing.T) {
	t.Parallel()

	var initializeCount atomic.Int32
	spec := Spec{
		Kind:           "minimum_v2",
		CurrentVersion: 3,
		MinimumVersion: 2,
		Initialize: func(tx *sql.Tx) error {
			initializeCount.Add(1)
			_, err := tx.Exec(`CREATE TABLE current_data(id INTEGER PRIMARY KEY, current_value TEXT NOT NULL DEFAULT '')`)
			return err
		},
		Migrations: []Migration{{FromVersion: 2, ToVersion: 3, Apply: func(tx *sql.Tx) error {
			_, err := tx.Exec(`ALTER TABLE current_data ADD COLUMN current_value TEXT NOT NULL DEFAULT ''`)
			return err
		}}},
		Verify: func(tx *sql.Tx) error {
			var count int
			if err := tx.QueryRow(`SELECT COUNT(1) FROM pragma_table_info('current_data') WHERE name = 'current_value'`).Scan(&count); err != nil {
				return err
			}
			if count != 1 {
				return errors.New("missing current_value")
			}
			return nil
		},
	}

	freshPath := filepath.Join(t.TempDir(), "fresh.sqlite")
	fresh, err := Open(freshPath, spec)
	if err != nil {
		t.Fatalf("Open fresh: %v", err)
	}
	defer func() { _ = fresh.Close() }()
	var version int
	if err := fresh.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil || version != 3 {
		t.Fatalf("fresh version=%d err=%v, want 3", version, err)
	}
	if initializeCount.Load() != 1 {
		t.Fatalf("initializer count=%d, want 1", initializeCount.Load())
	}

	legacyPath := filepath.Join(t.TempDir(), "legacy.sqlite")
	raw, err := sql.Open("sqlite", legacyPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := raw.Exec(`
CREATE TABLE __redeven_db_meta (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  db_kind TEXT NOT NULL,
  created_at_unix_ms INTEGER NOT NULL DEFAULT 0,
  last_migrated_at_unix_ms INTEGER NOT NULL DEFAULT 0,
  last_migrated_from_version INTEGER NOT NULL DEFAULT 0,
  last_migrated_to_version INTEGER NOT NULL DEFAULT 0
);
INSERT INTO __redeven_db_meta(singleton, db_kind) VALUES(1, 'minimum_v2');
CREATE TABLE current_data(id INTEGER PRIMARY KEY);
PRAGMA user_version=1;
`); err != nil {
		_ = raw.Close()
		t.Fatal(err)
	}
	if err := raw.Close(); err != nil {
		t.Fatal(err)
	}
	if db, err := Open(legacyPath, spec); err == nil {
		_ = db.Close()
		t.Fatal("Open accepted version below minimum")
	} else {
		var tooOld *DatabaseTooOldError
		if !errors.As(err, &tooOld) || tooOld.MinimumVersion != 2 {
			t.Fatalf("Open legacy error=%v, want DatabaseTooOldError", err)
		}
	}
}

func TestOpenMemoryHasNoBackingFileAndStartsEmpty(t *testing.T) {
	for range 2 {
		db, err := OpenMemory(toySpec("window"))
		if err != nil {
			t.Fatal(err)
		}
		var path string
		var rows, tempStore int
		if err = db.QueryRow(`SELECT file FROM pragma_database_list WHERE name='main'`).Scan(&path); err != nil || path != "" {
			t.Fatalf("main file %q: %v", path, err)
		}
		if err = db.QueryRow(`PRAGMA temp_store`).Scan(&tempStore); err != nil || tempStore != 2 {
			t.Fatalf("temp_store %d: %v", tempStore, err)
		}
		if err = db.QueryRow(`SELECT count(*) FROM toy_data`).Scan(&rows); err != nil || rows != 0 {
			t.Fatalf("previous session retained: %d, %v", rows, err)
		}
		if _, err = db.Exec(`INSERT INTO toy_data(name) VALUES('private')`); err != nil {
			t.Fatal(err)
		}
		if err = db.Close(); err != nil {
			t.Fatal(err)
		}
	}
}

func toySpec(kind string) Spec {
	return Spec{
		Kind:           kind,
		CurrentVersion: 1,
		Pragmas:        []string{`PRAGMA journal_mode=WAL;`, `PRAGMA busy_timeout=3000;`},
		Migrations: []Migration{
			{FromVersion: 0, ToVersion: 1, Apply: func(tx *sql.Tx) error {
				_, err := tx.Exec(`CREATE TABLE toy_data(id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '')`)
				return err
			}},
		},
		Verify: func(tx *sql.Tx) error {
			exists, err := TableExistsTx(tx, "toy_data")
			if err != nil {
				return err
			}
			if !exists {
				return errors.New("missing toy_data")
			}
			return nil
		},
	}
}
