package automation

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestRunWorkspaceCannotBeRedirectedByPublishedDefinition(t *testing.T) {
	s, _, first := flowFixture(t, []Node{task("work")})
	external := t.TempDir()
	if _, err := s.db.Exec(`UPDATE publications SET body=json_set(body,'$.definition.output_directory',?) WHERE workflow_id=?`, external, first.WorkflowID); err != nil {
		t.Fatal(err)
	}
	run, err := s.CreateRun(t.Context(), testOwner, first.WorkflowID, "managed", first.DefinitionVersion, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(s.workspaceRoot, first.WorkflowID)
	if filepath.Dir(run.Directory) != want {
		t.Fatalf("run escaped managed storage: %s; want parent %s", run.Directory, want)
	}
	if run.Definition.OutputDirectory != external {
		t.Fatal("historical publication evidence changed")
	}
}

func TestDraftRejectsPhysicalRunRoot(t *testing.T) {
	s, _, run := flowFixture(t, []Node{task("work")})
	d := run.Definition
	d.OutputDirectory = t.TempDir()
	if _, err := s.Create(t.Context(), testOwner, "redirect", d); err == nil {
		t.Fatal("draft accepted physical storage configuration")
	}
	if strings.Contains(DefinitionSchema, `"output_directory"`) {
		t.Fatal("model schema advertises physical storage")
	}
}

func TestManagedStorageMigrationPreservesHistoryAndRestoration(t *testing.T) {
	path := filepath.Join(t.TempDir(), "workflows.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	d := Definition{Format: FlowFormat, Title: "Stored", Goal: "Work", Model: "test/model", WorkingDirectory: t.TempDir(), Nodes: []Node{task("work")}, MaxConcurrent: 1, TimeoutSeconds: 60}
	w, err := s.Create(t.Context(), testOwner, "migration", d)
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.Publish(t.Context(), testOwner, w.ID, w.Revision, Grant{Enabled: true, Model: d.Model, WorkingDirectory: d.WorkingDirectory, Authority: GrantAuthority{Namespace: "n", App: "a", Read: true, Write: true, Execute: true}, ExpiresAt: time.Now().Add(time.Hour)})
	if err != nil {
		t.Fatal(err)
	}
	w, _ = s.Get(t.Context(), testOwner, w.ID)
	external := t.TempDir()
	for _, table := range []string{"workflows", "publications"} {
		if _, err := s.db.Exec("UPDATE "+table+" SET body=json_set(body,'$.definition.output_directory',?)", external); err != nil {
			t.Fatal(err)
		}
	}
	var frozen string
	if err := s.db.QueryRow("SELECT body FROM publications").Scan(&frozen); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec("DROP TABLE closed_requests; DROP TABLE run_records; DROP INDEX runs_entry; DROP TABLE timer_receipts; DROP TABLE timer_plans; DROP INDEX IF EXISTS runs_active; PRAGMA user_version=6"); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	current, err := s.Get(t.Context(), testOwner, w.ID)
	if err != nil || current.Definition.OutputDirectory != "" || current.Revision != w.Revision {
		t.Fatal(current, err)
	}
	var retained string
	s.db.QueryRow("SELECT body FROM publications").Scan(&retained)
	if retained != frozen {
		t.Fatal("publication rewritten")
	}
	receipt, err := s.RestoreVersion(t.Context(), testOwner, w.ID, RestoreVersionRequest{RequestID: "restore", ExpectedRevision: current.Revision, Version: p.Version})
	if err != nil {
		t.Fatal(receipt, err)
	}
	current, _ = s.Get(t.Context(), testOwner, w.ID)
	if current.Definition.OutputDirectory != "" {
		t.Fatal("restored retired placement")
	}
}

func TestManagedStorageRejectsLinkedRootAndPendingRelocation(t *testing.T) {
	s, _, r := flowFixture(t, []Node{task("work")})
	external := t.TempDir()
	if err := os.Symlink(external, s.workspaceRoot); err != nil {
		t.Fatal(err)
	}
	if err := s.prepareWorkspace(t.Context(), testOwner, r); err == nil {
		t.Fatal("linked managed root accepted")
	}
	entries, _ := os.ReadDir(external)
	if len(entries) != 0 {
		t.Fatal("external destination mutated")
	}
	path := filepath.Join(t.TempDir(), "workflows.sqlite")
	journal := filepath.Join(filepath.Dir(path), "workspace-relocation.json")
	if err := os.WriteFile(journal, []byte(`{"version":1,"status":"pending"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if opened, err := Open(path); err == nil {
		opened.Close()
		t.Fatal("incomplete relocation admitted")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("database opened during relocation", err)
	}
}

func TestHistoricalUndoPreservesBusinessEditsWithoutRestoringStorageRoot(t *testing.T) {
	s, w, _ := editingFixture(t)
	receipt, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "title", editSet(nil, "/title", `"Updated title"`)))
	if err != nil {
		t.Fatal(err)
	}
	// The old field may occur in retained inverse operations, alongside actual
	// user edits. Keep that receipt immutable and undo only the business change.
	if _, err := s.db.Exec(`UPDATE workflow_edits SET body=json_insert(body,'$.inverse[#]',json('{"op":"set","target":{},"path":"/output_directory","value":"/old-reports"}')) WHERE workflow_id=? AND request_id=?`, w.ID, "title"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.UndoEdit(t.Context(), testOwner, w.ID, UndoEditRequest{RequestID: "undo-title", ExpectedRevision: receipt.Revision, EditRequestID: "title"}); err != nil {
		t.Fatal(err)
	}
	current, err := s.Get(t.Context(), testOwner, w.ID)
	if err != nil || current.Definition.Title != w.Definition.Title || current.Definition.OutputDirectory != "" {
		t.Fatal(current, err)
	}
	before := current.Definition
	before.OutputDirectory = "/old-reports"
	if changes := DiffDefinitions(before, current.Definition); len(changes) != 0 {
		t.Fatal("storage policy appeared as a user change", changes)
	}
}
