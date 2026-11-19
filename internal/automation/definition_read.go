package automation

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

type DefinitionReadRequest struct {
	ValidateModels ModelValidator `json:"-"`
	RequestID      string         `json:"request_id,omitempty"`
	Offset         int            `json:"offset,omitempty"`
	Limit          int            `json:"limit,omitempty"`
	Revision       int64          `json:"revision,omitempty"`
	View           string         `json:"view,omitempty"`
	Target         EditTarget     `json:"target,omitempty"`
	Path           string         `json:"path,omitempty"`
	StartLine      int            `json:"start_line,omitempty"`
	LineCount      int            `json:"line_count,omitempty"`
}

type definitionArgumentError struct {
	cause                error
	code, field, message string
}

func (e definitionArgumentError) Error() string                { return e.message }
func (e definitionArgumentError) Unwrap() error                { return e.cause }
func (e definitionArgumentError) InvalidArgumentsCode() string { return e.code }
func (e definitionArgumentError) InvalidArgumentsMeta() map[string]any {
	return map[string]any{"field": e.field}
}

// ReadDefinition pins every partial read to a single current revision. It never
// presents an excerpt as a complete field or mixes revisions between pages.
func (s *Store) ReadDefinition(ctx context.Context, o Owner, id string, req DefinitionReadRequest) (map[string]any, error) {
	if req.Offset < 0 || req.Limit < 0 || req.Limit > 50 || req.Revision < 0 || req.StartLine < 0 || req.LineCount < 0 || req.LineCount > 500 {
		return nil, ErrInvalid
	}
	w, err := s.Get(ctx, o, id)
	if err != nil {
		return nil, err
	}
	if req.RequestID != "" && req.View != "changes" {
		return nil, definitionArgumentError{ErrInvalid, "automation.read.unexpected_receipt_id", "request_id", `Omit request_id when reading the draft. Use {} for its outline. Only view="changes" takes an existing edit receipt ID.`}
	}
	if req.View != "changes" && req.Revision != 0 && req.Revision != w.Revision {
		return nil, ErrConflict
	}
	w.Definition.WorkingDirectory = "" // Retired configuration is never designer context.
	result := map[string]any{"workflow_id": w.ID, "revision": w.Revision, "format": w.Definition.Format}
	if req.View == "changes" {
		if req.RequestID == "" {
			return nil, definitionArgumentError{ErrInvalid, "automation.read.missing_receipt_id", "request_id", `For view="changes", supply the request_id returned by the edit whose changes you want to inspect.`}
		}
		receipt, e := s.EditReceipt(ctx, o, id, req.RequestID)
		if errors.Is(e, ErrNotFound) {
			return nil, definitionArgumentError{ErrNotFound, "automation.read.receipt_not_found", "request_id", "No edit receipt with that request_id was found in this workflow. Use the request_id returned by the intended edit, or read the current draft with {}."}
		}
		if e != nil {
			return nil, e
		}
		if req.Path != "" {
			if req.Offset >= len(receipt.Changes) || (req.Path != "/before" && req.Path != "/after") {
				return nil, ErrInvalid
			}
			field := receipt.Changes[req.Offset].Before
			if req.Path == "/after" {
				field = receipt.Changes[req.Offset].After
			}
			var value any
			if field.Exists {
				if e := decodeEditJSON(field.Value, &value); e != nil {
					return nil, e
				}
			}
			text, ok := value.(string)
			encoding := "text"
			if !ok {
				raw, _ := json.MarshalIndent(value, "", "  ")
				text = string(raw)
				encoding = "json"
			}
			lines := strings.SplitAfter(text, "\n")
			start := req.StartLine
			if start == 0 {
				start = 1
			}
			count := req.LineCount
			if count == 0 {
				count = 100
			}
			if start > len(lines) {
				return nil, ErrInvalid
			}
			end := min(start-1+count, len(lines))
			segment := strings.Join(lines[start-1:end], "")
			if len(segment) > 60000 {
				return nil, fmt.Errorf("%w: requested lines exceed 60000 bytes", ErrInvalid)
			}
			return map[string]any{"request_id": receipt.RequestID, "revision": receipt.Revision, "exists": field.Exists, "value": segment, "encoding": encoding, "start_line": start, "end_line": end, "total_lines": len(lines), "has_more": end < len(lines), "complete": start == 1 && end == len(lines)}, nil
		}
		limit := req.Limit
		if limit == 0 {
			limit = 10
		}
		if req.Offset > len(receipt.Changes) {
			return nil, ErrInvalid
		}
		end := min(req.Offset+limit, len(receipt.Changes))
		result["request_id"] = receipt.RequestID
		result["validation"] = receipt.Validation
		result["revision"] = receipt.Revision
		result["base_revision"] = receipt.BaseRevision
		result["changes"] = receipt.Changes[req.Offset:end]
		result["next_offset"] = end
		result["has_more"] = end < len(receipt.Changes)
		if len(jsonText(result)) > 65536 {
			return nil, fmt.Errorf("%w: change page exceeds 65536 bytes; reduce limit or read current scoped fields", ErrInvalid)
		}
		return result, nil
	}
	if (req.Offset != 0 || req.Limit != 0) && req.View != "" && req.View != "outline" && req.View != "field" {
		return nil, ErrInvalid
	}
	issues := w.Definition.Validate()
	if req.ValidateModels != nil {
		issues = append(issues, req.ValidateModels(w.Definition)...)
	}
	result["validation"] = issues
	switch req.View {
	case "", "outline":
		if req.Target.Member != nil || req.Path != "" || req.StartLine != 0 || req.LineCount != 0 {
			return nil, ErrInvalid
		}
		loc, e := locateTarget(jsonValue(w.Definition).(map[string]any), req.Target)
		if e != nil {
			return nil, fmt.Errorf("%w: %s", ErrInvalid, e)
		}
		owner := loc.value.(map[string]any)
		collection := "nodes"
		if len(req.Target.NodePath) > 0 {
			collection = "steps"
		}
		entries := []map[string]any{}
		var walk func([]any, []string)
		walk = func(nodes []any, scope []string) {
			for _, raw := range nodes {
				node := raw.(map[string]any)
				id, _ := node["id"].(string)
				path := append(append([]string{}, scope...), id)
				entry := map[string]any{"node_path": path}
				for _, key := range []string{"id", "title", "kind", "depends_on", "branches", "items_from", "model", "reasoning_level", "attachment_ids"} {
					if v, ok := node[key]; ok {
						entry[key] = v
					}
				}
				for _, key := range []string{"steps", "references", "items"} {
					if list, ok := node[key].([]any); ok {
						entry[key+"_count"] = len(list)
					}
				}
				entries = append(entries, entry)
				if children, ok := node["steps"].([]any); ok {
					walk(children, path)
				}
			}
		}
		if nodes, ok := owner[collection].([]any); ok {
			walk(nodes, req.Target.NodePath)
		}
		limit := req.Limit
		if limit == 0 {
			limit = 50
		}
		if req.Offset > len(entries) {
			return nil, ErrInvalid
		}
		end := min(req.Offset+limit, len(entries))
		result["title"] = w.Definition.Title
		result["node_outline"] = entries[req.Offset:end]
		result["total_nodes"] = len(entries)
		result["next_offset"] = end
		result["has_more"] = end < len(entries)
		result["complete"] = req.Offset == 0 && end == len(entries)
		result["definition_fields"] = map[string]any{"model": w.Definition.Model, "reasoning_level": w.Definition.ReasoningLevel, "attachments_count": len(w.Definition.Attachments), "max_concurrent": w.Definition.MaxConcurrent, "timeout_seconds": w.Definition.TimeoutSeconds, "allow_partial": w.Definition.AllowPartial, "references_count": len(w.Definition.References), "goal_path": "/goal", "input_schema_path": "/input_schema"}
	case "full":
		if len(req.Target.NodePath) > 0 || req.Target.Member != nil || req.Path != "" || req.StartLine != 0 || req.LineCount != 0 {
			return nil, ErrInvalid
		}
		result["definition"] = w.Definition
	case "field", "node":
		loc, e := locateTarget(jsonValue(w.Definition).(map[string]any), req.Target)
		if e != nil {
			return nil, fmt.Errorf("%w: %s", ErrInvalid, e)
		}
		if req.View == "node" && req.Path != "" {
			return nil, ErrInvalid
		}
		loc, _, e = locateField(loc, req.Path)
		if e != nil {
			return nil, fmt.Errorf("%w: %s", ErrInvalid, e)
		}
		result["target"] = req.Target
		result["path"] = req.Path
		result["exists"] = loc.exists
		if req.Offset != 0 || req.Limit != 0 {
			values, ok := loc.value.([]any)
			if !ok || req.View != "field" || req.StartLine != 0 || req.LineCount != 0 {
				return nil, ErrInvalid
			}
			if req.Offset > len(values) {
				return nil, ErrInvalid
			}
			limit := req.Limit
			if limit == 0 {
				limit = 50
			}
			end := min(req.Offset+limit, len(values))
			result["value"] = values[req.Offset:end]
			result["total_items"] = len(values)
			result["next_offset"] = end
			result["has_more"] = end < len(values)
			result["complete"] = req.Offset == 0 && end == len(values)
		} else if req.StartLine != 0 || req.LineCount != 0 {
			text, ok := loc.value.(string)
			if !ok || req.View != "field" {
				return nil, ErrInvalid
			}
			lines := strings.SplitAfter(text, "\n")
			start := req.StartLine
			if start == 0 {
				start = 1
			}
			count := req.LineCount
			if count == 0 {
				count = 200
			}
			if start > len(lines) {
				return nil, ErrInvalid
			}
			end := min(start-1+count, len(lines))
			result["value"] = strings.Join(lines[start-1:end], "")
			result["start_line"] = start
			result["end_line"] = end
			result["total_lines"] = len(lines)
			result["has_more"] = end < len(lines)
			result["complete"] = start == 1 && end == len(lines)
		} else {
			result["value"] = loc.value
			result["complete"] = true
		}
	default:
		return nil, ErrInvalid
	}
	raw, _ := json.Marshal(result)
	if len(raw) > 65536 {
		return nil, fmt.Errorf("%w: read exceeds 65536 bytes; select a field or a bounded line range", ErrInvalid)
	}
	return result, nil
}
