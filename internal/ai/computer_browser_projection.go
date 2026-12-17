package ai

import (
	"crypto/rand"
	"encoding/binary"
	"strconv"
	"strings"
	"sync/atomic"
)

// A decimal handle is inexpensive to tokenize. Allocate disjoint ranges across
// live scripts, with a randomized starting point on runtime restart. Handles are
// only a dictionary for the current projection, never a substitute for AX identity.
var browserViewSequence = func() *atomic.Uint64 {
	var seed [8]byte
	rand.Read(seed[:])
	n := new(atomic.Uint64)
	n.Store(binary.BigEndian.Uint64(seed[:]) >> 16)
	return n
}()

func (v *computerObservationOutput) resolveBrowserRefs(operation map[string]any) bool {
	selector, _ := operation["selector"].(map[string]any)
	for _, fields := range []map[string]any{operation, selector} {
		for _, key := range []string{"ref", "root_ref"} {
			ref, _ := fields[key].(string)
			if !strings.HasPrefix(ref, "e") || len(ref) < 2 || ref[1] < '0' || ref[1] > '9' {
				continue
			}
			original, ok := v.refs[ref]
			if !ok {
				return false
			}
			fields[key] = original
		}
	}
	return true
}

// A text leaf that exactly echoes its parent contributes no additional label.
// Keep even empty values, explicit false states, frame boundaries and loss flags.
func browserEcho(n, parent map[string]any) bool {
	if parent == nil || n["role"] != "text" || anyToString(n["name"]) == "" || n["name"] != parent["name"] || len(toAnySlice(n["child_refs"])) != 0 {
		return false
	}
	for _, key := range []string{"frame_id", "frame_document_id"} {
		if n[key] != parent[key] {
			return false
		}
	}
	for _, key := range []string{"description", "value", "name_truncated", "value_truncated", "description_truncated", "children_truncated"} {
		if _, ok := n[key]; ok {
			return false
		}
	}
	states, _ := n["states"].(map[string]any)
	return len(states) == 0 && parent["name_truncated"] != true
}

func (v *computerObservationOutput) renderBrowser(value any, full bool) any {
	v.refs = nil
	current, ok := value.(map[string]any)
	if !ok || full || current["semantic_schema_version"] != nil {
		return v.render(value, "", full)
	}
	byRef, ok := computerObservationNodes(current)
	if !ok {
		return value
	}
	ordered, ok := computerObservationOrder(toAnySlice(current["nodes"]))
	if !ok {
		return value
	}
	first := browserViewSequence.Add(uint64(len(ordered))) - uint64(len(ordered))
	view := cloneAnyMap(current)
	names := make(map[string]string, len(ordered))
	children := map[string][]any{}
	for i, n := range ordered {
		ref, parent := anyToString(n["ref"]), anyToString(n["parent_ref"])
		p, _ := byRef[parent].(map[string]any)
		if ref != current["focus_ref"] && ref != current["root_ref"] && browserEcho(n, p) {
			continue
		}
		names[ref] = "e" + strconv.FormatUint(first+uint64(i), 10)
		children[parent] = append(children[parent], names[ref])
	}
	var nodes []any
	original := make(map[string]string, len(names))
	for _, n := range ordered {
		ref, parent := anyToString(n["ref"]), anyToString(n["parent_ref"])
		alias := names[ref]
		if alias == "" {
			continue
		}
		item := cloneAnyMap(n)
		item["ref"] = alias
		item["child_refs"] = children[ref]
		original[alias] = ref
		if parent != "" {
			if names[parent] == "" {
				return v.render(value, "", false)
			}
			item["parent_ref"] = names[parent]
		}
		nodes = append(nodes, item)
	}
	for _, key := range []string{"focus_ref", "root_ref"} {
		if alias := names[anyToString(view[key])]; alias != "" {
			view[key] = alias
		}
	}
	if folded := len(ordered) - len(nodes); folded > 0 {
		view["folded_text"] = folded
	}
	view["nodes"] = nodes
	compact := compactComputerObservation(view)
	v.refs = make(map[string]string)
	for _, raw := range toAnySlice(compact["nodes"]) {
		alias := anyToString(raw.(map[string]any)["ref"])
		v.refs[alias] = original[alias]
	}
	compact["format"] = "full"
	return computerObservationPresentation(compact)
}
