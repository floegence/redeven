package ai

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestLargeGenericToolPreviewRetainsBothEnds(t *testing.T) {
	source := "BEGIN-RETAINED-SOURCE\n" + strings.Repeat("middle UTF-8 世界\n", 4000) + "\nEND-RETAINED-SOURCE"
	encoded, err := encodeModelToolResult(ToolResult{ToolID: "call", ToolName: "web_fetch", Status: toolResultStatusSuccess, Summary: "Fetched source", Details: "confirmed result", Data: map[string]any{"text": source}})
	if err != nil {
		t.Fatal(err)
	}
	if !json.Valid(encoded.text) {
		t.Fatal("preview is not a valid JSON envelope")
	}
	if !strings.Contains(string(encoded.text), "BEGIN-RETAINED-SOURCE") || !strings.Contains(string(encoded.text), "END-RETAINED-SOURCE") {
		t.Fatal("large output preview lost its beginning or ending")
	}
	if len(encoded.text) > modelToolPreviewBytes {
		t.Fatalf("unbounded preview: %d bytes", len(encoded.text))
	}
}

func TestLargeGenericToolPreviewBoundsCompleteEnvelope(t *testing.T) {
	for _, text := range []string{strings.Repeat("long", 20000), strings.Repeat("\"\n\t<世界>", 10000)} {
		encoded, err := encodeModelToolResult(ToolResult{ToolID: "call", ToolName: "web_fetch", Status: toolResultStatusSuccess, Summary: text, Details: text, Data: map[string]any{"text": "BEGIN-RETAINED-SOURCE" + text + "END-RETAINED-SOURCE"}})
		if err != nil || !json.Valid(encoded.text) || len(encoded.text) > modelToolPreviewBytes || encoded.fullOutput == nil {
			t.Fatalf("unbounded or incomplete projection: bytes=%d error=%v", len(encoded.text), err)
		}
	}
}

func TestRetainedOutputPrecedesPatchProjection(t *testing.T) {
	encoded, err := encodeModelToolResult(ToolResult{ToolID: "patch", ToolName: "file_apply_patch", Status: toolResultStatusSuccess, Details: "Full patch details", Data: map[string]any{"files": []string{"file.go"}, "mutations": []any{map[string]any{"diff": strings.Repeat("retained-diff\n", 2000)}}}})
	if err != nil || encoded.fullOutput == nil || !strings.Contains(encoded.fullOutput.Text, "retained-diff") {
		t.Fatalf("source was captured after semantic pruning: %v", err)
	}
}

func TestAutomationContextPreservesBoundedPageAndCursorAtModelBoundary(t *testing.T) {
	page := map[string]any{"revision": 19, "next_after_revision": 7, "has_more": true, "contributions": []any{map[string]any{"revision": 7, "text": strings.Repeat("observed evidence ", 1000)}}}
	encoded, err := encodeModelToolResult(ToolResult{ToolID: "context", ToolName: "automation_read_context", Status: toolResultStatusSuccess, Data: page})
	if err != nil {
		t.Fatal(err)
	}
	data, ok := encoded.structured["data"].(map[string]any)
	if !ok || data["has_more"] != true || fmt.Sprint(data["next_after_revision"]) != "7" || encoded.structured["truncated"] == true {
		t.Fatal("bounded page lost cursor at model boundary")
	}
}

func TestWorkerReportPagePreservesEvidenceAndCursors(t *testing.T) {
	chunk := strings.Repeat("evidence", 1024)
	page := map[string]any{"latest_seq": 4, "has_more": true, "chunks": []any{map[string]any{"seq": 1, "text": chunk}}}
	result := ToolResult{ToolID: "report", ToolName: "worker_agent_report", Status: toolResultStatusSuccess, Data: map[string]any{"page": page, "next_after_seq": 1, "final_chunk_after_seq": 3}}
	encoded, err := encodeModelToolResult(result)
	if err != nil {
		t.Fatal(err)
	}
	var report struct {
		Data struct {
			Next  int `json:"next_after_seq"`
			Final int `json:"final_chunk_after_seq"`
			Page  struct{ Chunks []struct{ Text string } }
		}
	}
	if json.Unmarshal(encoded.text, &report) != nil || report.Data.Next != 1 || report.Data.Final != 3 || len(report.Data.Page.Chunks) != 1 || report.Data.Page.Chunks[0].Text != chunk {
		t.Fatal("bounded worker report lost its evidence or continuation at the model boundary")
	}
}
