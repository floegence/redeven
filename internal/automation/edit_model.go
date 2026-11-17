package automation

// The model receives confirmed revision and paths, not a generic head/tail
// truncation of a potentially large mutation. Full values remain in the receipt.
func ModelEditReceipt(receipt EditReceipt) map[string]any {
	changes := []map[string]any{}
	for _, change := range receipt.Changes {
		if len(jsonText(changes)) > 24000 {
			break
		}
		changes = append(changes, map[string]any{"target": change.Target, "path": change.Path, "kind": change.Kind, "from": change.From})
	}
	return map[string]any{"workflow_id": receipt.WorkflowID, "request_id": receipt.RequestID, "base_revision": receipt.BaseRevision, "revision": receipt.Revision, "changed": receipt.Changed, "summary": receipt.Summary, "changes": changes, "values_included": false, "change_count": len(receipt.Changes), "next_offset": len(changes), "has_more": len(changes) < len(receipt.Changes), "validation": receipt.Validation, "read_changes": "Use automation_read_definition with view=changes and request_id to inspect retained before/after values. Use the returned revision for subsequent reads and edits."}
}
