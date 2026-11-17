package automation

import (
	"fmt"
	"path/filepath"
	"testing"
)

func TestStorageLocationsAreBoundedAuthorizedAndPreserveDefinitions(t *testing.T) {
	state := t.TempDir()
	store, err := Open(filepath.Join(state, "apps", "automation", "workflows.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	for i := range 53 {
		d := Definition{Title: fmt.Sprint("Workflow ", i), Goal: "Keep historical placement", WorkingDirectory: "/external/project", Nodes: []Node{agent("one")}, MaxConcurrent: 1, TimeoutSeconds: 60}
		if _, err := store.Create(t.Context(), testOwner, fmt.Sprint(i), d); err != nil {
			t.Fatal(err)
		}
	}
	first, err := store.StorageLocations(t.Context(), testOwner, "workflows", "", state)
	if err != nil || len(first.Entries) != 50 || first.NextCursor == "" {
		t.Fatalf("first page: %d %q %v", len(first.Entries), first.NextCursor, err)
	}
	second, err := store.StorageLocations(t.Context(), testOwner, "workflows", first.NextCursor, state)
	if err != nil || len(second.Entries) != 3 || second.NextCursor != "" {
		t.Fatalf("second page: %+v %v", second, err)
	}
	foreign := testOwner
	foreign.User = "other"
	denied, err := store.StorageLocations(t.Context(), foreign, "workflows", "", state)
	if err != nil || len(denied.Entries) != 0 {
		t.Fatal("cross-owner disclosure", denied, err)
	}
	records, err := store.List(t.Context(), testOwner)
	if err != nil || len(records) != 53 {
		t.Fatal(err)
	}
	for _, record := range records {
		if record.Definition.WorkingDirectory != "/external/project" {
			t.Fatal("rewritten placement")
		}
	}
}
