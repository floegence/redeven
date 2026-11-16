package storagecontract

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestTaskFilesPagesBoundedConversationsAndPreserveAllSizes(t *testing.T) {
	state := t.TempDir()
	for i := range 24 {
		path := filepath.Join(state, "task-files", fmt.Sprintf("thread-%02d", i), "scratch")
		os.MkdirAll(path, 0700)
		os.WriteFile(filepath.Join(path, "data"), []byte("test"), 0600)
	}
	os.MkdirAll(filepath.Join(state, "task-files", ".fork-stage"), 0700)
	first, err := TaskFilesPage(t.Context(), state, "")
	if err != nil || len(first.Entries) != 20 || first.NextCursor != "thread-19" {
		t.Fatalf("%+v %v", first, err)
	}
	second, err := TaskFilesPage(t.Context(), state, first.NextCursor)
	if err != nil || len(second.Entries) != 4 || second.NextCursor != "" {
		t.Fatalf("%+v %v", second, err)
	}
	for _, entry := range append(first.Entries, second.Entries...) {
		if !entry.Complete || entry.Bytes != 4 || entry.Files != 1 {
			t.Fatalf("%+v", entry)
		}
	}
	if _, err := TaskFilesPage(t.Context(), state, "../other"); err == nil {
		t.Fatal("path cursor accepted")
	}
}
