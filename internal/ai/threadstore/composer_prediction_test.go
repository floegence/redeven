package threadstore

import (
	"database/sql"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

func TestComposerPredictionPreferenceMigration(t *testing.T) {
	path := filepath.Join(t.TempDir(), "preferences.sqlite")
	createReviewedVersionDatabaseForTest(t, path, 22)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO ai_conversation_preferences(namespace_public_id,endpoint_id,user_public_id,model_id,working_dir,revision) VALUES('ns','env','alice','provider/kept','/kept',9)`); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	spec := threadstoreSchemaSpec()
	injected := errors.New("interrupt after alter")
	for i, m := range spec.Migrations {
		if m.FromVersion == 22 {
			spec.Migrations[i].Apply = func(tx *sql.Tx) error {
				if err := migrateComposerPredictionPreference(tx); err != nil {
					return err
				}
				return injected
			}
		}
	}
	if failed, err := sqliteutil.Open(path, spec); failed != nil || !errors.Is(err, injected) {
		t.Fatalf("rollback: %v", err)
	}
	// Reopening requires the exact v22 source schema and the original preference row.
	scope := ConversationPreferenceScope{NamespacePublicID: "ns", EndpointID: "env", UserPublicID: "alice"}
	for i := range 3 {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		previous, err := store.GetConversationPreferences(t.Context(), scope)
		if err != nil || previous.ModelID != "provider/kept" || previous.WorkingDir != "/kept" || previous.Revision != int64(10+i) || previous.ComposerPredictions != (i != 1) {
			t.Fatalf("reopen %d: %+v %v", i, previous, err)
		}
		if i < 2 {
			on := i == 1
			if _, err := store.PatchConversationPreferences(t.Context(), scope, ConversationPreferencePatch{ExpectedRevision: previous.Revision, ComposerPredictions: &on}); err != nil {
				t.Fatal(err)
			}
		}
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
	}
}

func TestComposerPredictionDefaultUpgrade(t *testing.T) {
	path := filepath.Join(t.TempDir(), "preferences.sqlite")
	createReviewedVersionDatabaseForTest(t, path, 23)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO ai_conversation_preferences
		(namespace_public_id, endpoint_id, user_public_id, model_id, reasoning_by_model_json, revision, composer_predictions)
		VALUES ('ns','env','alice','provider/kept','{"provider/kept":"{}"}',260,0),
		       ('ns','env','bob','provider/other','{}',12,1)`); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	spec := threadstoreSchemaSpec()
	injected := errors.New("interrupt prediction default migration")
	for i, migration := range spec.Migrations {
		if migration.FromVersion == 23 {
			spec.Migrations[i].Apply = func(tx *sql.Tx) error {
				if err := migration.Apply(tx); err != nil {
					return err
				}
				return injected
			}
		}
	}
	if failed, err := sqliteutil.Open(path, spec); failed != nil || !errors.Is(err, injected) {
		t.Fatalf("rollback: %v", err)
	}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	alice := ConversationPreferenceScope{NamespacePublicID: "ns", EndpointID: "env", UserPublicID: "alice"}
	bob := alice
	bob.UserPublicID = "bob"
	prefs, err := store.GetConversationPreferences(t.Context(), alice)
	if err != nil || !prefs.ComposerPredictions || prefs.Revision != 261 || prefs.ModelID != "provider/kept" || prefs.ReasoningByModel[prefs.ModelID] != "{}" {
		t.Fatalf("migrated default: %+v %v", prefs, err)
	}
	other, err := store.GetConversationPreferences(t.Context(), bob)
	if err != nil || !other.ComposerPredictions || other.Revision != 12 || other.ModelID != "provider/other" {
		t.Fatalf("previously enabled: %+v %v", other, err)
	}
	off := false
	if _, err := store.PatchConversationPreferences(t.Context(), alice, ConversationPreferencePatch{ExpectedRevision: 260, ComposerPredictions: &off}); !errors.Is(err, ErrConversationPreferenceConflict) {
		t.Fatalf("stale write: %v", err)
	}
	prefs, err = store.PatchConversationPreferences(t.Context(), alice, ConversationPreferencePatch{ExpectedRevision: prefs.Revision, ComposerPredictions: &off})
	if err != nil || prefs.ComposerPredictions {
		t.Fatalf("opt out: %+v %v", prefs, err)
	}
	dir := "/new"
	prefs, err = store.PatchConversationPreferences(t.Context(), alice, ConversationPreferencePatch{ExpectedRevision: prefs.Revision, WorkingDir: &dir})
	if err != nil || prefs.ComposerPredictions {
		t.Fatalf("directory patch: %+v %v", prefs, err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	got, err := reopened.GetConversationPreferences(t.Context(), alice)
	if err != nil || got.ComposerPredictions || got.Revision != prefs.Revision || got.WorkingDir != dir {
		t.Fatalf("opt out on restart: %+v %v", got, err)
	}
}
