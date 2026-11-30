package threadstore

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestSidebarInteractionSurvivesUpgradeAndRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "threads.sqlite")
	createReviewedVersionDatabaseForTest(t, path, 16)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`INSERT INTO ai_thread_settings(thread_id,endpoint_id,namespace_public_id,model_id,settings_created_at_unix_ms,settings_updated_at_unix_ms) VALUES('older','env','ns','test/model',1,50),('newer','env','ns','test/model',2,40)`)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	for iteration, first := range []string{"newer", "older"} {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		ids, _, err := store.RootWindow(t.Context(), []RootScope{{"env", "ns"}}, RootClock{}, RootPosition{}, 2)
		if err != nil || len(ids) != 2 || ids[0].ThreadID != first {
			t.Fatalf("inventory after open: %v %v", ids, err)
		}
		if changed, err := store.AdvanceSidebarInteraction(t.Context(), "env", "older", 10-int64(iteration)); err != nil || changed != (iteration == 0) {
			t.Fatalf("interaction update: changed=%v err=%v", changed, err)
		}
		settings, err := store.GetThreadSettings(t.Context(), "env", "older")
		if err != nil || settings == nil || settings.InteractionAtUnixMs != 10 || settings.SettingsUpdatedAtUnixMs != 50 {
			t.Fatalf("unexpected settings after update: %+v %v", settings, err)
		}
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
	}
}
