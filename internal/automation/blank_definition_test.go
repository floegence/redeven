package automation

import (
	"database/sql"
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"
)

func requireEmptyNodeArray(t *testing.T, w Workflow) {
	t.Helper()
	var wire struct {
		Definition struct {
			Nodes json.RawMessage `json:"nodes"`
		} `json:"definition"`
	}
	if err := json.Unmarshal([]byte(jsonText(w)), &wire); err != nil {
		t.Fatal(err)
	}
	if string(wire.Definition.Nodes) != "[]" {
		t.Fatalf("blank workflow must expose an empty node array, got %s", wire.Definition.Nodes)
	}
}

func TestBlankDefinitionWritesPreserveArrayAndRequestIdentity(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	d := Definition{Format: FlowFormat, Title: "Blank", Goal: "Design with Flower", MaxConcurrent: 1, TimeoutSeconds: 60}
	w, err := store.Create(t.Context(), testOwner, "nil-nodes", d)
	if err != nil {
		t.Fatal(err)
	}
	requireEmptyNodeArray(t, w)
	retry, err := store.Create(t.Context(), testOwner, "nil-nodes", d)
	if err != nil || retry.ID != w.ID || retry.Revision != w.Revision {
		t.Fatal("creation retry changed identity", retry, err)
	}
	d.Goal = "Edited goal"
	w, err = store.Save(t.Context(), testOwner, w.ID, w.Revision, d)
	if err != nil {
		t.Fatal(err)
	}
	requireEmptyNodeArray(t, w)
	kept, err := store.Get(t.Context(), testOwner, w.ID)
	if err != nil {
		t.Fatal(err)
	}
	requireEmptyNodeArray(t, kept)
	if _, err = store.Create(t.Context(), testOwner, "nil-nodes", d); !errors.Is(err, ErrConflict) {
		t.Fatal("changed creation request accepted", err)
	}
}

func TestBlankDefinitionMigrationPreservesDraftAndRequestIdentity(t *testing.T) {
	for _, version := range []int{3, 4} {
		t.Run(jsonText(version), func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "automation.sqlite")
			store, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			d := Definition{Title: "Retained blank", Goal: "Original goal", MaxConcurrent: 1, TimeoutSeconds: 60}
			if version == 4 {
				d.Format = FlowFormat
			}
			w, err := store.Create(t.Context(), testOwner, "original", d)
			if err != nil {
				t.Fatal(err)
			}
			if err = store.Close(); err != nil {
				t.Fatal(err)
			}
			db, err := sql.Open("sqlite", path)
			if err != nil {
				t.Fatal(err)
			}
			// Reproduce the released migration's null array and original request hash.
			if _, err = db.Exec("UPDATE workflows SET body=json_set(body,'$.definition.nodes',NULL),request_hash=?", stableID("", jsonText(d))); err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec("DROP TABLE closed_requests; DROP TABLE run_records; DROP INDEX runs_entry; DROP TABLE timer_receipts; DROP TABLE timer_plans; DROP INDEX IF EXISTS runs_active; DROP TABLE workflow_edits; PRAGMA user_version=" + jsonText(version)); err != nil {
				t.Fatal(err)
			}
			if err = db.Close(); err != nil {
				t.Fatal(err)
			}
			for reopen := 0; reopen < 2; reopen++ {
				store, err = Open(path)
				if err != nil {
					t.Fatal(err)
				}
				kept, err := store.Get(t.Context(), testOwner, w.ID)
				if err != nil {
					t.Fatal(err)
				}
				requireEmptyNodeArray(t, kept)
				expected := w
				expected.Definition.Format = FlowFormat
				expected.Definition.Nodes = []Node{}
				if version == 3 {
					expected.Revision++ // Only the existing format migration changes revision.
				}
				if jsonText(kept) != jsonText(expected) {
					t.Fatal("migration changed draft metadata", kept, expected)
				}
				list, err := store.List(t.Context(), testOwner)
				if err != nil || len(list) != 1 {
					t.Fatal(list, err)
				}
				requireEmptyNodeArray(t, list[0])
				retry, err := store.Create(t.Context(), testOwner, "original", d)
				if err != nil || retry.ID != w.ID {
					t.Fatal("migration broke original request retry", retry, err)
				}
				if _, err = store.Publish(t.Context(), testOwner, w.ID, kept.Revision, Grant{}); !errors.Is(err, ErrInvalid) {
					t.Fatal("blank workflow authorized execution", err)
				}
				var nodeType string
				if err = store.db.QueryRow("SELECT json_type(body,'$.definition.nodes') FROM workflows WHERE id=?", w.ID).Scan(&nodeType); err != nil || nodeType != "array" {
					t.Fatal("stored draft was not repaired", nodeType, err)
				}
				if err = store.Close(); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}
