package ai

import (
	"bytes"
	"encoding/json"
	"fmt"

	"github.com/floegence/redeven/internal/automation"
)

func automationEditSchemas() (map[string]any, map[string]any) {
	text := map[string]any{"type": "string"}
	object := func(props map[string]any, required ...string) map[string]any {
		return map[string]any{"type": "object", "properties": props, "required": required, "additionalProperties": false}
	}
	target := object(map[string]any{
		"node_path": map[string]any{"type": "array", "items": text, "maxItems": 7, "description": "Local node IDs from outermost block to target; [] targets workflow properties."},
		"member":    object(map[string]any{"collection": map[string]any{"type": "string", "enum": []string{"references", "items", "depends_on", "attachments", "attachment_ids"}}, "id": text, "value": text}, "collection"),
	}, "node_path")
	expectation := object(map[string]any{"exists": map[string]any{"type": "boolean"}, "value_json": map[string]any{"type": "string", "description": "One complete JSON value as text; preserve number precision. Strings include their JSON quotes."}}, "exists")
	operation := object(map[string]any{
		"op": map[string]any{"type": "string", "enum": []string{"set", "replace_text", "insert", "remove", "move"}}, "target": target,
		"path":       map[string]any{"type": "string", "description": "JSON Pointer relative to target. Use member IDs for identity collections. Node removal/move has empty path."},
		"value_json": map[string]any{"type": "string", "description": "One complete JSON value as text; preserve number precision. Strings include their JSON quotes."}, "old_string": text, "new_string": text, "before_id": text, "expect": expectation,
		"destination": object(map[string]any{"target": target, "path": text, "before_id": text}, "target", "path"),
	}, "op", "target")
	return target, operation
}
func decodeAutomationArgs(args map[string]any, out any) error {
	raw, err := json.Marshal(args)
	if err != nil {
		return err
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	decoder.DisallowUnknownFields()
	return decoder.Decode(out)
}

// JSON value strings match the published runtime's portable tool-schema subset.
// Only this thin tool adapter differs from the typed HTTP operation contract.
func decodeAutomationEditArgs(args map[string]any, out *automation.EditRequest) error {
	var wire map[string]any
	if err := decodeAutomationArgs(args, &wire); err != nil {
		return err
	}
	operations, ok := wire["operations"].([]any)
	if !ok {
		return automation.ErrInvalid
	}
	convert := func(value map[string]any) error {
		if _, exists := value["value"]; exists {
			return fmt.Errorf("%w: use value_json for tool values", automation.ErrInvalid)
		}
		raw, present := value["value_json"]
		if !present {
			return nil
		}
		text, ok := raw.(string)
		if !ok || !json.Valid([]byte(text)) {
			return fmt.Errorf("%w: value_json must contain exactly one JSON value", automation.ErrInvalid)
		}
		delete(value, "value_json")
		value["value"] = json.RawMessage(text)
		return nil
	}
	for _, value := range operations {
		operation, ok := value.(map[string]any)
		if !ok {
			return automation.ErrInvalid
		}
		if err := convert(operation); err != nil {
			return err
		}
		if expected, present := operation["expect"]; present {
			obj, ok := expected.(map[string]any)
			if !ok {
				return automation.ErrInvalid
			}
			if err := convert(obj); err != nil {
				return err
			}
		}
	}
	return decodeAutomationArgs(wire, out)
}
