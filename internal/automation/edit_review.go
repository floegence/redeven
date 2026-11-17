package automation

import (
	"reflect"
	"sort"
)

// Review never writes. Disjoint field changes are composed for explicit review;
// overlapping choices remain unresolved until the user selects a side.
type ConflictChoice struct {
	Target EditTarget `json:"target"`
	Path   string     `json:"path"`
	Use    string     `json:"use"`
}
type DraftReviewRequest struct {
	ExpectedRevision int64            `json:"expected_revision"`
	Base             Definition       `json:"base"`
	Draft            Definition       `json:"draft"`
	Choices          []ConflictChoice `json:"choices,omitempty"`
}
type DraftReview struct {
	Definition Definition         `json:"definition"`
	Changes    []DefinitionChange `json:"changes"`
	Conflicts  []DefinitionChange `json:"conflicts"`
}

func ReviewDraft(saved Definition, req DraftReviewRequest) DraftReview {
	conflicts := []DefinitionChange{}
	var merge func(any, bool, any, bool, any, bool, EditTarget, string) (any, bool)
	merge = func(base any, bx bool, local any, lx bool, remote any, rx bool, target EditTarget, path string) (any, bool) {
		if bx == lx && equalJSON(base, local) {
			return remote, rx
		}
		if bx == rx && equalJSON(base, remote) || lx == rx && equalJSON(local, remote) {
			return local, lx
		}
		bm, bok := base.(map[string]any)
		lm, lok := local.(map[string]any)
		rm, rok := remote.(map[string]any)
		if bx && lx && rx && bok && lok && rok {
			out := map[string]any{}
			keys := map[string]bool{}
			for k := range bm {
				keys[k] = true
			}
			for k := range lm {
				keys[k] = true
			}
			for k := range rm {
				keys[k] = true
			}
			ordered := []string{}
			for k := range keys {
				ordered = append(ordered, k)
			}
			sort.Strings(ordered)
			for _, k := range ordered {
				b, be := bm[k]
				l, le := lm[k]
				r, re := rm[k]
				v, exists := merge(b, be, l, le, r, re, target, path+"/"+pointerKey(k))
				if exists {
					out[k] = v
				}
			}
			return out, true
		}
		ba, baok := base.([]any)
		la, laok := local.([]any)
		ra, raok := remote.([]any)
		if bx && lx && rx && baok && laok && raok && target.Member == nil && (path == "/nodes" || path == "/steps" || path == "/items" || path == "/references") {
			ids := func(values []any) []string {
				out := []string{}
				for _, v := range values {
					out = append(out, memberID(v))
				}
				return out
			}
			// Reordering plus concurrent changes needs explicit review of the collection.
			if reflect.DeepEqual(ids(ba), ids(la)) || reflect.DeepEqual(ids(ba), ids(ra)) {
				b, l, r := map[string]any{}, map[string]any{}, map[string]any{}
				for _, v := range ba {
					b[memberID(v)] = v
				}
				for _, v := range la {
					l[memberID(v)] = v
				}
				for _, v := range ra {
					r[memberID(v)] = v
				}
				order := ids(la)
				if reflect.DeepEqual(ids(ba), ids(la)) {
					order = ids(ra)
				}
				for _, id := range append(ids(la), ids(ra)...) {
					found := false
					for _, v := range order {
						found = found || v == id
					}
					if !found {
						order = append(order, id)
					}
				}
				out := []any{}
				for _, id := range order {
					next := target
					if path == "/nodes" || path == "/steps" {
						next.NodePath = append(append([]string{}, target.NodePath...), id)
					} else {
						next.Member = &EditMember{Collection: path[1:], ID: id}
					}
					bv, be := b[id]
					lv, le := l[id]
					rv, re := r[id]
					v, exists := merge(bv, be, lv, le, rv, re, next, "")
					if exists {
						out = append(out, v)
					}
				}
				return out, true
			}
		}
		for _, choice := range req.Choices {
			if reflect.DeepEqual(choice.Target, target) && choice.Path == path {
				if choice.Use == "saved" {
					return remote, rx
				}
				if choice.Use == "draft" {
					return local, lx
				}
			}
		}
		conflicts = append(conflicts, DefinitionChange{Target: target, Path: path, Kind: "modified", Before: expectation(remote, rx), After: expectation(local, lx)})
		return local, lx
	}
	value, _ := merge(jsonValue(req.Base), true, jsonValue(req.Draft), true, jsonValue(saved), true, EditTarget{NodePath: []string{}}, "")
	var candidate Definition
	_ = decodeEditJSON([]byte(jsonText(value)), &candidate)
	return DraftReview{Definition: candidate, Changes: DiffDefinitions(saved, candidate), Conflicts: conflicts}
}
