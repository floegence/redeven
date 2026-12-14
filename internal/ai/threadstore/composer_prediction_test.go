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
		if err != nil || previous.ModelID != "provider/kept" || previous.WorkingDir != "/kept" || previous.Revision != int64(9+i) || previous.ComposerPredictions != (i == 1) {
			t.Fatalf("reopen %d: %+v %v", i, previous, err)
		}
		if i < 2 {
			on := i == 0
			if _, err := store.PatchConversationPreferences(t.Context(), scope, ConversationPreferencePatch{ExpectedRevision: previous.Revision, ComposerPredictions: &on}); err != nil {
				t.Fatal(err)
			}
		}
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
	}
}
