package threadstore

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestInvalidOwnerRootMigrationRollsBack(t *testing.T) {
	for _, rows := range []string{
		`('child','missing','env','ns',1,1)`,
		`('a','b','env','ns',1,1),('b','a','env','ns',1,1)`,
		`('a','','env','other',1,1),('b','a','env','ns',1,1)`,
	} {
		path := filepath.Join(t.TempDir(), "threads.sqlite")
		createReviewedVersionDatabaseForTest(t, path, 17)
		db, err := sql.Open("sqlite", path)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO ai_thread_settings(thread_id,parent_thread_id,endpoint_id,namespace_public_id,settings_created_at_unix_ms,settings_updated_at_unix_ms) VALUES ` + rows); err != nil {
			t.Fatal(err)
		}
		if store, err := Open(path); err == nil {
			store.Close()
			t.Fatal("admitted invalid ownership")
		}
		var version, columns int
		if err := db.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil || version != 17 {
			t.Fatal(version, err)
		}
		if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('ai_thread_settings') WHERE name='owner_root_id'`).Scan(&columns); err != nil || columns != 0 {
			t.Fatal(columns, err)
		}
		if err := db.Close(); err != nil {
			t.Fatal(err)
		}
	}
}

func TestProductOwnerRootSurvivesIntermediateRemoval(t *testing.T) {
	path := filepath.Join(t.TempDir(), "threads.sqlite")
	createReviewedVersionDatabaseForTest(t, path, 17)
	seed, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = seed.Exec(`INSERT INTO ai_thread_settings(thread_id,parent_thread_id,endpoint_id,namespace_public_id,settings_created_at_unix_ms,settings_updated_at_unix_ms) VALUES ('grandchild','middle','endpoint','namespace',1,1),('middle','root','endpoint','namespace',1,1),('root','','endpoint','namespace',1,1)`)
	seed.Close()
	if err != nil {
		t.Fatal(err)
	}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	child := ThreadSettings{ThreadID: "new", ParentThreadID: "grandchild", EndpointID: "endpoint", NamespacePublicID: "namespace", PermissionType: "readonly", ModelID: "provider/model"}
	if err := store.CreateThreadSettings(t.Context(), child); err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec(`DELETE FROM ai_thread_settings WHERE thread_id='middle'`); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"new", "grandchild", "root"} {
		var root string
		if err := store.db.QueryRow(`SELECT owner_root_id FROM ai_thread_settings WHERE thread_id=?`, id).Scan(&root); err != nil || root != "root" {
			t.Fatalf("owner root of %q = %q, %v", id, root, err)
		}
	}
	for _, parent := range []string{"missing", "new"} {
		child.ThreadID, child.ParentThreadID, child.NamespacePublicID = "invalid", parent, "other"
		if err := store.CreateThreadSettings(t.Context(), child); err == nil {
			t.Fatalf("accepted invalid parent %q", parent)
		}
	}
}
