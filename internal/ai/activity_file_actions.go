package ai

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"unicode/utf8"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/observation"
	fltools "github.com/floegence/floret/v7/tools"

	"github.com/floegence/redeven/internal/ai/toolnames"
)

func SanitizeActivityTimelineMessageJSON(raw string) (json.RawMessage, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	var message map[string]any
	if err := json.Unmarshal([]byte(raw), &message); err != nil {
		return nil, fmt.Errorf("parse message JSON: %w", err)
	}
	blocks, _ := message["blocks"].([]any)
	for _, blockValue := range blocks {
		block, ok := blockValue.(map[string]any)
		if !ok || strings.TrimSpace(fmt.Sprint(block["type"])) != activityTimelineBlockType {
			continue
		}
		if err := sanitizeActivityTimelineBlockRecord(block); err != nil {
			return nil, err
		}
	}
	out, err := json.Marshal(message)
	if err != nil {
		return nil, fmt.Errorf("marshal message JSON: %w", err)
	}
	return json.RawMessage(out), nil
}

func SanitizeActivityTimelineBlockJSON(raw json.RawMessage) (json.RawMessage, error) {
	var block map[string]any
	if err := json.Unmarshal(raw, &block); err != nil {
		return nil, fmt.Errorf("parse activity timeline block JSON: %w", err)
	}
	if strings.TrimSpace(fmt.Sprint(block["type"])) == activityTimelineBlockType {
		if err := sanitizeActivityTimelineBlockRecord(block); err != nil {
			return nil, err
		}
	}
	out, err := json.Marshal(block)
	if err != nil {
		return nil, fmt.Errorf("marshal activity timeline block JSON: %w", err)
	}
	return json.RawMessage(out), nil
}

func SanitizeActivityTimelineBlockValue(value any) (any, error) {
	raw, err := json.Marshal(value)
	if err != nil {
		return nil, fmt.Errorf("marshal activity timeline block value: %w", err)
	}
	safe, err := SanitizeActivityTimelineBlockJSON(raw)
	if err != nil {
		return nil, err
	}
	var out any
	if err := json.Unmarshal(safe, &out); err != nil {
		return nil, fmt.Errorf("decode sanitized activity timeline block: %w", err)
	}
	return out, nil
}

func rawMessageBytes(value any) ([]byte, error) {
	switch v := value.(type) {
	case json.RawMessage:
		return append([]byte(nil), v...), nil
	case []byte:
		return append([]byte(nil), v...), nil
	case string:
		return []byte(v), nil
	default:
		b, err := json.Marshal(v)
		if err != nil {
			return nil, fmt.Errorf("marshal message JSON: %w", err)
		}
		return b, nil
	}
}

func sanitizeActivityTimelineBlockRecord(block map[string]any) error {
	items, _ := block["items"].([]any)
	for _, itemValue := range items {
		item, ok := itemValue.(map[string]any)
		if !ok {
			continue
		}
		presentation, nested := item["presentation"].(map[string]any)
		if !nested {
			presentation = item
		}
		presentation["target_refs"] = sanitizeActivityTargetRefsValue(presentation["target_refs"])
		if chips := sanitizeActivityChipsValue(presentation["chips"]); len(chips) > 0 {
			presentation["chips"] = chips
		} else {
			delete(presentation, "chips")
		}
		if metadata := sanitizeActivityMetadataValue(item["metadata"]); len(metadata) > 0 {
			item["metadata"] = metadata
		} else {
			delete(item, "metadata")
		}
		renderer := fltools.ActivityRenderer(strings.TrimSpace(fmt.Sprint(presentation["renderer"])))
		toolName := strings.TrimSpace(fmt.Sprint(item["tool_name"]))
		if payload, ok := sanitizeActivityPayloadValue(presentation["payload"], renderer, toolName); ok {
			presentation["payload"] = payload
		} else {
			delete(presentation, "payload")
		}
		if nested {
			item["presentation"] = presentation
		}
	}
	sanitizeActivityTimelineBlockTopLevel(block)
	return nil
}

func sanitizeActivityTimelineBlockTopLevel(block map[string]any) {
	allowed := activityTimelineBlockAllowedKeys()
	for key := range block {
		if _, ok := allowed[key]; !ok {
			delete(block, key)
		}
	}
}

func sanitizeActivityTargetRefsValue(value any) []any {
	refs, _ := value.([]any)
	if len(refs) == 0 {
		return nil
	}
	out := make([]any, 0, len(refs))
	for _, refValue := range refs {
		ref, ok := refValue.(map[string]any)
		if !ok {
			continue
		}
		kind := activityMapString(ref, "kind")
		label := activityMapString(ref, "label")
		if kind == "" || label == "" {
			continue
		}
		next := map[string]any{
			"kind":  kind,
			"label": label,
		}
		if uri := activityMapString(ref, "uri"); activityPublicURI(uri) {
			next["uri"] = uri
		}
		if resource := activityMapString(ref, "resource_ref"); kind == "computer_frame" && computerFrameResourcePattern.MatchString(resource) || kind == "tool_image" && (imageSnapshotResourcePattern.MatchString(resource) || canonicalMediaLocatorPattern.MatchString(resource)) {
			next["resource_ref"] = resource
		}
		if resource := activityMapString(ref, "resource_ref"); resource != "" {
			// These are closed product display facts. They identify an observed
			// target or a requested grant; the Runtime still authorizes viewing
			// and every action. Other opaque references remain private.
			allowed := false
			switch kind {
			case "subagent":
				_, err := identity.ParseThreadID(resource)
				allowed = err == nil
			case "parent_event":
				_, err := identity.ParseThreadID(label)
				allowed = err == nil && len(resource) <= 240 && !strings.ContainsAny(resource, "/\\ \x00\t\n\r")
			case "computer_target", "computer_control":
				allowed = len(resource) <= 128 && !strings.ContainsAny(resource, "/\\: \x00\t\n\r")
			case "computer_origin":
				allowed = len(resource) <= 2048 && (ComputerAccess{Origins: []string{resource}}).Validate() == nil
			case "computer_app":
				allowed = (ComputerAccess{Apps: []string{resource}}).Validate() == nil
			case "computer_browser_source":
				allowed = resource == "system" || resource == "managed"
			case "computer_desktop_setup":
				allowed = resource == "xvfb-main"
			case "computer_foreground":
				allowed = resource == "foreground"
			}
			if allowed {
				next["resource_ref"] = resource
			}
		}
		if kind == "file" || kind == "directory" {
			if target := fileActivityTarget(anyToString(ref["path"]), kind); target != nil {
				next["path"] = target.Path
			}
		}
		if line, ok := activityPublicLineNumber(ref["line"]); ok {
			next["line"] = line
		}
		out = append(out, next)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func sanitizeActivityChipsValue(value any) []any {
	chips, _ := value.([]any)
	if len(chips) == 0 {
		return nil
	}
	out := make([]any, 0, len(chips))
	for _, chipValue := range chips {
		chip, ok := chipValue.(map[string]any)
		if !ok {
			continue
		}
		kind := activityMapString(chip, "kind")
		label := activityMapString(chip, "label")
		value := activityMapString(chip, "value")
		if kind == "" || label == "" || activityChipForbidden(kind, value) {
			continue
		}
		next := map[string]any{
			"kind":  kind,
			"label": label,
		}
		if value != "" {
			next["value"] = value
		}
		if tone := activityMapString(chip, "tone"); tone != "" {
			next["tone"] = tone
		}
		out = append(out, next)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func activityChipForbidden(kind string, value string) bool {
	switch activityPayloadKeyPolicyToken(kind) {
	case "handle":
		return true
	case "state":
		return strings.TrimSpace(value) == string(observation.ActivityStatusRunning)
	default:
		return false
	}
}

func sanitizeActivityMetadataValue(value any) map[string]any {
	metadata, _ := value.(map[string]any)
	if len(metadata) == 0 {
		return nil
	}
	out := make(map[string]any, len(metadata))
	for key, raw := range metadata {
		key = strings.TrimSpace(key)
		token := activityPayloadKeyPolicyToken(key)
		if key == "" || strings.HasPrefix(token, "pending_") || activityPayloadForbiddenKey(key) {
			continue
		}
		text := strings.TrimSpace(fmt.Sprint(raw))
		if text == "" {
			continue
		}
		out[key] = text
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func sanitizeActivityPayloadValue(value any, renderer fltools.ActivityRenderer, toolName string) (map[string]any, bool) {
	toolName = toolnames.Historical(toolName)
	payload, ok := value.(map[string]any)
	if !ok || len(payload) == 0 {
		return nil, false
	}
	if strings.TrimSpace(toolName) == "subagent_manage" {
		return sanitizeSubagentsActivityPayloadValue(payload)
	}
	allowed := activityPayloadAllowedKeys(renderer)
	if len(allowed) == 0 {
		return nil, false
	}
	out := make(map[string]any, len(payload))
	for key, item := range payload {
		key = strings.TrimSpace(key)
		if _, ok := allowed[key]; !ok {
			continue
		}
		if key == "goal" {
			if strings.TrimSpace(toolName) == "goal_manage" {
				if goal := sanitizeGoalActivityValue(item); goal != nil {
					out[key] = goal
				}
			}
			continue
		}
		if key == "mutations" {
			if mutations := sanitizeActivityPayloadMutations(item); len(mutations) > 0 {
				out[key] = mutations
			}
			continue
		}
		if key == "rows" || key == "inputs" {
			if rows := sanitizeStructuredActivityRows(item); len(rows) > 0 {
				out[key] = rows
			}
			continue
		}
		if renderer == fltools.ActivityRendererTodos && key == "items" {
			if items := sanitizeTodoActivityItems(item); len(items) > 0 {
				out[key] = items
			}
			continue
		}
		if renderer == fltools.ActivityRendererWebFetch {
			switch key {
			case "content_preview":
				preview, ok := item.(string)
				if ok && utf8.ValidString(preview) && utf8.RuneCountInString(preview) <= 2_000 && strings.TrimSpace(preview) != "" {
					out[key] = strings.ReplaceAll(strings.ReplaceAll(preview, "\r\n", "\n"), "\r", "\n")
				}
				continue
			case "preview_truncated":
				if truncated, ok := item.(bool); ok {
					out[key] = truncated
				}
				continue
			}
		}
		out[key] = sanitizeActivityPublicValue(item)
	}
	if len(out) == 0 {
		return nil, false
	}
	return out, true
}

func sanitizeGoalActivityValue(value any) *fltools.GoalActivity {
	record, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	// Decode only the published display fields and use Floret's validation.
	// Preserve the exact objective and evidence without generic preview fitting.
	var goal fltools.GoalActivity
	for key, target := range map[string]*string{"operation": &goal.Operation, "text": &goal.Text, "outcome": &goal.Outcome, "evidence": &goal.Evidence} {
		if value := record[key]; value != nil {
			text, ok := value.(string)
			if !ok {
				return nil
			}
			*target = text
		}
	}
	if value := record["applied"]; value != nil {
		applied, ok := value.(bool)
		if !ok {
			return nil
		}
		goal.Applied = applied
	}
	switch version := record["version"].(type) {
	case nil:
	case int:
		goal.Version = int64(version)
	case int64:
		goal.Version = version
	case float64:
		if math.IsNaN(version) || version < math.MinInt64 || version >= 1<<63 || math.Trunc(version) != version {
			return nil
		}
		goal.Version = int64(version)
	default:
		return nil
	}
	activity := fltools.ActivityPresentation{Renderer: fltools.ActivityRendererStructured, Payload: fltools.StructuredActivityPayload{Goal: &goal}}
	if err := activity.Validate(); err != nil {
		return nil
	}
	return &goal
}

func sanitizeStructuredActivityRows(value any) []any {
	values, _ := value.([]any)
	if len(values) == 0 {
		return nil
	}
	out := make([]any, 0, len(values))
	for _, value := range values {
		record, ok := value.(map[string]any)
		if !ok {
			continue
		}
		row := map[string]any{}
		for _, key := range []string{"title", "meta", "content"} {
			if text := activityMapString(record, key); text != "" {
				row[key] = text
			}
		}
		format := activityMapString(record, "format")
		if format == "" {
			format = string(fltools.StructuredActivityRowFormatText)
		}
		switch fltools.StructuredActivityRowFormat(format) {
		case fltools.StructuredActivityRowFormatText, fltools.StructuredActivityRowFormatMarkdown, fltools.StructuredActivityRowFormatCode:
			row["format"] = format
		default:
			continue
		}
		if content, ok := record["content"].(string); ok && content != "" {
			row["content"] = content
		}
		if language := activityMapString(record, "language"); language != "" {
			row["language"] = language
		}
		if record["truncated"] == true {
			row["truncated"] = true
		}
		if target := sanitizeActivityNavigationTarget(record["target"]); target != nil {
			row["target"] = target
		}
		if len(row) > 1 {
			out = append(out, row)
		}
	}
	return out
}

func sanitizeTodoActivityItems(value any) []any {
	items, _ := value.([]any)
	out := make([]any, 0, len(items))
	for _, item := range items {
		record, ok := item.(map[string]any)
		if !ok {
			continue
		}
		text := activityMapString(record, "text")
		status := activityMapString(record, "status")
		if text == "" || status == "" {
			continue
		}
		out = append(out, map[string]any{"text": text, "status": status})
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func sanitizeSubagentsActivityPayloadValue(payload map[string]any) (map[string]any, bool) {
	allowed := activitySubagentsPayloadAllowedKeys()
	out := make(map[string]any, len(payload))
	for key, value := range payload {
		key = strings.TrimSpace(key)
		if _, ok := allowed[key]; !ok {
			continue
		}
		switch key {
		case "items", "targets":
			if items := sanitizeSubagentsActivityItems(value); len(items) > 0 {
				out[key] = items
			}
		case "counts":
			if counts := sanitizeSubagentsActivityCounts(value); len(counts) > 0 {
				out[key] = counts
			}
		default:
			out[key] = sanitizeActivityPublicValue(value)
		}
	}
	if len(out) == 0 {
		return nil, false
	}
	return out, true
}

func sanitizeSubagentsActivityItems(value any) []any {
	items, _ := value.([]any)
	if len(items) == 0 {
		return nil
	}
	allowed := activitySubagentsItemAllowedKeys()
	out := make([]any, 0, len(items))
	for _, item := range items {
		record, ok := item.(map[string]any)
		if !ok {
			continue
		}
		next := sanitizeSubagentsRecordWithAllowedKeys(record, allowed)
		if len(next) > 0 {
			out = append(out, next)
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func sanitizeSubagentsActivityCounts(value any) map[string]any {
	counts, _ := value.(map[string]any)
	if len(counts) == 0 {
		return nil
	}
	allowed := activitySubagentsCountAllowedKeys()
	out := make(map[string]any, len(counts))
	for key, value := range counts {
		key = strings.TrimSpace(key)
		if _, ok := allowed[key]; !ok {
			continue
		}
		out[key] = sanitizeActivityPublicValue(value)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func sanitizeSubagentsRecordWithAllowedKeys(record map[string]any, allowed map[string]struct{}) map[string]any {
	out := make(map[string]any, len(record))
	for key, value := range record {
		key = strings.TrimSpace(key)
		if _, ok := allowed[key]; !ok {
			continue
		}
		out[key] = sanitizeActivityPublicValue(value)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func sanitizeActivityPayloadMutations(value any) []any {
	items, _ := value.([]any)
	if len(items) == 0 {
		return nil
	}
	allowed := activityFileMutationAllowedKeys()
	out := make([]any, 0, len(items))
	for _, item := range items {
		record, ok := item.(map[string]any)
		if !ok {
			continue
		}
		next := make(map[string]any, len(record))
		for key, value := range record {
			key = strings.TrimSpace(key)
			if key == "target" {
				if target := sanitizeActivityNavigationTarget(value); target != nil {
					next[key] = target
				}
				continue
			}
			if _, ok := allowed[key]; ok {
				next[key] = sanitizeActivityPublicValue(value)
			}
		}
		if len(next) > 0 {
			out = append(out, next)
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func sanitizeActivityPublicValue(value any) any {
	switch item := value.(type) {
	case map[string]any:
		out := make(map[string]any, len(item))
		for key, nested := range item {
			key = strings.TrimSpace(key)
			if activityPayloadForbiddenKey(key) {
				continue
			}
			out[key] = sanitizeActivityPublicValue(nested)
		}
		return out
	case []any:
		out := make([]any, 0, len(item))
		for _, nested := range item {
			out = append(out, sanitizeActivityPublicValue(nested))
		}
		return out
	default:
		return value
	}
}

func activityPayloadForbiddenKey(key string) bool {
	token := activityPayloadKeyPolicyToken(key)
	if strings.HasPrefix(token, "pending_") {
		return true
	}
	switch token {
	case "action_path", "cwd", "directory_path", "display_path", "file_path", "original_file", "path", "preview_path", "private_path", "root_dir", "stdin", "updated_file", "workdir":
		return true
	default:
		return false
	}
}

func activityPayloadKeyPolicyToken(key string) string {
	key = strings.TrimSpace(key)
	if key == "" {
		return ""
	}
	var out strings.Builder
	out.Grow(len(key) + 4)
	previousUnderscore := false
	for index, r := range key {
		switch {
		case r >= 'A' && r <= 'Z':
			if index > 0 && !previousUnderscore {
				out.WriteByte('_')
			}
			out.WriteRune(r + ('a' - 'A'))
			previousUnderscore = false
		case r == '-' || r == '.' || r == ':':
			if !previousUnderscore {
				out.WriteByte('_')
				previousUnderscore = true
			}
		default:
			out.WriteRune(r)
			previousUnderscore = r == '_'
		}
	}
	return strings.Trim(out.String(), "_")
}

func activityPayloadAllowedKeys(renderer fltools.ActivityRenderer) map[string]struct{} {
	switch renderer {
	case fltools.ActivityRendererTerminal:
		return stringSet("operation", "command", "description", "process_id", "input_bytes", "target_id", "execution_location", "output", "first_seq", "last_seq", "latest_seq", "has_more", "total_bytes", "started_at_ms", "ended_at_ms", "exit_code", "duration_ms", "timed_out", "terminated", "truncated", "summary", "details", "status", "error", "content_ref")
	case fltools.ActivityRendererFile:
		return stringSet("operation", "display_name", "content", "line_offset", "line_count", "total_lines", "change_type", "additions", "deletions", "unified_diff", "diff_unavailable_reason", "truncated", "summary", "details", "status", "error", "content_ref")
	case fltools.ActivityRendererPatch:
		return stringSet("operation", "files_changed", "hunks", "additions", "deletions", "input_format", "normalized_format", "mutations", "truncated", "summary", "details", "status", "error", "content_ref")
	case fltools.ActivityRendererTodos:
		return stringSet("operation", "items")
	case fltools.ActivityRendererWebSearch:
		return stringSet("operation", "url", "pattern", "results_provided", "query", "provider", "count", "sources", "results", "truncated", "summary", "details", "status", "error", "content_ref")
	case fltools.ActivityRendererWebFetch:
		return stringSet("url", "final_url", "status_code", "content_type", "format", "content_preview", "preview_truncated", "bytes_read", "truncated", "status", "error")
	case fltools.ActivityRendererQuestion:
		return stringSet("prompt_id", "reason_code", "required_from_user", "questions", "answers", "contains_secret", "summary", "details", "status", "error", "content_ref")
	case fltools.ActivityRendererCompletion:
		return stringSet("result", "evidence_refs", "remaining_risks", "next_actions", "truncated", "summary", "details", "status", "error", "content_ref")
	case fltools.ActivityRendererStructured:
		return stringSet("operation", "status", "display_name", "summary", "duration_ms", "error", "rows", "inputs", "rows_provided", "goal")
	default:
		return nil
	}
}

func activitySubagentsPayloadAllowedKeys() map[string]struct{} {
	return stringSet(
		"action", "status", "thread_id", "parent_thread_id", "parent_turn_id",
		"task_name", "task_description", "target", "ids", "target_ids", "requested_ids", "affected_ids", "items", "targets", "counts",
		"started_at_ms", "created_at_ms", "updated_at_ms", "closed",
		"agent_count", "requested_count", "completed_count", "found_count",
		"missing_count", "closed_count", "stopped_count", "accepted", "running_only",
		"total", "timed_out", "error",
	)
}

func activityTimelineBlockAllowedKeys() map[string]struct{} {
	return stringSet("type", "schema_version", "run_id", "thread_id", "turn_id", "trace_id", "summary", "items")
}

func activitySubagentsItemAllowedKeys() map[string]struct{} {
	return stringSet("thread_id", "parent_thread_id", "parent_turn_id", "task_name", "task_description", "status", "started_at_ms", "created_at_ms", "updated_at_ms", "closed")
}

func activitySubagentsCountAllowedKeys() map[string]struct{} {
	return stringSet("queued", "running", "waiting_input", "waiting", "completed", "failed", "canceled", "cancelled", "timed_out", "total")
}

func activityFileMutationAllowedKeys() map[string]struct{} {
	return stringSet("display_name", "change_type", "additions", "deletions", "unified_diff", "diff_unavailable_reason", "truncated")
}

func stringSet(values ...string) map[string]struct{} {
	out := make(map[string]struct{}, len(values))
	for _, value := range values {
		out[value] = struct{}{}
	}
	return out
}

func activityMapString(record map[string]any, key string) string {
	value, ok := record[key]
	if !ok || value == nil {
		return ""
	}
	text, ok := value.(string)
	if !ok {
		return ""
	}
	return strings.TrimSpace(text)
}

func activityPublicURI(value string) bool {
	value = strings.TrimSpace(value)
	return strings.HasPrefix(value, "http://") || strings.HasPrefix(value, "https://") || strings.HasPrefix(value, "artifact://")
}

func activityPublicLineNumber(value any) (int, bool) {
	switch typed := value.(type) {
	case int:
		if typed >= 0 {
			return typed, true
		}
	case int64:
		if typed >= 0 {
			return int(typed), true
		}
	case float64:
		line := int(typed)
		if typed >= 0 && typed == float64(line) {
			return line, true
		}
	}
	return 0, false
}

func sanitizeActivityNavigationTarget(value any) map[string]any {
	record, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	kind := activityMapString(record, "kind")
	if kind != "file" && kind != "directory" {
		return nil
	}
	target := fileActivityTarget(anyToString(record["path"]), kind)
	if target == nil {
		return nil
	}
	return map[string]any{"kind": kind, "label": target.Label, "path": target.Path}
}
