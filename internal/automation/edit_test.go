package automation

import (
	"database/sql"
	"encoding/json"
	"errors"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func editingFixture(t *testing.T) (*Store, Workflow, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "editing.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	n := task("work")
	n.Instruction = "Read the last 24 hours.\nKeep exact evidence."
	n.Parameters = json.RawMessage(`{"large":9007199254740993,"http":{"timeout":30},"list":[1,2]}`)
	n.References = []Reference{{ID: "guide", Kind: "text", Mode: "fixed", Label: "Guide", Value: "Preserve evidence"}}
	d := Definition{Format: FlowFormat, Title: "Editing", Goal: "Precise edits", MaxConcurrent: 3, TimeoutSeconds: 300, Nodes: []Node{
		{ID: "first", Kind: "parallel", Title: "First", Concurrency: 2, Steps: []Node{n}},
		{ID: "second", Kind: "parallel", Title: "Second", Concurrency: 2, Steps: []Node{n}},
	}}
	w, err := s.Create(t.Context(), testOwner, "edit-fixture", d)
	if err != nil {
		t.Fatal(err)
	}
	return s, w, path
}
func editRequest(w Workflow, id string, ops ...EditOperation) EditRequest {
	return EditRequest{RequestID: id, ExpectedRevision: w.Revision, Summary: "Precise edit", Operations: ops}
}
func editSet(path []string, field, value string) EditOperation {
	if path == nil {
		path = []string{}
	}
	return EditOperation{Op: "set", Target: EditTarget{NodePath: path}, Path: field, Value: json.RawMessage(value)}
}

func TestIncrementalEditPreservesUnrelatedContentAndExactNumbers(t *testing.T) {
	s, w, _ := editingFixture(t)
	req := editRequest(w, "local", editSet([]string{"first", "work"}, "/parameters/http/timeout", "45"), EditOperation{Op: "replace_text", Target: EditTarget{NodePath: []string{"first", "work"}}, Path: "/instruction", OldString: "24 hours", NewString: "48 hours"})
	result, err := s.Edit(t.Context(), testOwner, w.ID, req)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := s.Get(t.Context(), testOwner, w.ID)
	if got.Revision != w.Revision+1 || !reflect.DeepEqual(jsonValue(got.Definition.Nodes[1]), jsonValue(w.Definition.Nodes[1])) {
		t.Fatalf("unrelated scope changed before=%s after=%s", jsonText(w.Definition.Nodes[1]), jsonText(got.Definition.Nodes[1]))
	}
	if string(got.Definition.Nodes[0].Steps[0].Parameters) != `{"http":{"timeout":45},"large":9007199254740993,"list":[1,2]}` {
		t.Fatal(string(got.Definition.Nodes[0].Steps[0].Parameters))
	}
	if len(result.Changes) != 2 || !result.Changed {
		t.Fatal(result)
	}
	if got.Definition.Nodes[0].Steps[0].Instruction != "Read the last 48 hours.\nKeep exact evidence." {
		t.Fatal("text edit failed")
	}
}
func TestIncrementalEditAtomicFailureAndRevisionConflict(t *testing.T) {
	for _, text := range []string{"absent", "e"} {
		t.Run(text, func(t *testing.T) {
			s, w, _ := editingFixture(t)
			_, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "bad", editSet(nil, "/title", `"Changed"`), EditOperation{Op: "replace_text", Target: EditTarget{NodePath: []string{"first", "work"}}, Path: "/instruction", OldString: text, NewString: "X"}))
			if !errors.Is(err, ErrInvalid) {
				t.Fatal(err)
			}
			got, _ := s.Get(t.Context(), testOwner, w.ID)
			if !reflect.DeepEqual(got, w) {
				t.Fatal("partial write")
			}
		})
	}
	s, w, _ := editingFixture(t)
	if _, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "one", editSet(nil, "/title", `"New"`))); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "two", editSet(nil, "/goal", `"New goal"`))); !errors.Is(err, ErrConflict) {
		t.Fatal(err)
	}
}
func TestIncrementalEditReplayAcrossRestartAndLaterChanges(t *testing.T) {
	s, w, path := editingFixture(t)
	req := editRequest(w, "once", editSet(nil, "/title", `"New"`))
	first, err := s.Edit(t.Context(), testOwner, w.ID, req)
	if err != nil {
		t.Fatal(err)
	}
	next, _ := s.Get(t.Context(), testOwner, w.ID)
	if _, err = s.Edit(t.Context(), testOwner, w.ID, editRequest(next, "later", editSet(nil, "/goal", `"Later"`))); err != nil {
		t.Fatal(err)
	}
	_ = s.Close()
	reopened, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	again, err := reopened.Edit(t.Context(), testOwner, w.ID, req)
	if err != nil || !reflect.DeepEqual(first, again) {
		t.Fatal("lost receipt", again, err)
	}
	req.Operations[0].Value = json.RawMessage(`"Different"`)
	if _, err = reopened.Edit(t.Context(), testOwner, w.ID, req); !errors.Is(err, ErrConflict) {
		t.Fatal("reused ID", err)
	}
	other := Owner{User: "other", Environment: testOwner.Environment}
	if _, err = reopened.Edit(t.Context(), other, w.ID, req); !errors.Is(err, ErrNotFound) {
		t.Fatal("owner leak", err)
	}
}
func TestIncrementalEditEmptyItemsAndNoop(t *testing.T) {
	s, w, _ := editingFixture(t)
	result, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "empty", editSet([]string{"first"}, "/items", `[]`)))
	if err != nil {
		t.Fatal(err)
	}
	got, _ := s.Get(t.Context(), testOwner, w.ID)
	if got.Definition.Nodes[0].Items == nil || got.Definition.Nodes[1].Items != nil {
		t.Fatal("empty lost")
	}
	result, err = s.Edit(t.Context(), testOwner, w.ID, editRequest(got, "noop", editSet([]string{"first"}, "/items", `[]`)))
	if err != nil || result.Changed || result.Revision != got.Revision {
		t.Fatal(result, err)
	}
}
func TestIncrementalEditMoveReferencesAndUndo(t *testing.T) {
	s, w, _ := editingFixture(t)
	req := editRequest(w, "move", EditOperation{Op: "move", Target: EditTarget{NodePath: []string{"first", "work"}}, Destination: &EditDestination{Target: EditTarget{NodePath: []string{"second"}}, Path: "/steps"}})
	if _, err := s.Edit(t.Context(), testOwner, w.ID, req); !errors.Is(err, ErrInvalid) {
		t.Fatal("duplicate accepted", err)
	}
	req.Operations = append([]EditOperation{{Op: "remove", Target: EditTarget{NodePath: []string{"second", "work"}}}}, req.Operations...)
	result, err := s.Edit(t.Context(), testOwner, w.ID, req)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := s.Get(t.Context(), testOwner, w.ID)
	if len(got.Definition.Nodes[0].Steps) != 0 || len(got.Definition.Nodes[1].Steps) != 1 {
		t.Fatal(got)
	}
	_, err = s.UndoEdit(t.Context(), testOwner, w.ID, UndoEditRequest{RequestID: "undo", ExpectedRevision: result.Revision, EditRequestID: "move"})
	if err != nil {
		t.Fatal(err)
	}
	got, _ = s.Get(t.Context(), testOwner, w.ID)
	if !reflect.DeepEqual(jsonValue(got.Definition), jsonValue(w.Definition)) {
		t.Fatal("undo failed", got.Definition)
	}
}

func TestIncrementalEditMemberAndPointerRules(t *testing.T) {
	s, w, _ := editingFixture(t)
	target := EditTarget{NodePath: []string{"first", "work"}, Member: &EditMember{Collection: "references", ID: "guide"}}
	_, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "reference", EditOperation{Op: "replace_text", Target: target, Path: "/value", OldString: "Preserve", NewString: "Retain"}, editSet([]string{"first", "work"}, "/parameters/a~1b~0c", `{"flag":true}`)))
	if err != nil {
		t.Fatal(err)
	}
	got, _ := s.Get(t.Context(), testOwner, w.ID)
	if got.Definition.Nodes[0].Steps[0].References[0].Value != "Retain evidence" {
		t.Fatal(got)
	}
	for _, op := range []EditOperation{
		editSet([]string{"first", "work"}, "/parameters/list/0", `9`),
		editSet([]string{"first"}, "/steps/0/title", `"Wrong"`),
		editSet([]string{"first", "work"}, "/id", `"renamed"`),
		{Op: "set", Target: target, Path: "/content", Value: json.RawMessage(`"secret"`)},
		{Op: "insert", Target: EditTarget{NodePath: []string{"first"}}, Path: "/steps", Value: json.RawMessage(`{"id":"runtime","title":"Wrong","kind":"task","instruction":"Work","origin":"foreign"}`)},
	} {
		if _, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(got, "invalid", op)); !errors.Is(err, ErrInvalid) {
			t.Fatal(op, err)
		}
	}
	op := editSet([]string{"first", "work"}, "/parameters/list/0", `9`)
	op.Expect = &EditExpectation{Exists: true, Value: json.RawMessage(`1`)}
	if _, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(got, "array", op)); err != nil {
		t.Fatal(err)
	}
}
func TestIncrementalEditDanglingReferencesRollbackAndAtomicRepair(t *testing.T) {
	s, w, _ := editingFixture(t)
	d := w.Definition
	d.Nodes = append(d.Nodes, task("after", "first"))
	w, err := s.Save(t.Context(), testOwner, w.ID, w.Revision, d)
	if err != nil {
		t.Fatal(err)
	}
	remove := EditOperation{Op: "remove", Target: EditTarget{NodePath: []string{"first"}}}
	if _, err = s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "dangling", remove)); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	dep := "first"
	fix := EditOperation{Op: "remove", Target: EditTarget{NodePath: []string{"after"}, Member: &EditMember{Collection: "depends_on", Value: &dep}}}
	if _, err = s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "repair", remove, fix)); err != nil {
		t.Fatal(err)
	}
}
func TestIncrementalEditUndoPreservesLaterIndependentChangesAndConflicts(t *testing.T) {
	for _, conflicting := range []bool{false, true} {
		t.Run(jsonText(conflicting), func(t *testing.T) {
			s, w, _ := editingFixture(t)
			first, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "first", editSet([]string{"first", "work"}, "/instruction", `"Changed"`)))
			if err != nil {
				t.Fatal(err)
			}
			w.Revision = first.Revision
			op := editSet(nil, "/title", `"Later title"`)
			if conflicting {
				op = editSet([]string{"first", "work"}, "/instruction", `"Later instruction"`)
			}
			later, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "later", op))
			if err != nil {
				t.Fatal(err)
			}
			_, err = s.UndoEdit(t.Context(), testOwner, w.ID, UndoEditRequest{RequestID: "undo", ExpectedRevision: later.Revision, EditRequestID: "first"})
			if conflicting {
				if err == nil {
					t.Fatal("overwrote a later edit")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			got, _ := s.Get(t.Context(), testOwner, w.ID)
			if got.Definition.Title != "Later title" || got.Definition.Nodes[0].Steps[0].Instruction != w.Definition.Nodes[0].Steps[0].Instruction {
				t.Fatal(got)
			}
		})
	}
}
func TestDesignerReadCorrectionAndExactReplay(t *testing.T) {
	store, workflow, _ := editingFixture(t)
	for _, sample := range []struct {
		request DefinitionReadRequest
		code    string
		cause   error
	}{
		{DefinitionReadRequest{View: "outline", RequestID: "outline-1"}, "automation.read.unexpected_receipt_id", ErrInvalid},
		{DefinitionReadRequest{View: "changes"}, "automation.read.missing_receipt_id", ErrInvalid},
		{DefinitionReadRequest{View: "changes", RequestID: "unknown"}, "automation.read.receipt_not_found", ErrNotFound},
	} {
		_, err := store.ReadDefinition(t.Context(), testOwner, workflow.ID, sample.request)
		var detail definitionArgumentError
		if !errors.Is(err, sample.cause) || !errors.As(err, &detail) || detail.InvalidArgumentsCode() != sample.code || detail.InvalidArgumentsMeta()["field"] != "request_id" {
			t.Fatalf("%+v: %v", sample, err)
		}
	}
	edit := editRequest(workflow, "edit-title", editSet(nil, "/title", `"Observed"`))
	if _, err := store.EditAsDesigner(t.Context(), testOwner, workflow.ID, edit, 0); !errors.Is(err, ErrInvalid) {
		t.Fatalf("accepted unobserved revision: %v", err)
	}
	if _, err := store.EditReceipt(t.Context(), testOwner, workflow.ID, edit.RequestID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("rejected edit has a receipt: %v", err)
	}
	result, err := store.ReadDefinition(t.Context(), testOwner, workflow.ID, DefinitionReadRequest{})
	if err != nil || result["revision"] != workflow.Revision {
		t.Fatalf("draft changed during correction: %v %v", result, err)
	}
	saved, err := store.EditAsDesigner(t.Context(), testOwner, workflow.ID, edit, workflow.Revision)
	if err != nil {
		t.Fatal(err)
	}
	replayed, err := store.EditAsDesigner(t.Context(), testOwner, workflow.ID, edit, 0)
	if err != nil || !reflect.DeepEqual(saved, replayed) {
		t.Fatalf("exact replay without fresh observation: %v %v", replayed, err)
	}
	edit.Summary = "Different payload"
	if _, err := store.EditAsDesigner(t.Context(), testOwner, workflow.ID, edit, 0); !errors.Is(err, ErrConflict) {
		t.Fatalf("altered replay: %v", err)
	}
}

func TestIncrementalDefinitionReadPinsScopeAndPaging(t *testing.T) {
	s, w, _ := editingFixture(t)
	result, err := s.ReadDefinition(t.Context(), testOwner, w.ID, DefinitionReadRequest{})
	if err != nil || strings.Contains(jsonText(result), "Keep exact evidence") {
		t.Fatal("outline includes long content", result, err)
	}
	result, err = s.ReadDefinition(t.Context(), testOwner, w.ID, DefinitionReadRequest{Revision: w.Revision, View: "field", Target: EditTarget{NodePath: []string{"first", "work"}}, Path: "/instruction", StartLine: 2, LineCount: 1})
	if err != nil || result["value"] != "Keep exact evidence." || result["complete"] != false {
		t.Fatal(result, err)
	}
	_, err = s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "next", editSet(nil, "/title", `"New"`)))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.ReadDefinition(t.Context(), testOwner, w.ID, DefinitionReadRequest{Revision: w.Revision}); !errors.Is(err, ErrConflict) {
		t.Fatal("mixed versions", err)
	}
}
func TestIncrementalDefinitionReadPagesOutlineAndArrays(t *testing.T) {
	s, w, _ := editingFixture(t)
	request := DefinitionReadRequest{Revision: w.Revision, View: "outline", Limit: 2}
	first, err := s.ReadDefinition(t.Context(), testOwner, w.ID, request)
	if err != nil || first["total_nodes"] != 4 || first["next_offset"] != 2 || first["has_more"] != true || first["complete"] != false {
		t.Fatal(first, err)
	}
	entries := first["node_outline"].([]map[string]any)
	if !reflect.DeepEqual(entries[1]["node_path"], []string{"first", "work"}) || entries[1]["references_count"] != 1 {
		t.Fatal(entries)
	}
	request.Offset = first["next_offset"].(int)
	last, err := s.ReadDefinition(t.Context(), testOwner, w.ID, request)
	if err != nil || last["next_offset"] != 4 || last["has_more"] != false || last["complete"] != false {
		t.Fatal(last, err)
	}
	if !reflect.DeepEqual(last["node_outline"].([]map[string]any)[1]["node_path"], []string{"second", "work"}) {
		t.Fatal(last)
	}
	scoped, err := s.ReadDefinition(t.Context(), testOwner, w.ID, DefinitionReadRequest{View: "outline", Target: EditTarget{NodePath: []string{"second"}}})
	if err != nil || scoped["total_nodes"] != 1 || scoped["complete"] != true {
		t.Fatal(scoped, err)
	}
	request = DefinitionReadRequest{Revision: w.Revision, View: "field", Target: EditTarget{NodePath: []string{"first", "work"}}, Path: "/parameters/list", Limit: 1}
	page, err := s.ReadDefinition(t.Context(), testOwner, w.ID, request)
	if err != nil || page["total_items"] != 2 || page["has_more"] != true || jsonText(page["value"]) != "[1]" {
		t.Fatal(page, err)
	}
	request.Offset = page["next_offset"].(int)
	page, err = s.ReadDefinition(t.Context(), testOwner, w.ID, request)
	if err != nil || page["has_more"] != false || page["complete"] != false || jsonText(page["value"]) != "[2]" {
		t.Fatal(page, err)
	}
	request.Offset = 3
	if _, err := s.ReadDefinition(t.Context(), testOwner, w.ID, request); !errors.Is(err, ErrInvalid) {
		t.Fatal("accepted out-of-bounds page", err)
	}
	request.Offset = 0
	request.Path = "/instruction"
	if _, err := s.ReadDefinition(t.Context(), testOwner, w.ID, request); !errors.Is(err, ErrInvalid) {
		t.Fatal("silently applied array paging to text", err)
	}
}

func TestIncrementalDefinitionReadRetainsLargeChangeValues(t *testing.T) {
	s, w, _ := editingFixture(t)
	large := strings.Repeat("Detailed evidence for this workflow.\n", 1000)
	op := EditOperation{Op: "set", Target: EditTarget{NodePath: []string{"first", "work"}, Member: &EditMember{Collection: "references", ID: "guide"}}, Path: "/value", Value: json.RawMessage(jsonText(large))}
	if _, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "initial-large", op)); err != nil {
		t.Fatal(err)
	}
	w, _ = s.Get(t.Context(), testOwner, w.ID)
	op.Value = json.RawMessage(jsonText("Updated introduction.\n" + large))
	result, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "large", op))
	if err != nil {
		t.Fatal(err)
	}
	request := DefinitionReadRequest{View: "changes", RequestID: "large", Limit: 1}
	if _, err := s.ReadDefinition(t.Context(), testOwner, w.ID, request); !errors.Is(err, ErrInvalid) {
		t.Fatal("silently truncated large change", err)
	}
	request.Path, request.StartLine, request.LineCount = "/after", 1000, 2
	page, err := s.ReadDefinition(t.Context(), testOwner, w.ID, request)
	if err != nil || page["value"] != strings.Repeat("Detailed evidence for this workflow.\n", 2) || page["complete"] != false || page["revision"] != result.Revision {
		t.Fatal(page, err)
	}
	w, _ = s.Get(t.Context(), testOwner, w.ID)
	if _, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "later-goal", editSet(nil, "/goal", `"Later goal"`))); err != nil {
		t.Fatal(err)
	}
	again, err := s.ReadDefinition(t.Context(), testOwner, w.ID, request)
	if err != nil || !reflect.DeepEqual(again, page) {
		t.Fatal("retained change mixed with current definition", again, err)
	}
}

func TestIncrementalEditConcurrentWriterCommitsOnce(t *testing.T) {
	s, w, _ := editingFixture(t)
	results := make(chan error, 2)
	for _, id := range []string{"a", "b"} {
		go func(id string) {
			_, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, id, editSet(nil, "/title", jsonText(id))))
			results <- err
		}(id)
	}
	one, two := <-results, <-results
	if (one == nil) == (two == nil) || one != nil && !errors.Is(one, ErrConflict) || two != nil && !errors.Is(two, ErrConflict) {
		t.Fatal(one, two)
	}
	got, _ := s.Get(t.Context(), testOwner, w.ID)
	if got.Revision != w.Revision+1 {
		t.Fatal(got.Revision)
	}
}
func TestIncrementalEditMigrationPreservesExistingRecords(t *testing.T) {
	s, w, path := editingFixture(t)
	_ = s.Close()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("DROP TABLE closed_requests; DROP TABLE run_records; DROP INDEX runs_entry; DROP TABLE timer_receipts; DROP TABLE timer_plans; DROP INDEX IF EXISTS runs_active; DROP TABLE workflow_edits; PRAGMA user_version=5"); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()
	migrated, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer migrated.Close()
	got, err := migrated.Get(t.Context(), testOwner, w.ID)
	if err != nil || !reflect.DeepEqual(got, w) {
		t.Fatal("migration changed records", err)
	}
	if _, err = migrated.Edit(t.Context(), testOwner, w.ID, editRequest(got, "after-upgrade", editSet(nil, "/title", `"Migrated"`))); err != nil {
		t.Fatal(err)
	}
}
func TestIncrementalReviewKeepsRemoteFieldsAndRequiresOverlappingChoices(t *testing.T) {
	_, w, _ := editingFixture(t)
	base := w.Definition
	var local Definition
	_ = json.Unmarshal([]byte(jsonText(base)), &local)
	var remote Definition
	_ = json.Unmarshal([]byte(jsonText(base)), &remote)
	local.Nodes[0].Steps[0].Instruction = "Local instruction"
	remote.Title = "Remote title"
	review := ReviewDraft(remote, DraftReviewRequest{Base: base, Draft: local})
	if len(review.Conflicts) != 0 || review.Definition.Title != "Remote title" || review.Definition.Nodes[0].Steps[0].Instruction != "Local instruction" {
		t.Fatal(review)
	}
	remote.Nodes[0].Steps[0].Instruction = "Remote instruction"
	review = ReviewDraft(remote, DraftReviewRequest{Base: base, Draft: local})
	if len(review.Conflicts) != 1 || strings.Join(review.Conflicts[0].Target.NodePath, "/") != "first/work" {
		t.Fatal(review)
	}
	choice := review.Conflicts[0]
	review = ReviewDraft(remote, DraftReviewRequest{Base: base, Draft: local, Choices: []ConflictChoice{{Target: choice.Target, Path: choice.Path, Use: "saved"}}})
	if len(review.Conflicts) != 0 || review.Definition.Nodes[0].Steps[0].Instruction != "Remote instruction" {
		t.Fatal(review)
	}
}
func TestIncrementalReceiptFailureRollsBackDefinition(t *testing.T) {
	s, w, _ := editingFixture(t)
	if _, err := s.db.Exec(`CREATE TRIGGER reject_edit BEFORE INSERT ON workflow_edits BEGIN SELECT RAISE(ABORT,'fixture receipt failure'); END`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "rollback", editSet(nil, "/title", `"Must not persist"`))); err == nil {
		t.Fatal("expected rollback")
	}
	got, _ := s.Get(t.Context(), testOwner, w.ID)
	if !reflect.DeepEqual(got, w) {
		t.Fatal("definition escaped failed transaction")
	}
}
func TestIncrementalEditArrayRemovalCanBeUndone(t *testing.T) {
	s, w, _ := editingFixture(t)
	result, err := s.Edit(t.Context(), testOwner, w.ID, editRequest(w, "remove-array", EditOperation{Op: "remove", Target: EditTarget{NodePath: []string{"first", "work"}}, Path: "/parameters/list/1", Expect: &EditExpectation{Exists: true, Value: json.RawMessage(`2`)}}))
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.UndoEdit(t.Context(), testOwner, w.ID, UndoEditRequest{RequestID: "undo-array", ExpectedRevision: result.Revision, EditRequestID: "remove-array"})
	if err != nil {
		t.Fatal(err)
	}
	got, _ := s.Get(t.Context(), testOwner, w.ID)
	if !equalJSON(jsonValue(got.Definition), jsonValue(w.Definition)) {
		t.Fatal(got)
	}
}
