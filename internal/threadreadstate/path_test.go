package threadreadstate

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPlacementRejectsCompetingStores(t *testing.T) {
	state := t.TempDir()
	for _, relative := range []string{"gateway/thread_read_state.sqlite", "apps/appserver/thread_read_state.sqlite"} {
		path := filepath.Join(state, relative)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(relative), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := ExistingPath(state); err == nil {
		t.Fatal("competing read-state authorities silently selected")
	}
}
