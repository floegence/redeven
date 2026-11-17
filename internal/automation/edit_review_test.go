package automation

import (
	"encoding/json"
	"reflect"
	"testing"
)

func reviewDefinition(t *testing.T, nodes string) Definition {
	t.Helper()
	var d Definition
	if err := json.Unmarshal([]byte(`{"format":2,"title":"Review","nodes":`+nodes+`}`), &d); err != nil {
		t.Fatal(err)
	}
	return d
}
func TestIncrementalReviewConcurrentStructure(t *testing.T) {
	base := reviewDefinition(t, `[{"id":"a","kind":"task","title":"A","instruction":"Base"},{"id":"b","kind":"task","title":"B"}]`)
	local := reviewDefinition(t, `[{"id":"a","kind":"task","title":"A","instruction":"Local"},{"id":"local","kind":"task","title":"Local addition"},{"id":"b","kind":"task","title":"B"}]`)
	saved := reviewDefinition(t, `[{"id":"a","kind":"task","title":"A","instruction":"Saved"},{"id":"remote","kind":"task","title":"Saved addition"},{"id":"b","kind":"task","title":"B"}]`)
	review := ReviewDraft(saved, DraftReviewRequest{Base: base, Draft: local})
	if len(review.Conflicts) != 1 || review.Conflicts[0].Path != "/instruction" || !reflect.DeepEqual(review.Conflicts[0].Target.NodePath, []string{"a"}) {
		t.Fatalf("expected only the overlapping instruction, got %#v", review.Conflicts)
	}
	conflict := review.Conflicts[0]
	review = ReviewDraft(saved, DraftReviewRequest{Base: base, Draft: local, Choices: []ConflictChoice{{Target: conflict.Target, Path: conflict.Path, Use: "saved"}}})
	if len(review.Conflicts) != 0 || len(review.Definition.Nodes) != 4 || review.Definition.Nodes[0].Instruction != "Saved" || review.Definition.Nodes[3].ID != "b" {
		t.Fatalf("independent additions were lost or misplaced: %s", jsonText(review))
	}
}
func TestIncrementalReviewOrderDoesNotReplaceMembers(t *testing.T) {
	base := reviewDefinition(t, `[{"id":"a"},{"id":"b"},{"id":"c"}]`)
	local := reviewDefinition(t, `[{"id":"b","instruction":"Local"},{"id":"a"},{"id":"local"},{"id":"c"}]`)
	saved := reviewDefinition(t, `[{"id":"a","title":"Saved title"},{"id":"c"},{"id":"remote"},{"id":"b"}]`)
	review := ReviewDraft(saved, DraftReviewRequest{Base: base, Draft: local})
	if len(review.Conflicts) != 1 || review.Conflicts[0].Kind != "order" {
		t.Fatalf("expected an order choice, got %s", jsonText(review.Conflicts))
	}
	for _, use := range []string{"saved", "draft"} {
		t.Run(use, func(t *testing.T) {
			review := ReviewDraft(saved, DraftReviewRequest{Base: base, Draft: local, Choices: []ConflictChoice{{Target: EditTarget{NodePath: []string{}}, Path: "/nodes", Use: use}}})
			if len(review.Conflicts) != 0 || len(review.Definition.Nodes) != 5 {
				t.Fatal(jsonText(review))
			}
			order := []string{}
			for _, n := range review.Definition.Nodes {
				if n.ID == "a" && n.Title != "Saved title" || n.ID == "b" && n.Instruction != "Local" {
					t.Fatal("order choice replaced content")
				}
				if n.ID == "a" || n.ID == "b" || n.ID == "c" {
					order = append(order, n.ID)
				}
			}
			want := []string{"a", "c", "b"}
			if use == "draft" {
				want = []string{"b", "a", "c"}
			}
			if !reflect.DeepEqual(order, want) {
				t.Fatal(order)
			}
		})
	}
}
func TestIncrementalReviewNestedAdditionsAndDeletion(t *testing.T) {
	base := reviewDefinition(t, `[{"id":"block","kind":"parallel","steps":[{"id":"a","instruction":"Base"},{"id":"b"}]}]`)
	local := reviewDefinition(t, `[{"id":"block","kind":"parallel","steps":[{"id":"b"},{"id":"l"}]}]`)
	saved := reviewDefinition(t, `[{"id":"block","kind":"parallel","steps":[{"id":"a","instruction":"Saved"},{"id":"b"},{"id":"r"}]}]`)
	review := ReviewDraft(saved, DraftReviewRequest{Base: base, Draft: local})
	if len(review.Conflicts) != 1 || !reflect.DeepEqual(review.Conflicts[0].Target.NodePath, []string{"block", "a"}) || review.Conflicts[0].After.Exists {
		t.Fatal(jsonText(review))
	}
	for _, use := range []string{"saved", "draft"} {
		c := review.Conflicts[0]
		result := ReviewDraft(saved, DraftReviewRequest{Base: base, Draft: local, Choices: []ConflictChoice{{Target: c.Target, Path: c.Path, Use: use}}})
		want := 4
		if use == "draft" {
			want = 3
		}
		if len(result.Conflicts) != 0 || len(result.Definition.Nodes[0].Steps) != want {
			t.Fatal(jsonText(result))
		}
	}
}
func TestIncrementalReviewEmptyCollections(t *testing.T) {
	for _, collection := range []string{"steps", "references"} {
		t.Run(collection, func(t *testing.T) {
			base := reviewDefinition(t, `[{"id":"a"}]`)
			local := reviewDefinition(t, `[{"id":"a","`+collection+`":[{"id":"local"}]}]`)
			saved := reviewDefinition(t, `[{"id":"a","`+collection+`":[{"id":"remote"}]}]`)
			result := ReviewDraft(saved, DraftReviewRequest{Base: base, Draft: local})
			if len(result.Conflicts) != 0 {
				t.Fatal(jsonText(result))
			}
			n := result.Definition.Nodes[0]
			if len(n.Steps)+len(n.References) != 2 {
				t.Fatal(jsonText(result))
			}
		})
	}
	base := reviewDefinition(t, `[{"id":"a","items":[{"id":"base"}]}]`)
	local := reviewDefinition(t, `[{"id":"a"}]`)
	saved := reviewDefinition(t, `[{"id":"a","items":[]}]`)
	result := ReviewDraft(saved, DraftReviewRequest{Base: base, Draft: local})
	if len(result.Conflicts) != 1 || result.Conflicts[0].Path != "/items" {
		t.Fatal("absent and empty items must retain their different execution semantics", jsonText(result))
	}
}
