package ai

import (
	"encoding/json"
	"testing"

	fltools "github.com/floegence/floret/v7/tools"
)

func TestFileReadManyActivityListsFilesAndObservedRanges(t *testing.T) {
	data := map[string]any{"files": []any{
		map[string]any{"path": "src/main.go", "result": map[string]any{"file_path": "/workspace/src/main.go", "content": "private file contents", "line_offset": 12, "line_count": 3, "truncated": true}},
		map[string]any{"path": "single.txt", "result": map[string]any{"line_offset": 7, "line_count": 1, "content": "private line"}},
		map[string]any{"path": "empty.txt", "result": map[string]any{"line_offset": 1, "line_count": 0}},
		map[string]any{"path": "unknown.txt", "result": map[string]any{"content": "unknown range"}},
		map[string]any{"path": "missing.txt", "error": "File not found"},
	}}
	before, _ := json.Marshal(data)
	activity, err := floretActivityForToolResult(nil, ToolResult{ToolName: "file_read_many", Status: toolResultStatusSuccess, Data: data})
	if err != nil {
		t.Fatal(err)
	}
	rows := activity.Payload.(fltools.StructuredActivityPayload).Rows
	if len(rows) != 5 {
		t.Fatalf("file list=%+v", rows)
	}
	for i, want := range []struct{ title, meta, content string }{
		{"main.go", "12–14", ""}, {"single.txt", "7", ""}, {"empty.txt", "", ""}, {"unknown.txt", "", ""}, {"missing.txt", "", "File not found"},
	} {
		row := rows[i]
		if row.Title != want.title || row.Meta != want.meta || row.Content != want.content || row.Format != fltools.StructuredActivityRowFormatText || row.Language != "" || row.Truncated {
			t.Errorf("row %d=%+v, want %+v", i, row, want)
		}
	}
	if rows[0].Target == nil || rows[0].Target.Path != "/workspace/src/main.go" || rows[4].Target != nil {
		t.Fatalf("file navigation facts changed: %+v", rows)
	}
	after, _ := json.Marshal(data)
	if string(before) != string(after) {
		t.Fatal("presentation mutated canonical tool data")
	}
}

func TestFileReadManyActivityDoesNotInventRanges(t *testing.T) {
	for _, result := range []map[string]any{
		{"line_offset": 0, "line_count": 5},
		{"line_offset": 5, "line_count": -1},
		{"line_offset": 5},
		{"line_count": 5},
	} {
		rows := structuredToolResults("file_read_many", map[string]any{"files": []any{map[string]any{"path": "note.txt", "result": result}}}, nil)
		if len(rows) != 1 || rows[0].Meta != "" {
			t.Fatalf("invented range: %+v", rows)
		}
	}
}

func TestFileReadManyHistoricalCodeRowsRetainExactTargetProof(t *testing.T) {
	for _, content := range []string{"saved content", "different content"} {
		activity := &fltools.ActivityPresentation{Renderer: fltools.ActivityRendererStructured, Payload: fltools.StructuredActivityPayload{Rows: []fltools.StructuredActivityRow{
			{Title: "note.txt", Content: content, Format: fltools.StructuredActivityRowFormatCode, Language: "text", Truncated: true},
		}}}
		mergeHistoricalFileActivityTargets(activity, "file_read_many", map[string]any{"files": []any{map[string]any{"path": "note.txt", "result": map[string]any{"file_path": "/workspace/note.txt", "content": "saved content", "truncated": true}}}})
		row := activity.Payload.(fltools.StructuredActivityPayload).Rows[0]
		if row.Content != content || (row.Target != nil) != (content == "saved content") {
			t.Fatalf("historical proof changed: %+v", row)
		}
	}
}
