package ai

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"

	fltools "github.com/floegence/floret/v7/tools"
	aitools "github.com/floegence/redeven/internal/ai/tools"
)

// Keep the locator and saved text out of Activity. Only reuse a command's
// public intent when the exact process belongs to the current conversation.
func applyContentReadIntent(activity *fltools.ActivityPresentation, payload *fltools.StructuredActivityPayload, args map[string]any, r *run) {
	source := anyToString(args["source"])
	intent := strings.TrimSpace(anyToString(args["description"]))
	ref, err := fltools.ParseOutputReference(source)
	switch {
	case err == nil && ref.Kind == "host_work":
		payload.Operation = "read_command_output"
		if intent == "" && r != nil && ref.ThreadID.String() == r.threadID {
			if process, err := r.terminalProcessForTool(ref.ID); err == nil {
				intent = process.Snapshot().Description
			}
		}
	case err == nil && ref.Kind == "artifact":
		payload.Operation = "read_tool_output"
	case strings.HasPrefix(source, "field:v1:"):
		payload.Operation = "read_conversation"
	}
	if strings.Contains(intent, "output:v1:") || strings.Contains(intent, "field:v1:") {
		intent = ""
	}
	activity.Label = activityPresentationLabel(intent)
}

// Map product tool facts directly to the published presentation contract. Code
// must not pass through the smaller generic metadata/string projection first.
func structuredToolInputs(toolName string, args map[string]any, spec aitools.ToolPresentationSpec) []fltools.StructuredActivityRow {
	if isThreadQueryTool(toolName) {
		return nil
	}
	if toolName == "subagent_report" {
		// Preserve the complete allowed report, including leading whitespace.
		// Code rows use the published byte budget rather than the text preview cap.
		if message, ok := args["message"].(string); ok && message != "" {
			return []fltools.StructuredActivityRow{toolDetailRow("message", "", message, fltools.StructuredActivityRowFormatCode, "text", false)}
		}
		return nil
	}
	if toolName == "computer_exec" {
		if code, ok := args["code"].(string); ok && code != "" {
			return []fltools.StructuredActivityRow{toolDetailRow("", "", code, fltools.StructuredActivityRowFormatCode, "javascript", false)}
		}
		return nil
	}
	if isComputerUseTool(toolName) {
		return nil
	}
	rows := []fltools.StructuredActivityRow{}
	for _, field := range spec.CallPayloadFields {
		// Typed text may be a secret; identifiers never explain the operation.
		if slices.Contains(spec.Redaction.ArgFields, field) || field == "description" || field == "target_id" || field == "concept_id" || field == "root_ref" {
			continue
		}
		value, exists := args[field]
		if !exists || value == nil {
			continue
		}
		if toolName == "tessiven_edit_canvas" && field == "edits" {
			diffs := []string{}
			for _, value := range toAnySlice(value) {
				edit, _ := value.(map[string]any)
				before, after := anyToString(edit["old_string"]), anyToString(edit["new_string"])
				diff := "-" + strings.ReplaceAll(before, "\n", "\n-") + "\n+" + strings.ReplaceAll(after, "\n", "\n+")
				diffs = append(diffs, diff)
			}
			rows = append(rows, toolDetailRow("", "", strings.Join(diffs, "\n\n"), fltools.StructuredActivityRowFormatCode, "diff", false))
			continue
		}
		if toolName == "tessiven_save_canvas" && field == "document_yaml" {
			rows = append(rows, toolDetailRow("", "", anyToString(value), fltools.StructuredActivityRowFormatCode, "yaml", false))
			continue
		}
		text := toolDetailValue(value)
		if field == "path" || field == "root" {
			text = displayNameForFilePath(text)
		}
		if field == "paths" {
			paths := []string{}
			for _, path := range toAnySlice(value) {
				paths = append(paths, displayNameForFilePath(anyToString(path)))
			}
			text = strings.Join(paths, "\n")
		}
		if text != "" {
			rows = append(rows, toolDetailRow(field, "", text, fltools.StructuredActivityRowFormatText, "", false))
		}
	}
	return rows
}

func toolDetailValue(value any) string {
	if value == nil {
		return ""
	}
	if text, ok := value.(string); ok {
		return text
	}
	body, err := json.Marshal(value)
	if err != nil {
		return ""
	}
	return string(body)
}

func toolDetailRow(title, meta, content string, format fltools.StructuredActivityRowFormat, language string, truncated bool) fltools.StructuredActivityRow {
	title, _ = contractSafeString(title, activityPayloadStringLimit)
	meta, _ = contractSafeString(meta, activityPayloadStringLimit)
	if format == fltools.StructuredActivityRowFormatCode {
		if len(content) > 65536 {
			end := 65536
			for end > 0 && !utf8.RuneStart(content[end]) {
				end--
			}
			content, truncated = content[:end], true
		}
	} else {
		var shortened bool
		content, shortened = contractSafeString(content, activityPayloadStringLimit)
		truncated = truncated || shortened
	}
	return fltools.StructuredActivityRow{Title: title, Meta: meta, Content: content, Format: format, Language: language, Truncated: truncated}
}

func structuredToolResults(toolName string, data any, existing []fltools.StructuredActivityRow, withTargets ...bool) []fltools.StructuredActivityRow {
	if isThreadQueryTool(toolName) {
		return nil
	}
	value, err := normalizeJSONCompatibleToolPayload(data)
	if err != nil {
		return nil
	}
	payload, _ := value.(map[string]any)
	rows := []fltools.StructuredActivityRow{}
	omitted := false
	add := func(title, meta, content string, format fltools.StructuredActivityRowFormat, language string, truncated bool) {
		if title == "" && content == "" {
			return
		}
		if len(rows) >= structuredActivityRowLimit {
			omitted = true
			return
		}
		rows = append(rows, toolDetailRow(title, meta, content, format, language, truncated))
	}
	if isComputerUseTool(toolName) {
		return computerActivityResultRows(toolName, payload)
	}
	switch toolName {
	case "docs_find":
		for _, value := range toAnySlice(payload["documents"]) {
			doc, _ := value.(map[string]any)
			add(anyToString(doc["title"]), fmt.Sprintf("#%v", doc["revision"]), "", fltools.StructuredActivityRowFormatText, "", false)
		}
	case "docs_read", "docs_propose", "docs_create", "sheets_create":
		if payload["revision"] != nil {
			add(anyToString(payload["title"]), fmt.Sprintf("#%v", payload["revision"]), "", fltools.StructuredActivityRowFormatText, "", false)
		}
	case "file_present":
		add(anyToString(payload["title"]), fmt.Sprintf("%v bytes · %s", payload["size"], anyToString(payload["mime"])), anyToString(payload["file_path"]), fltools.StructuredActivityRowFormatText, "", false)
		if len(rows) > 0 {
			rows[0].Target = fileActivityTarget(anyToString(payload["file_path"]), "file")
		}
	case "tessiven_read_canvas":
		add(anyToString(payload["title"]), fmt.Sprintf("v%v · %v–%v", payload["version"], payload["start_line"], payload["end_line"]), anyToString(payload["document_yaml"]), fltools.StructuredActivityRowFormatCode, "yaml", false)
		for _, value := range toAnySlice(payload["diagnostics"]) {
			diagnostic, _ := value.(map[string]any)
			add(anyToString(diagnostic["path"]), "", anyToString(diagnostic["message"]), fltools.StructuredActivityRowFormatText, "", false)
		}
	case "tessiven_search_canvas":
		for _, value := range toAnySlice(payload["matches"]) {
			match, _ := value.(map[string]any)
			add(anyToString(payload["title"]), fmt.Sprintf("%v", match["line"]), anyToString(match["text"]), fltools.StructuredActivityRowFormatCode, "yaml", readBoolField(match, "truncated"))
		}
	case "tessiven_save_canvas", "tessiven_edit_canvas":
		add(anyToString(payload["title"]), fmt.Sprintf("v%v", payload["version"]), anyToString(payload["summary"]), fltools.StructuredActivityRowFormatText, "", false)
	case "tessiven_read_schema", "tessiven_validate_canvas":
		raw, _ := json.MarshalIndent(value, "", "  ")
		add("", "", string(raw), fltools.StructuredActivityRowFormatCode, "json", false)
	case "tessiven_list_canvases":
		for _, value := range toAnySlice(payload["canvases"]) {
			canvas, _ := value.(map[string]any)
			add(anyToString(canvas["title"]), fmt.Sprintf("v%v", canvas["latest_version"]), anyToString(canvas["description"]), fltools.StructuredActivityRowFormatText, "", false)
		}
	case "tessiven_list_versions":
		for _, value := range toAnySlice(value) {
			version, _ := value.(map[string]any)
			add(fmt.Sprintf("v%v", version["number"]), "", anyToString(version["summary"]), fltools.StructuredActivityRowFormatText, "", false)
		}
	case "file_search":
		for _, value := range toAnySlice(payload["matches"]) {
			match, _ := value.(map[string]any)
			content := anyToString(match["text"])
			if context := toAnySlice(match["context"]); len(context) > 0 {
				lines := []string{}
				for _, value := range context {
					line, _ := value.(map[string]any)
					lines = append(lines, fmt.Sprintf("%d: %s", readIntField(line, "line"), anyToString(line["text"])))
				}
				content = strings.Join(lines, "\n")
			}
			add(firstNonEmptyString(anyToString(match["display_name"]), displayNameForFilePath(anyToString(match["path"]))), fmt.Sprint(readIntField(match, "line")), content, fltools.StructuredActivityRowFormatCode, "text", false)
		}
	case "path_find":
		for _, value := range toAnySlice(payload["results"]) {
			item, _ := value.(map[string]any)
			add(firstNonEmptyString(anyToString(item["display_name"]), displayNameForFilePath(anyToString(item["path"]))), "", "", fltools.StructuredActivityRowFormatText, "", false)
		}
	case "file_read_many":
		for _, value := range toAnySlice(payload["files"]) {
			file, _ := value.(map[string]any)
			result, _ := file["result"].(map[string]any)
			name := firstNonEmptyString(anyToString(result["display_name"]), displayNameForFilePath(anyToString(file["path"])), displayNameForFilePath(anyToString(result["file_path"])))
			failure := anyToString(file["error"])
			meta := ""
			if offset, count := readIntField(result, "line_offset"), readIntField(result, "line_count"); failure == "" && offset > 0 && count > 0 {
				meta = fmt.Sprint(offset)
				if count > 1 {
					meta = fmt.Sprintf("%d–%d", offset, offset+count-1)
				}
			}
			previousRows := len(rows)
			// Activity describes the observed read window. File contents and
			// per-file continuation remain in the canonical model result.
			add(name, meta, failure, fltools.StructuredActivityRowFormatText, "", false)
			if len(withTargets) > 0 && withTargets[0] && anyToString(file["error"]) == "" && len(rows) > previousRows && payload["target_id"] == nil && payload["execution_location"] == nil {
				rows[len(rows)-1].Target = fileActivityTarget(anyToString(result["file_path"]), "file")
			}
		}
	case "skill_use":
		add(anyToString(payload["name"]), anyToString(payload["reason"]), anyToString(payload["content"]), fltools.StructuredActivityRowFormatMarkdown, "", readBoolField(payload, "truncated"))
	default:
		if len(existing) > 0 && readBoolField(payload, "truncated") {
			existing[len(existing)-1].Truncated = true
		}
		return existing
	}
	if len(rows) > 0 && (readBoolField(payload, "truncated") || omitted) {
		rows[len(rows)-1].Truncated = true
	}
	return rows
}
