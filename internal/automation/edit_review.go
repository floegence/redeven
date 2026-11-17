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
		structural := target.Member == nil && (path == "/nodes" || path == "/steps" || path == "/items" || path == "/references")
		// Absent items means one execution, while [] means none. Other identity
		// collections can compose concurrent first insertions from an empty base.
		if structural && path != "/items" {
			if !bx || base == nil {
				ba, baok = []any{}, true
			}
			if !lx || local == nil {
				la, laok = []any{}, true
			}
			if !rx || remote == nil {
				ra, raok = []any{}, true
			}
		}
		if structural && baok && laok && raok {
			b, l, r := reviewMembers(ba), reviewMembers(la), reviewMembers(ra)
			all := reviewWeave(reviewIDs(ba), reviewIDs(la))
			all = reviewWeave(all, reviewIDs(ra))
			members := map[string]any{}
			for _, id := range all {
				next := target
				if path == "/nodes" || path == "/steps" {
					next.NodePath = append(append([]string{}, target.NodePath...), id)
				} else {
					next.Member = &EditMember{Collection: path[1:], ID: id}
				}
				bv, be := b[id]
				lv, le := l[id]
				rv, re := r[id]
				if v, exists := merge(bv, be, lv, le, rv, re, next, ""); exists {
					members[id] = v
				}
			}
			// Order choices affect only placement, never merged member content.
			shared := map[string]any{}
			for id := range members {
				if _, le := l[id]; le {
					if _, re := r[id]; re {
						shared[id] = true
					}
				}
			}
			bo, lo, ro := reviewFilter(reviewIDs(ba), shared), reviewFilter(reviewIDs(la), shared), reviewFilter(reviewIDs(ra), shared)
			order, other := reviewIDs(la), reviewIDs(ra)
			if reflect.DeepEqual(lo, bo) {
				order, other = other, order
			} else if !reflect.DeepEqual(ro, bo) && !reflect.DeepEqual(lo, ro) {
				selected := ""
				for _, choice := range req.Choices {
					if reflect.DeepEqual(choice.Target, target) && choice.Path == path {
						selected = choice.Use
					}
				}
				if selected == "saved" {
					order, other = other, order
				} else if selected != "draft" {
					conflicts = append(conflicts, DefinitionChange{Target: target, Path: path, Kind: "order", Before: expectation(ro, true), After: expectation(lo, true)})
				}
			}
			out := []any{}
			for _, id := range reviewWeave(reviewFilter(order, members), reviewFilter(other, members)) {
				out = append(out, members[id])
			}
			return out, true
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

func reviewMembers(values []any) map[string]any {
	out := map[string]any{}
	for _, value := range values {
		out[memberID(value)] = value
	}
	return out
}
func reviewIDs(values []any) []string {
	out := []string{}
	for _, value := range values {
		out = append(out, memberID(value))
	}
	return out
}
func reviewFilter(order []string, members map[string]any) []string {
	out := []string{}
	for _, id := range order {
		if _, ok := members[id]; ok {
			out = append(out, id)
		}
	}
	return out
}

// Keep the selected order; insert members unique to the other side before their
// next surviving anchor. Concurrent insertions at the same anchor stay stable.
func reviewWeave(order, other []string) []string {
	out := append([]string{}, order...)
	seen := map[string]bool{}
	for _, id := range out {
		seen[id] = true
	}
	pending := []string{}
	for _, id := range other {
		if !seen[id] {
			pending = append(pending, id)
			seen[id] = true
			continue
		}
		if len(pending) == 0 {
			continue
		}
		for i, anchor := range out {
			if anchor == id {
				out = append(out[:i], append(pending, out[i:]...)...)
				break
			}
		}
		pending = nil
	}
	return append(out, pending...)
}
