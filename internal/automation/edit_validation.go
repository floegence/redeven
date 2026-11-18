package automation

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
)

func validateEditOperation(op EditOperation) error {
	if len(op.Target.NodePath) > 7 || op.Target.NodePath == nil {
		return fmt.Errorf("node_path is required")
	}
	if op.Op != "move" && op.Destination != nil || op.Op != "insert" && op.BeforeID != "" {
		return fmt.Errorf("unexpected structural arguments")
	}
	if op.Op != "replace_text" && (op.OldString != "" || op.NewString != "") {
		return fmt.Errorf("text arguments require replace_text")
	}
	if op.Op != "set" && op.Op != "insert" && len(op.Value) > 0 {
		return fmt.Errorf("value requires set or insert")
	}
	if op.Op == "set" && (op.Path == "/references" || op.Path == "/attachments" || op.Path == "/attachment_ids" || op.Path == "/depends_on" || op.Path == "/items") && op.Target.Member == nil {
		var value any
		if decodeEditJSON(op.Value, &value) != nil {
			return fmt.Errorf("invalid value")
		}
		if list, ok := value.([]any); !ok || len(list) > 0 {
			return fmt.Errorf("use member operations for identity collections; only an explicit empty array may be assigned")
		}
	}
	if op.Op == "insert" {
		var value any
		if decodeEditJSON(op.Value, &value) != nil {
			return fmt.Errorf("invalid inserted value")
		}
		if op.Path == "/nodes" || op.Path == "/steps" {
			if err := checkAuthoredNode(value); err != nil {
				return err
			}
		}
		if op.Path == "/references" || op.Path == "/attachments" {
			if err := checkAuthoredReference(value); err != nil {
				return err
			}
		}
	}
	return nil
}
func checkAuthoredReference(v any) error {
	obj, ok := v.(map[string]any)
	if !ok {
		return fmt.Errorf("reference must be an object")
	}
	for _, key := range []string{"content", "digest"} {
		if _, ok := obj[key]; ok {
			return fmt.Errorf("captured reference fields are read-only")
		}
	}
	return nil
}
func checkAuthoredNode(v any) error {
	obj, ok := v.(map[string]any)
	if !ok {
		return fmt.Errorf("node must be an object")
	}
	for _, key := range []string{"origin", "groups", "assigned_item", "iteration"} {
		if _, ok := obj[key]; ok {
			return fmt.Errorf("runtime fields are read-only")
		}
	}
	if refs, ok := obj["references"].([]any); ok {
		for _, ref := range refs {
			if err := checkAuthoredReference(ref); err != nil {
				return err
			}
		}
	}
	if nodes, ok := obj["steps"].([]any); ok {
		for _, node := range nodes {
			if err := checkAuthoredNode(node); err != nil {
				return err
			}
		}
	}
	return nil
}
func preserveRaw(before json.RawMessage, after *json.RawMessage) {
	var a, b any
	if len(before) > 0 && decodeEditJSON(before, &a) == nil && decodeEditJSON(*after, &b) == nil && equalJSON(a, b) {
		*after = before
	}
}
func preserveUnchangedJSON(before Definition, after *Definition) {
	preserveRaw(before.InputSchema, &after.InputSchema)
	var walk func([]Node, []Node)
	walk = func(a, b []Node) {
		for i := range b {
			for _, old := range a {
				if old.ID != b[i].ID {
					continue
				}
				n := &b[i]
				preserveRaw(old.Parameters, &n.Parameters)
				preserveRaw(old.OutputSchema, &n.OutputSchema)
				if old.Condition != nil && n.Condition != nil {
					preserveRaw(old.Condition.Equals, &n.Condition.Equals)
				}
				if old.Trigger != nil && n.Trigger != nil {
					preserveRaw(old.Trigger.Input, &n.Trigger.Input)
				}
				if old.Loop != nil && n.Loop != nil && old.Loop.Until != nil && n.Loop.Until != nil {
					preserveRaw(old.Loop.Until.Equals, &n.Loop.Until.Equals)
				}
				for j := range n.Items {
					for _, item := range old.Items {
						if item.ID == n.Items[j].ID {
							preserveRaw(item.Data, &n.Items[j].Data)
						}
					}
				}
				walk(old.Steps, n.Steps)
				break
			}
		}
	}
	walk(before.Nodes, after.Nodes)
}
func describeMoves(changes []DefinitionChange, ops []EditOperation, before, after Definition) []DefinitionChange {
	for _, op := range ops {
		if op.Op != "move" || op.Destination == nil {
			continue
		}
		from := op.Target
		to := op.Destination.Target
		if from.Member != nil {
			member := *from.Member
			member.Collection = strings.TrimPrefix(op.Destination.Path, "/")
			to.Member = &member
		} else if len(from.NodePath) > 0 {
			to.NodePath = append(append([]string{}, to.NodePath...), from.NodePath[len(from.NodePath)-1])
		} else {
			continue
		}
		if reflect.DeepEqual(from, to) {
			continue
		}
		left, e1 := locateTarget(jsonValue(before).(map[string]any), from)
		right, e2 := locateTarget(jsonValue(after).(map[string]any), to)
		_, stillThere := locateTarget(jsonValue(after).(map[string]any), from)
		if e1 != nil || e2 != nil || stillThere == nil {
			continue
		}
		filtered := changes[:0]
		for _, change := range changes {
			if change.Path == "" && (reflect.DeepEqual(change.Target, from) && change.Kind == "removed" || reflect.DeepEqual(change.Target, to) && change.Kind == "added") {
				continue
			}
			filtered = append(filtered, change)
		}
		changes = append(filtered, DefinitionChange{Target: to, From: &from, Path: "", Kind: "moved", Before: expectation(left.value, true), After: expectation(right.value, true)})
	}
	return changes
}
