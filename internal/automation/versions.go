package automation

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"time"
)

// VersionHistory pages immutable publications without loading their definitions.
type VersionSummary struct {
	Version     int64     `json:"version"`
	Title       string    `json:"title"`
	PublishedAt time.Time `json:"published_at"`
}
type VersionHistory struct {
	Items      []VersionSummary `json:"items"`
	NextBefore int64            `json:"next_before,omitempty"`
}

func (s *Store) Versions(ctx context.Context, o Owner, id string, before int64) (VersionHistory, error) {
	out := VersionHistory{Items: []VersionSummary{}}
	if _, err := s.Get(ctx, o, id); err != nil {
		return out, err
	}
	if before < 0 {
		return out, ErrInvalid
	}
	rows, err := s.db.QueryContext(ctx, `SELECT version,json_extract(body,'$.definition.title'),json_extract(body,'$.published_at') FROM publications WHERE workflow_id=? AND (?=0 OR version<?) ORDER BY version DESC LIMIT 31`, id, before, before)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var v VersionSummary
		var at string
		if err = rows.Scan(&v.Version, &v.Title, &at); err != nil {
			return out, err
		}
		if v.PublishedAt, err = time.Parse(time.RFC3339Nano, at); err != nil {
			return out, err
		}
		if len(out.Items) == 30 {
			out.NextBefore = out.Items[29].Version
			break
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}

type RestoreVersionRequest struct {
	RequestID        string `json:"request_id"`
	ExpectedRevision int64  `json:"expected_revision"`
	Version          int64  `json:"version"`
}

// RestoreVersion creates a guarded, undoable draft edit. Publications, grants,
// trigger plans and admitted runs are never changed by restoration.
func (s *Store) RestoreVersion(ctx context.Context, o Owner, id string, req RestoreVersionRequest) (EditReceipt, error) {
	p, err := s.Publication(ctx, o, id, req.Version)
	if err != nil {
		return EditReceipt{}, err
	}
	if p.Definition.Format != FlowFormat {
		return EditReceipt{}, ErrInvalid
	}
	w, err := s.Get(ctx, o, id)
	if err != nil {
		return EditReceipt{}, err
	}
	p.Definition.OutputDirectory = "" // Retired host placement is never restored into an editable draft.
	p.Definition.WorkingDirectory = ""
	before := jsonValue(w.Definition).(map[string]any)
	after := jsonValue(p.Definition).(map[string]any)
	keys := map[string]bool{}
	for k := range before {
		keys[k] = true
	}
	for k := range after {
		keys[k] = true
	}
	ordered := make([]string, 0, len(keys))
	for k := range keys {
		ordered = append(ordered, k)
	}
	sort.Strings(ordered)
	ops := make([]EditOperation, 0, len(keys))
	for _, k := range ordered {
		v, exists := after[k]
		old, had := before[k]
		if exists == had && equalJSON(old, v) {
			continue
		}
		ops = append(ops, EditOperation{Op: "restore_field", Target: EditTarget{NodePath: []string{}}, Path: "/" + pointerKey(k), Value: json.RawMessage(jsonText(v)), OldString: fmt.Sprint(exists)})
	}
	if len(ops) == 0 {
		ops = append(ops, EditOperation{Op: "set", Target: EditTarget{NodePath: []string{}}, Path: "/title", Value: json.RawMessage(jsonText(p.Definition.Title))})
	}
	return s.edit(ctx, o, id, EditRequest{restoreVersion: req.Version, RequestID: req.RequestID, ExpectedRevision: req.ExpectedRevision, Summary: fmt.Sprintf("Restore version %d", req.Version), Operations: ops}, true, stableID("restore_version", jsonText(req)))
}
