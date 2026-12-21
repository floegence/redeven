package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"strings"

	flruntime "github.com/floegence/floret/v7/runtime"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/session"
)

const terminalDescriptionMaxRunes = 120

type builtInToolHandler struct {
	r               *run
	toolName        string
	activityUpdater toolActivityUpdater
}

func commandProcessTool(name string) bool {
	return name == "terminal_exec" || name == "terminal_read" || name == "terminal_write" || name == "terminal_terminate"
}

func toolSuccessSummary(toolName string) string {
	switch strings.TrimSpace(toolName) {
	case "terminal_exec":
		return "terminal_exec"
	case "terminal_read":
		return "terminal_read"
	case "terminal_write":
		return "terminal_write"
	case "terminal_terminate":
		return "terminal_terminate"
	case "attachment_read", "attachment_materialize", "parent_file_copy", "image_read":
		return toolName
	case "file_write":
		return "file.updated"
	case "file_apply_patch":
		return "file_apply_patch.applied"
	case "todo_write":
		return "todos.updated"
	case "web_search_pages":
		return "web_search_pages"
	case "okf_get_index":
		return "okf_get_index"
	case "okf_search":
		return "okf.knowledge.lookup"
	case "okf_open":
		return "okf.concept.opened"
	case "skill_use":
		return "skill.activated"
	case "worker_agent_delegate":
		return "worker_agent.started"
	case "worker_agent_manage":
		return "worker_agent.managed"
	case "worker_agent_report":
		return "worker_agent.report"
	case "subagent_manage":
		return "delegation.managed"
	default:
		return "tool.success"
	}
}

func toolSuccessDetails(toolName string, data any) string {
	switch toolName {
	case "terminal_exec", "terminal_read", "terminal_write", "terminal_terminate":
		// Invocation success does not establish process exit or output coverage.
		facts, _ := data.(map[string]any)
		if facts["status"] == terminalProcessStatusRunning {
			return "Terminal process is still running. Use terminal_read with this process_id to collect needed output."
		}
		if facts["completed"] == true {
			return "Terminal process exited; see status and exit_code. Read any remaining output needed for the task."
		}
		return "Terminal process completion is unconfirmed; inspect the observation and available output."
	default:
		return "tool execution completed"
	}
}

func (h *builtInToolHandler) Execute(ctx context.Context, call ToolCall) (result ToolResult, err error) {
	if h == nil || h.r == nil {
		return ToolResult{}, fmt.Errorf("tool handler unavailable")
	}
	releaseFiles, err := h.r.taskFiles.acquire(ctx, h.r.threadID)
	if err != nil {
		return ToolResult{}, err
	}
	defer releaseFiles()
	toolName := strings.TrimSpace(call.Name)
	if toolName == "" {
		toolName = strings.TrimSpace(h.toolName)
	}
	defer func() {
		if sharedTerminalTool(toolName) {
			result.activityInput = map[string]any{"description": call.Args["description"], "terminal_ref": call.Args["terminal_ref"]}
		} else if commandProcessTool(toolName) {
			result.activityInput = terminalActivityInput(call.Args)
		} else {
			result.activityInput = cloneAnyMap(call.Args)
		}
	}()
	if h.activityUpdater != nil && (toolName == "terminal_read" || toolName == "terminal_write" || toolName == "terminal_terminate") {
		displayArgs := terminalActivityInput(call.Args)
		if proc, lookupErr := h.r.terminalProcessForTool(anyToString(call.Args["process_id"])); lookupErr == nil {
			displayArgs["command"] = proc.Snapshot().Command
		}
		h.activityUpdater(floretActivityForToolCall(toolName, displayArgs), nil)
	}
	outcome, err := h.r.handleToolCall(ctx, strings.TrimSpace(call.ID), toolName, cloneAnyMap(call.Args), h.activityUpdater)
	if err != nil {
		return ToolResult{}, err
	}
	if outcome != nil {
		defer func() { result.executionFacts = outcome.executionFacts }()
	}
	if outcome == nil {
		return ToolResult{ToolID: call.ID, ToolName: toolName, Status: toolResultStatusError, Summary: "Tool failed", Details: "empty tool outcome"}, nil
	}
	if outcome.Pending != nil {
		data, truncated := outcome.Result, isComputerUseTool(toolName) && computerSourceTruncated(outcome.Result)
		return ToolResult{
			ToolID:    strings.TrimSpace(call.ID),
			ToolName:  toolName,
			Status:    "pending",
			Summary:   strings.TrimSpace(outcome.Pending.Summary),
			Details:   strings.TrimSpace(outcome.Pending.Instruction),
			Data:      data,
			Pending:   outcome.Pending,
			Truncated: truncated,
		}, nil
	}
	if outcome.Success {
		if deferred, ok := outcome.Result.(*ruleDeferral); ok {
			return ToolResult{ToolID: call.ID, ToolName: toolName, Status: toolResultStatusSuccess, Summary: ruleContextRequired, Details: "No files changed. Reconsider the edit using the applicable project guidance. For sources marked read from line 1, read all pages with file_read before editing.", Data: map[string]any{"outcome": "deferred", "reason": ruleContextRequired, "mutation": "none", "files_changed": 0, "source_count": len(deferred.docs)}, ruleDelivery: deferred.docs}, nil
		}
		data, truncated := outcome.Result, isComputerUseTool(toolName) && computerSourceTruncated(outcome.Result)
		var rules []ruleDocument
		var pages []*FileReadResult
		extract := func(read *FileReadResult) {
			rules = append(rules, read.Rules...)
			read.Rules = nil
			if read.rulePath != "" {
				pages = append(pages, read)
			}
		}
		switch read := data.(type) {
		case FileReadResult:
			extract(&read)
			data = read
		case readonlyReadFilesResult:
			for _, item := range read.Files {
				if item.Result != nil {
					extract(item.Result)
				}
			}
			data = read
		case readonlyFindResult:
			rules, read.Rules = read.Rules, nil
			data = read
		}
		return ToolResult{
			ToolID:       strings.TrimSpace(call.ID),
			ToolName:     toolName,
			Status:       toolResultStatusSuccess,
			Summary:      toolSuccessSummary(toolName),
			Details:      toolSuccessDetails(toolName, data),
			Data:         data,
			Truncated:    truncated,
			Attachments:  append([]ToolAttachment(nil), outcome.Attachments...),
			ruleDelivery: rules,
			rulePages:    pages,
		}, nil
	}
	if outcome.ToolError != nil {
		outcome.ToolError.Normalize()
	}
	status := toolResultStatusError
	summary := "Tool failed"
	details := ""
	if outcome.ToolError != nil {
		details = strings.TrimSpace(outcome.ToolError.Message)
		switch outcome.ToolError.Code {
		case aitools.ErrorCodeTimeout:
			status = toolResultStatusTimeout
			summary = "tool.timeout"
		case aitools.ErrorCodeCanceled:
			status = toolResultStatusAborted
			summary = "tool.aborted"
		case aitools.ErrorCodePermissionDenied:
			summary = "permission_denied"
		}
	}
	if details == "" {
		details = "tool execution failed"
	}
	data, truncated := outcome.Result, isComputerUseTool(toolName) && computerSourceTruncated(outcome.Result)
	return ToolResult{
		ToolID:                strings.TrimSpace(call.ID),
		ToolName:              toolName,
		Status:                status,
		Summary:               summary,
		Details:               details,
		Data:                  data,
		Truncated:             truncated,
		Attachments:           append([]ToolAttachment(nil), outcome.Attachments...),
		Error:                 outcome.ToolError,
		cancellationConfirmed: outcome.cancellationConfirmed,
		dispatchErr:           outcome.dispatchErr,
		effectUncertain:       outcome.effectUncertain,
		executionFacts:        outcome.executionFacts,
	}, nil
}

func extractStringSlice(v any) []string {
	arr, ok := v.([]any)
	if !ok {
		if ss, ok := v.([]string); ok {
			out := make([]string, 0, len(ss))
			for _, item := range ss {
				item = strings.TrimSpace(item)
				if item != "" {
					out = append(out, item)
				}
			}
			return out
		}
		return nil
	}
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		s := strings.TrimSpace(anyToString(item))
		if s == "" {
			continue
		}
		out = append(out, s)
	}
	return out
}

func normalizeTruncatedToolPayload(toolName string, payload any) (any, bool, error) {
	toolName = strings.TrimSpace(toolName)
	// A failed invocation may have no result data; absence is not encoding loss.
	if payload == nil {
		return nil, false, nil
	}
	if isComputerUseTool(toolName) {
		return payload, false, nil
	}
	normalized, err := normalizeJSONCompatibleToolPayload(payload)
	if err != nil {
		return nil, false, err
	}
	payload = normalized
	switch toolName {
	case "app_author_get_status", "app_author_build", "app_author_capture":
		// Preserve identity and actionable readiness even when command output or
		// retained build evidence exceeds the ordinary result budget.
		record, ok := payload.(map[string]any)
		if !ok {
			return nil, false, fmt.Errorf("invalid app author result")
		}
		truncated := false
		for _, field := range []string{"artifacts", "build"} {
			raw, err := json.Marshal(record[field])
			if err != nil {
				return nil, false, err
			}
			if excerpt, cut := toolHeadTailPreview(string(raw), 4000), len(raw) > 4000; cut {
				record[field] = map[string]any{"raw": excerpt, "truncated": true}
				truncated = true
			}
		}
		cut, err := boundAuthorCapabilityPreview(record)
		if err != nil {
			return nil, false, err
		}
		truncated = truncated || cut
		return record, truncated, nil
	case "terminal_exec", "terminal_read", "terminal_write", "terminal_terminate":
		// Pagination owns output and cursor together; never truncate this page again.
		return payload, false, nil
	case "attachment_read", "attachment_materialize", "parent_file_copy", "image_read":
		return payload, false, nil
	case "file_write":
		return normalizeFileMutationPayload(payload)
	case "file_apply_patch":
		return normalizeApplyPatchPayload(payload)
	case "todo_write":
		return normalizeTodosPayload(payload)
	case "subagent_manage":
		return payload, false, nil
	case "subagent_report", "subagent_read_events", "thread_query", "content_read", "thread_read", "okf_get_index", "okf_search", "okf_open", "file_search", "path_find", "file_read", "file_read_many", "skill_use", "source_list", "tessiven_list_runtimes", "tessiven_inspect_runtime", "tessiven_manage_runtime", "tessiven_read_schema", "tessiven_list_canvases", "tessiven_read_canvas", "tessiven_search_canvas", "tessiven_list_versions", "tessiven_validate_canvas", "tessiven_save_canvas", "tessiven_edit_canvas":
		// These executors already bound their content. Keep the typed shape;
		// truncating an entire JSON object destroys every usable result field.
		return payload, false, nil
	default:
		if payload == nil {
			return nil, false, nil
		}
		b, err := json.Marshal(payload)
		if err != nil {
			return nil, false, err
		}
		trimmed, truncated := toolHeadTailPreview(string(b), modelToolPreviewBytes), len(b) > modelToolPreviewBytes
		if truncated {
			return map[string]any{"raw": trimmed, "truncated": true}, true, nil
		}
		normalized, err := decodeToolJSON(b)
		if err != nil {
			return nil, false, err
		}
		return normalized, false, nil
	}
}

func decodeToolJSON(raw []byte) (any, error) {
	var value any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&value); err != nil {
		return nil, err
	}
	return value, nil
}

func normalizeJSONCompatibleToolPayload(payload any) (any, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	return decodeToolJSON(raw)
}

func normalizeTodosPayload(payload any) (any, bool, error) {
	normalized := payload
	record, ok := normalized.(map[string]any)
	if !ok || record == nil {
		return normalized, false, nil
	}
	truncated := false
	if todos, ok := record["todos"].([]any); ok {
		truncated = truncateTodoActivityItems(todos) || truncated
	}
	if result, ok := record["result"].(map[string]any); ok {
		if todos, ok := result["todos"].([]any); ok {
			truncated = truncateTodoActivityItems(todos) || truncated
		}
	}
	if args, ok := record["args"].(map[string]any); ok {
		if todos, ok := args["todos"].([]any); ok {
			truncated = truncateTodoActivityItems(todos) || truncated
		}
	}
	if explanation, ok := record["explanation"].(string); ok {
		trimmed, hit := truncateByRunes(explanation, 500)
		record["explanation"] = trimmed
		truncated = truncated || hit
	}
	if truncated {
		record["truncated"] = true
	}
	return record, truncated, nil
}

func truncateTodoActivityItems(items []any) bool {
	truncated := false
	for _, raw := range items {
		item, ok := raw.(map[string]any)
		if !ok || item == nil {
			continue
		}
		for _, field := range []string{"id", "content", "note"} {
			value, ok := item[field].(string)
			if !ok {
				continue
			}
			limit := 240
			if field == "id" {
				limit = 80
			}
			trimmed, hit := truncateByRunes(value, limit)
			item[field] = trimmed
			truncated = truncated || hit
		}
	}
	return truncated
}

func normalizeFileMutationPayload(payload any) (any, bool, error) {
	normalized := payload
	record, ok := normalized.(map[string]any)
	if !ok || record == nil {
		return normalized, false, nil
	}
	truncated := truncateFileMutationRecord(record)
	return record, truncated, nil
}

func normalizeApplyPatchPayload(payload any) (any, bool, error) {
	normalized := payload
	record, ok := normalized.(map[string]any)
	if !ok || record == nil {
		return normalized, false, nil
	}
	truncated := false
	if mutations, ok := record["mutations"].([]any); ok {
		for _, raw := range mutations {
			mutation, ok := raw.(map[string]any)
			if !ok || mutation == nil {
				continue
			}
			truncated = truncateFileMutationRecord(mutation) || truncated
		}
	}
	if truncated {
		record["truncated"] = true
	}
	return record, truncated, nil
}

func truncateFileMutationRecord(record map[string]any) bool {
	truncated := false
	if diff, ok := record["unified_diff"].(string); ok {
		trimmed, hit := truncateByRunes(diff, maxMutationPatchRunes)
		record["unified_diff"] = trimmed
		truncated = truncated || hit
	}
	if truncated {
		record["truncated"] = true
	}
	return truncated
}

func truncateByRunes(in string, max int) (string, bool) {
	if max <= 0 {
		return "", in != ""
	}
	runes := []rune(in)
	if len(runes) <= max {
		return in, false
	}
	return string(runes[:max]), true
}

func subagentsToolInputSchema() map[string]any {
	return map[string]any{
		"type": "object",
		"properties": map[string]any{
			"action": map[string]any{
				"type": "string",
				"enum": []string{"spawn", "send_input", "await", "wait", "list", "status", "inspect", "close", "close_all"},
			},
			"task_name": map[string]any{
				"type":        "string",
				"maxLength":   140,
				"description": "Required for spawn only: 1-5 English Title Case words.",
			},
			"task_description": map[string]any{"type": "string", "maxLength": 500, "description": "Required for spawn only: nonempty task summary."},
			"message":          map[string]any{"type": "string", "maxLength": 4000, "description": "Required for spawn and send_input only: nonempty instructions. send_input accepts at most 4000 UTF-8 bytes after trimming."},
			"context_mode": map[string]any{
				"type":        "string",
				"enum":        []string{subagentContextModeMissionOnly, subagentContextModeFullHistory},
				"description": "Optional for spawn only; defaults to mission_only.",
			},
			"ids": map[string]any{
				"type":        "array",
				"items":       map[string]any{"type": "string"},
				"description": "Nonempty child references required for await and wait; optional for status/inspect. For status/inspect, target and ids form a deduplicated union, target first. No other action accepts ids.",
			},
			"timeout_ms":   map[string]any{"type": "integer", "minimum": 10000, "maximum": 1200000, "description": "Optional for wait only; defaults to 300000 ms."},
			"until":        map[string]any{"type": "string", "enum": []string{"all", "any"}, "description": "Optional for await only. Defaults to all; any returns when at least one selected execution settles."},
			"target":       map[string]any{"type": "string", "description": "Required for send_input and close; optional for status/inspect, combined with ids. No other action accepts target. Use a direct child reference returned by subagent_manage."},
			"scope":        map[string]any{"type": "string", "enum": []string{"current_thread"}, "description": "Optional for close_all only; defaults to current_thread. All unfinished direct children of this parent thread, including earlier turns; no target, ids or list filters."},
			"running_only": map[string]any{"type": "boolean", "description": "Optional for list only; true excludes terminal children. Defaults to false."},
			"limit":        map[string]any{"type": "integer", "minimum": 1, "maximum": 200, "description": "Optional for list only; defaults to 50."},
		},
		"required":             []string{"action"},
		"additionalProperties": false,
	}
}

func toolSchemaRaw(m map[string]any) json.RawMessage {
	b, _ := json.Marshal(normalizeToolSchemaValue(m))
	return b
}

// normalizeToolSchemaValue is the single construction boundary for provider
// tool schemas. JSON Schema's required keyword is an array when present; a
// nil Go slice must never become JSON null in a provider request.
func normalizeToolSchemaValue(value any) any {
	switch typed := value.(type) {
	case map[string]any:
		out := make(map[string]any, len(typed))
		for key, item := range typed {
			if key == "required" && isNilToolSchemaValue(item) {
				out[key] = []string{}
				continue
			}
			out[key] = normalizeToolSchemaValue(item)
		}
		return out
	case []any:
		out := make([]any, len(typed))
		for i, item := range typed {
			out[i] = normalizeToolSchemaValue(item)
		}
		return out
	default:
		return value
	}
}

func isNilToolSchemaValue(value any) bool {
	if value == nil {
		return true
	}
	switch typed := value.(type) {
	case []string:
		return typed == nil
	case []any:
		return typed == nil
	default:
		return false
	}
}

func filePresentDefinition(managed bool) ToolDef {
	location := "Use authorized files outside app state. Task scratch files are ineligible."
	path := "Existing final file outside app state, never scratch."
	if managed {
		location = "Use only files in this automation run's outputs/ directory."
		path = "Existing final file under this run's outputs/ directory. Relative paths resolve from the attempt directory."
	}
	return ToolDef{
		Name:        "file_present",
		Description: location + " Verify a regular file and add it to the task file list. Returns absolute path, size, MIME and SHA-256. Never creates, copies, moves or uploads files.",
		InputSchema: toolSchemaRaw(map[string]any{"type": "object", "properties": map[string]any{
			"file_path": map[string]any{"type": "string", "minLength": 1, "description": path},
			"title":     map[string]any{"type": "string", "maxLength": 240},
		}, "required": []string{"file_path"}, "additionalProperties": false}),
		Visibility: ToolVisibilitySharedReadonly, Capabilities: []ToolCapabilityClass{ToolCapabilityReadonlyLocal}, Source: "builtin", Namespace: "builtin.file", Priority: 100,
	}
}

func builtInToolDefinitions() []ToolDef {
	return builtInToolDefinitionsForWorkspace(false)
}

func builtInToolDefinitionsForWorkspace(managedOutputs bool) []ToolDef {
	toSchema := toolSchemaRaw
	targetIDProperty := map[string]any{"type": "string", "description": "Used only when this thread explicitly routes tools to a target executor; otherwise execution is local."}
	withTargetID := func(properties map[string]any) map[string]any {
		out := make(map[string]any, len(properties)+1)
		for key, value := range properties {
			out[key] = value
		}
		out["target_id"] = targetIDProperty
		return out
	}
	defs := []ToolDef{
		{
			Name:        "parent_file_copy",
			Description: "Fetch one current parent scratch file into this side conversation when needed. Use its exact parent scratch path or a path relative to parent scratch. Returns a new independent file_path. No project files, directories, links or live processes.",
			InputSchema: toSchema(map[string]any{"type": "object", "properties": map[string]any{"file_path": map[string]any{"type": "string", "minLength": 1, "maxLength": 4096}}, "required": []string{"file_path"}, "additionalProperties": false}),
			Mutating:    true, RequiresApproval: true, Visibility: ToolVisibilityStandard,
			Capabilities: []ToolCapabilityClass{ToolCapabilityMutation},
			Source:       "builtin", Namespace: "builtin.file", Priority: 100,
		},
		{
			Name:        "attachment_materialize",
			Description: "Copy an admitted attachment or media:v1 image into this thread's scratch directory for local processing. Returns a new independent work file; never changes the original. Supply only its locator.",
			InputSchema: toSchema(map[string]any{"type": "object", "properties": map[string]any{"locator": map[string]any{"type": "string", "minLength": 1, "maxLength": 1024}}, "required": []string{"locator"}, "additionalProperties": false}),
			Mutating:    true, RequiresApproval: true, Visibility: ToolVisibilityStandard,
			Capabilities: []ToolCapabilityClass{ToolCapabilityMutation},
			Source:       "builtin", Namespace: "builtin.attachment", Priority: 100,
		},
		{
			Name:             "attachment_read",
			Description:      "Read a UTF-8 thread attachment by manifest locator. Continue with next_cursor while truncated.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"locator": map[string]any{"type": "string", "minLength": 1, "maxLength": 1024}, "cursor": map[string]any{"type": "string", "maxLength": 2048}, "max_bytes": map[string]any{"type": "integer", "minimum": 1}, "max_lines": map[string]any{"type": "integer", "minimum": 1}}, "required": []string{"locator"}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilitySharedReadonly,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:           "builtin",
			Namespace:        "builtin.attachment",
			Priority:         100,
		},
		{
			Name:        "image_read",
			Description: "Inspect PNG, JPEG, WebP or first GIF frame. Use exactly one of file_path or a media:v1 locator. A full file read returns a media:v1 locator. Locator reads reject target_id. Optional crop works with both sources without resizing. Returns width, height, size_bytes. Limits: files/crops 10 MiB, computer screenshots 16 MiB, 16384 pixels per side, 32 megapixels.",
			InputSchema: toSchema(map[string]any{"type": "object", "properties": withTargetID(map[string]any{
				"crop": map[string]any{"type": "object", "description": "Rectangle in original image pixels for file_path or locator. No CSS units.", "properties": map[string]any{
					"x": map[string]any{"type": "integer", "minimum": 0}, "y": map[string]any{"type": "integer", "minimum": 0},
					"width": map[string]any{"type": "integer", "minimum": 1}, "height": map[string]any{"type": "integer", "minimum": 1},
				}, "required": []string{"x", "y", "width", "height"}, "additionalProperties": false},
				"locator":   map[string]any{"type": "string", "pattern": canonicalMediaLocatorPattern.String(), "description": "Immutable snapshot, even after file changes. Omit file_path."},
				"file_path": map[string]any{"type": "string", "minLength": 1, "description": "Current file, relative to cwd or authorized absolute path. Omit locator."},
			}), "additionalProperties": false}),
			Visibility:   ToolVisibilitySharedReadonly,
			Capabilities: []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:       "builtin", Namespace: "builtin.image", Priority: 100,
		},
		{
			Name:             "file_read",
			Description:      "Read a scoped UTF-8 text file without a shell. Returns complete lines within an 8,000-byte page; continue at next_offset when truncated. total_lines is known only at EOF; oversized lines fail explicitly. Prefer this for simple text reads.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"path": map[string]any{"type": "string"}, "offset": map[string]any{"type": "integer", "minimum": 0, "description": "Starting line, 1-based; omitted or 0 starts at 1."}, "limit": map[string]any{"type": "integer", "minimum": 1, "maximum": maxFileReadLimit, "description": "Maximum lines; default 200. Byte limits may return fewer."}}, "required": []string{"path"}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilitySharedReadonly,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:           "builtin",
			Namespace:        "builtin.readonly",
			Priority:         100,
		},
		{
			Name:             "file_read_many",
			Description:      "Read initial text pages with per-file status. If the batch is truncated, resume paths at next_index (0-based); continue individual files with file_read at next_offset.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"paths": map[string]any{"type": "array", "minItems": 1, "maxItems": readonlyReadFilesMaxFiles, "items": map[string]any{"type": "string"}}, "limit": map[string]any{"type": "integer", "minimum": 1, "maximum": maxFileReadLimit, "description": "Maximum lines per file; default 120."}}, "required": []string{"paths"}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilitySharedReadonly,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:           "builtin",
			Namespace:        "builtin.readonly",
			Priority:         100,
		},
		{
			Name:             "file_search",
			Description:      "Search readable files by regex or fixed_strings. Paths default to cwd. Recursion skips hidden entries and links. Narrow truncated searches.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"query": map[string]any{"type": "string"}, "paths": map[string]any{"type": "array", "items": map[string]any{"type": "string"}}, "glob": map[string]any{"type": "array", "items": map[string]any{"type": "string"}}, "case_sensitive": map[string]any{"type": "boolean"}, "fixed_strings": map[string]any{"type": "boolean"}, "max_matches": map[string]any{"type": "integer", "minimum": 1, "maximum": 1000}, "context_lines": map[string]any{"type": "integer", "minimum": 0, "maximum": 10}}, "required": []string{"query"}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilityReadonlyExclusive,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:           "builtin",
			Namespace:        "builtin.readonly",
			Priority:         100,
		},
		{
			Name:             "path_find",
			Description:      "Find scoped files and directories without a shell. Matches basenames recursively, not relative-path glob patterns; does not follow symlinks or apply gitignore. Hidden entries are excluded by default. Truncated results are incomplete; narrow root or name.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"root": map[string]any{"type": "string"}, "name": map[string]any{"type": "string", "description": "Basename pattern: *, ? and character classes; omitted matches all."}, "type": map[string]any{"type": "string", "enum": []string{"file", "dir", "directory", "symlink", "any"}}, "max_results": map[string]any{"type": "integer", "minimum": 1, "maximum": 1000, "description": "Default 200."}, "max_depth": map[string]any{"type": "integer", "minimum": 0, "maximum": 32, "description": "Default 8; 0 also uses the default."}, "include_hidden": map[string]any{"type": "boolean"}}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilitySharedReadonly,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:           "builtin",
			Namespace:        "builtin.readonly",
			Priority:         100,
		},
		filePresentDefinition(managedOutputs),
		{
			Name:             "file_write",
			Description:      "Create or overwrite a text file with its full content. Use file_apply_patch for contextual edits to existing files.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": withTargetID(map[string]any{"file_path": map[string]any{"type": "string", "description": "Working-directory-relative or authorized absolute path."}, "content": map[string]any{"type": "string"}}), "required": []string{"file_path", "content"}, "additionalProperties": false}),
			Mutating:         true,
			RequiresApproval: true,
			Visibility:       ToolVisibilityStandard,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityMutation},
			Source:           "builtin",
			Namespace:        "builtin.file",
			Priority:         100,
		},
		{
			Name:             "file_apply_patch",
			Description:      "Use Begin/End Patch for one or more files under writable runtime roots. Relative paths resolve from cwd. Read affected text first and include unique context. Use the first match per pass: exact lines, then ignoring trailing whitespace, surrounding whitespace, then selected Unicode punctuation and space differences. Context preserves source text. Added lines are literal with no automatic indentation.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": withTargetID(map[string]any{"input": map[string]any{"type": "string", "description": "*** Begin Patch ... *** End Patch. Operations: *** Add File:, *** Delete File:, *** Update File:, *** Move to:. Lines: + added, - removed, space context. @@ context anchors; *** End of File anchors EOF; additions alone append. One file header per canonical path; non-overlapping chunks in original file order. Exact, uniquely located disjoint chunks may be reordered. Anchors and EOF constrain the search. Unchanged lines retain their endings; insertions use the first existing ending (LF for new files), and nonempty updates end with a newline. The full change diff is in Activity; inspect affected content when needed."}}), "required": []string{"input"}, "additionalProperties": false}),
			Mutating:         true,
			RequiresApproval: true,
			Visibility:       ToolVisibilityStandard,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityMutation},
			Source:           "builtin",
			Namespace:        "builtin.text",
			Priority:         100,
		},
		{
			Name:             "terminal_exec",
			Description:      "Default for ordinary commands, builds and tests in a dedicated local PTY. Use available floeterm tools for user-visible shared shells. Never substitute a new process for a specified terminal. Prefer file_read/file_read_many for text and path_find for file discovery. Waits 5 seconds by default. yield_ms controls waiting, not the command's runtime. Returns exit_code or status=running with process_id. Use terminal_read to observe progress and completion. Results update without starting a new conversation turn. Commands have a 30-minute runtime limit. terminal_terminate, Service shutdown and initial wait cancellation stop the command. Cancelling a read leaves it running. Keep commands in the foreground. Do not use nohup, disown, setsid or backgrounding to leave services running. On macOS/Linux exit cleans up the PTY process group. Escaping it is unsupported.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"command": map[string]any{"type": "string"}, "stdin": map[string]any{"type": "string", "maxLength": 200000, "description": "Interactive PTY input; does not close stdin or send EOF. Echo alone is not command completion."}, "cwd": map[string]any{"type": "string", "description": "The run working directory is the default and relative base. Nonempty cwd and workdir must resolve to the same directory or execution fails."}, "workdir": map[string]any{"type": "string", "description": "Prefer cwd. Both nonempty paths must resolve to the same directory."}, "yield_ms": map[string]any{"type": "integer", "minimum": 0, "maximum": 30000, "description": "Initial wait in milliseconds; omitted or 0 uses 5000. This does not set a command runtime timeout."}, "description": map[string]any{"type": "string", "maxLength": 200}}, "required": []string{"command"}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilityStandard,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityShell, ToolCapabilityOpenWorld},
			Source:           "builtin",
			Namespace:        "builtin.terminal",
			Priority:         100,
		},
		{
			Name:             "terminal_read",
			Description:      "Read the output stream for a terminal_exec process_id. Get a bounded output page after after_seq. Continue from last_seq when has_more. Waits up to 60 seconds, returning sooner on output or exit; wait_expired does not stop the command. Use further reads when completion is needed for the task; command completion does not start a new conversation turn. Retained final output remains readable after restart; an unavailable observation does not prove the command stopped.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"process_id": map[string]any{"type": "string"}, "description": map[string]any{"type": "string", "minLength": 1, "maxLength": terminalDescriptionMaxRunes, "description": "User-facing command/task description in the user's language."}, "after_seq": map[string]any{"type": "integer", "minimum": 0, "description": "0 for the first read; then the previous result's last_seq unchanged."}}, "required": []string{"process_id", "after_seq"}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilityStandard,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityShell},
			Source:           "builtin",
			Namespace:        "builtin.terminal",
			Priority:         100,
		},
		{
			Name:             "terminal_write",
			Description:      "Write to a running terminal_exec process_id. Append a newline to submit. Check results with terminal_read.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"process_id": map[string]any{"type": "string"}, "input": map[string]any{"type": "string", "maxLength": 200000}, "description": map[string]any{"type": "string", "minLength": 1, "maxLength": terminalDescriptionMaxRunes, "description": "User-facing intent in the user's language; omit input values and secrets."}}, "required": []string{"process_id", "input"}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilityStandard,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityShell},
			Source:           "builtin",
			Namespace:        "builtin.terminal",
			Priority:         100,
		},
		{
			Name:             "terminal_terminate",
			Description:      "Stop only the terminal_exec command identified by process_id.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"process_id": map[string]any{"type": "string"}, "description": map[string]any{"type": "string", "minLength": 1, "maxLength": terminalDescriptionMaxRunes, "description": "User-facing command/task being stopped, in the user's language."}}, "required": []string{"process_id"}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilityStandard,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityShell},
			Source:           "builtin",
			Namespace:        "builtin.terminal",
			Priority:         100,
		},
		{
			Name:             "okf_get_index",
			Description:      "Browse the embedded Redeven repository knowledge index.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"section": map[string]any{"type": "string", "description": "Section title or slug."}}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilitySharedReadonly,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:           "builtin",
			Namespace:        "builtin.okf",
			Priority:         100,
		},
		{
			Name:             "okf_search",
			Description:      "Search embedded Redeven knowledge. Returns candidate summaries and snippets; open a concept with okf_open for details. has_more indicates additional candidates.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"query": map[string]any{"type": "string"}, "max_results": map[string]any{"type": "integer", "minimum": 1, "maximum": 8, "description": "Default 3."}, "type": map[string]any{"type": "string", "description": "Exact concept type filter."}, "tags": map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": "Matches any requested tag."}}, "required": []string{"query"}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilitySharedReadonly,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:           "builtin",
			Namespace:        "builtin.okf",
			Priority:         100,
		},
		{
			Name:             "okf_open",
			Description:      "Open exactly one concept_id or path. Omit section for Summary and the section catalog; otherwise read that section.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"concept_id": map[string]any{"type": "string", "description": "ID from okf_get_index/search."}, "path": map[string]any{"type": "string", "description": "OKF concept path."}, "section": map[string]any{"type": "string", "description": "Section id or title."}, "include_evidence": map[string]any{"type": "boolean", "description": "Include structured Evidence references."}, "body_offset": map[string]any{"type": "integer", "minimum": 0, "description": "Rune offset into the section."}, "body_limit": map[string]any{"type": "integer", "minimum": 1000, "maximum": 20000, "description": "Maximum section runes; default 12000."}}, "additionalProperties": false}),
			Mutating:         false,
			RequiresApproval: false,
			Visibility:       ToolVisibilitySharedReadonly,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:           "builtin",
			Namespace:        "builtin.okf",
			Priority:         100,
		},
		{
			Name:             "skill_use",
			Description:      "Read current skill instructions by name and record activation. Repeated calls return the full body.",
			InputSchema:      toSchema(map[string]any{"type": "object", "properties": map[string]any{"name": map[string]any{"type": "string"}, "reason": map[string]any{"type": "string"}}, "required": []string{"name"}, "additionalProperties": false}),
			Mutating:         false,
			Visibility:       ToolVisibilityStandard,
			RequiresApproval: true,
			Capabilities:     []ToolCapabilityClass{ToolCapabilityReadonlyLocal},
			Source:           "builtin",
			Namespace:        "builtin.skill",
			Priority:         100,
		},
		{
			Name:        "worker_agent_delegate",
			Description: "Delegate one bounded assignment. An authorized Redi Worker can use the assigned workspace and sandboxed commands when repository_id is supplied. It can also use explicitly selected sources (UTF-8 documents or uploads, 96 KiB combined), web and selected extensions. Approved copies exclude additional inputs. Without a repository, name an authorized CLI explicitly for a standalone task in a new temporary directory; otherwise use an authorized Redi Worker. A CLI owns its tools, settings, approvals and access beyond that directory. For approved copies specify an independent offline check. CLIs do not inherit role extensions. End this turn after admitting all requested independent assignments. Review the asynchronous result and acknowledge it; never automatically replay an interrupted assignment.",
			InputSchema: toSchema(map[string]any{"type": "object", "properties": map[string]any{
				"worker_agent_id": workerSelectionSchema(),
				"materials":       map[string]any{"type": "array", "maxItems": 8, "items": map[string]any{"type": "object", "properties": map[string]any{"id": map[string]any{"type": "string"}, "sha256": map[string]any{"type": "string"}}, "required": []string{"id", "sha256"}, "additionalProperties": false}},
				"resource_ids":    map[string]any{"type": "array", "maxItems": 8, "items": map[string]any{"type": "string"}},
				"use_web":         map[string]any{"type": "boolean"}, "extensions": map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "maxItems": 16, "description": "Only the exact Worker capability keys needed for this assignment. Omit for no extensions."},
				"work_item_id":         map[string]any{"type": "string", "description": "Exact linked work item ID, never infer from message order."},
				"previous_run_id":      map[string]any{"type": "string", "description": "Only for a deliberate follow-up: supply the latest terminal work_id after reviewing its effects and acknowledging it. Never replay an uncertain effect."},
				"returned_sha256":      map[string]any{"type": "string", "description": "Required only after the user edits and returns this attempt. Review the current item and user_return in read_output. Preserve their edits; the old tests no longer apply. Never delegate while user_editing."},
				"repository_id":        map[string]any{"type": "string", "description": "Choose one authorized repository ID from the project worker repositories in your context. Do not supply a path."},
				"verification_command": map[string]any{"type": "string", "minLength": 1, "maxLength": 8192, "description": "Required only for an approved delivery copy. Choose an offline regression check for the acceptance criteria. Redeven runs it once on a fresh copy with the proposed patch. It must leave the patch unchanged."},
				"task":                 map[string]any{"type": "string", "minLength": 1, "maxLength": 24576, "description": "Bounded task instructions for this Worker."},
			}, "required": []string{"work_item_id", "task"}, "additionalProperties": false}),
			Mutating:     true,
			Visibility:   ToolVisibilityStandard,
			Capabilities: []ToolCapabilityClass{ToolCapabilityDelegation, ToolCapabilityMutation, ToolCapabilityOpenWorld},
			Source:       "builtin",
			Namespace:    "builtin.project_worker",
			Priority:     100,
		},
		{
			Name:        "worker_agent_manage",
			Description: "Open an independent work item (goal and acceptance_criteria; optional repository_id). Multiple items can run concurrently. List this role's work with action=list and offset, then follow an existing ordinary item by work_item_id without copying another conversation or granting permissions. Never follow internal executions. Use note with work_id and note for a user supplement to a running ordinary item. It is saved for review only, not delivered to the live process. Cancel a run by work_id. To accept provide evidence and the reviewed and acknowledged completed work_id; for a coordination parent with verified children supply work_item_id instead. Never substitute a role response for a Worker report.",
			InputSchema: toSchema(map[string]any{"type": "object", "properties": map[string]any{
				"action":       map[string]any{"type": "string", "enum": []string{"open", "list", "follow", "note", "cancel", "accept"}},
				"note":         map[string]any{"type": "string", "minLength": 1, "maxLength": 512},
				"work_item_id": map[string]any{"type": "string"}, "offset": map[string]any{"type": "integer", "minimum": 0},
				"repository_id": map[string]any{"type": "string"}, "goal": map[string]any{"type": "string", "maxLength": 512}, "acceptance_criteria": map[string]any{"type": "string", "maxLength": 2048}, "evidence": map[string]any{"type": "string", "maxLength": 2048},
				"work_id": map[string]any{"type": "string", "minLength": 1, "maxLength": 128},
			}, "required": []string{"action"}, "additionalProperties": false}),
			Mutating:     true,
			Visibility:   ToolVisibilityStandard,
			Capabilities: []ToolCapabilityClass{ToolCapabilityDelegation, ToolCapabilityMutation},
			Source:       "builtin",
			Namespace:    "builtin.project_worker",
			Priority:     100,
		},
		{
			Name:        "worker_agent_report",
			Description: "Only after a terminal notice, read retained Worker output (after_seq defaults to zero) or acknowledge a report for this role. Never poll. For acceptance inspect the completed output through its final chunk. If has_more, pass next_after_seq as after_seq for the next page, or final_chunk_after_seq for the final chunk. Acknowledgment alone is not review. Neither action starts, stops or verifies a Worker.",
			InputSchema: toSchema(map[string]any{"type": "object", "properties": map[string]any{
				"action":    map[string]any{"type": "string", "enum": []string{"read_output", "acknowledge"}},
				"after_seq": map[string]any{"type": "integer", "minimum": 0},
				"work_id":   map[string]any{"type": "string", "minLength": 1, "maxLength": 128},
			}, "required": []string{"action", "work_id"}, "additionalProperties": false}),
			Visibility:   ToolVisibilitySharedReadonly,
			Capabilities: []ToolCapabilityClass{ToolCapabilityInteraction},
			Source:       "builtin",
			Namespace:    "builtin.project_worker",
			Priority:     100,
		},
		{
			Name:         "subagent_manage",
			Description:  "Manage direct child threads; inherited history does not transfer ownership. spawn requires task_name, task_description and message (task instructions and execution authorization). context_mode: mission_only (default) or full_history. send_input requires target and message: steers an active child or starts a new turn when idle, including after completion. close requires target; close_all cancels all unfinished direct children of the current parent thread, including earlier turns. Neither deletes threads or history; later send_input can continue them. accepted/accepted_count confirms cancellation admission; stopped/stopped_count (also closed/closed_count) confirms settled execution, not rollback of child effects. Already-terminal children are not counted. status/inspect require target or ids (deduplicated union, target first); await and wait require ids. Fields apply only to their documented actions; omit all others. status returns metadata. Do independent work first. When only child results remain, await the remaining ids once (until: all by default, or any). Do not poll or end the answer while waiting. Use bounded wait for a real timed decision; it also returns on child events. await/wait/inspect include available complete reports in handoffs[].content and failures in items[].failure.",
			InputSchema:  toSchema(subagentsToolInputSchema()),
			Mutating:     false,
			Visibility:   ToolVisibilityDelegationControl,
			Capabilities: []ToolCapabilityClass{ToolCapabilityDelegation},
			Source:       "builtin",
			Namespace:    "builtin.subagent",
			Priority:     100,
		},
	}
	defs = append(defs, builtInTessivenToolDefinitions()...)
	defs = append(defs, extensionToolDefinitions()...)
	defs = append(defs, sharedTerminalDefinitions()...)
	defs = append(defs, builtInPluginAuthorToolDefinitions()...)
	defs = append(defs, builtInAutomationToolDefinitions()...)
	defs = append(defs, projectToolDefinitions()...)
	defs = append(defs, documentToolDefinitions()...)
	defs = append(defs, builtInThreadQueryToolDefinitions()...)
	defs = append(defs, builtInParentEventToolDefinitions()...)
	defs = append(defs, builtInComputerToolDefinitions()...)
	defs = append(defs, floretNativeToolDefinitions()...)
	for i := range defs {
		defs[i].Strict = true
		defs[i].Presentation = aitools.MustPresentationSpec(defs[i].Name)
	}
	return defs
}

func builtInControlSignalDefinitions() []ToolDef {
	toSchema := toolSchemaRaw
	defs := make([]ToolDef, 0, 1)
	for _, core := range flruntime.CoreControlDefinitions() {
		name := "user_ask"
		defs = append(defs, ToolDef{
			Name:         name,
			Description:  strings.TrimSpace(core.Description),
			InputSchema:  toSchema(core.InputSchema),
			Mutating:     false,
			Visibility:   ToolVisibilityControl,
			Capabilities: []ToolCapabilityClass{ToolCapabilityInteraction},
			Source:       "floret",
			Namespace:    "floret.core_signal",
			Priority:     100,
		})
	}
	for i := range defs {
		defs[i].Strict = true
		defs[i].Presentation = aitools.MustPresentationSpec(defs[i].Name)
	}
	return defs
}

func builtInModelCapabilityDefinitions() []ToolDef {
	tools := builtInToolDefinitions()
	signals := builtInControlSignalDefinitions()
	out := make([]ToolDef, 0, len(tools)+len(signals))
	out = append(out, tools...)
	out = append(out, signals...)
	return out
}

func registerBuiltInTools(reg *InMemoryToolRegistry, r *run, webBindings ...map[string]webToolBinding) error {
	if reg == nil {
		return fmt.Errorf("nil tool registry")
	}
	work, err := r.resolveFlowerWork(context.Background())
	if err != nil {
		return err
	}
	computerEnabled := r == nil || r.cfg.IsComputerUseEnabled()
	if r != nil && r.host.computerUseEnabled != nil {
		computerEnabled = r.host.computerUseEnabled()
	}
	managedOutputs := r != nil && r.isolatedAutomation && r.scope.PathContext().DefaultRootID == automationAttemptRoot
	docsEnabled := work == nil && r.documentAccess(context.Background())
	for _, def := range builtInToolDefinitionsForWorkspace(managedOutputs) {
		if def.Namespace == "builtin.docs" && !docsEnabled {
			continue
		}
		if sharedTerminalTool(def.Name) && (!r.canShareTerminal() || work != nil && work.Binding.Kind != "project.role") {
			continue
		}
		if def.Namespace == "builtin.project" {
			if !r.projectToolRoot() || (def.Mutating && !r.projectMutationAllowed()) {
				continue
			}
			if def.Name == "environment_projects" {
				if work != nil || !r.environmentProjectRoot(context.Background()) {
					continue
				}
			} else if work == nil || work.Binding.Kind != "project.role" || !work.Profile.AllowsTool(def.Name) {
				continue
			}
		}
		if isExtensionTool(def.Name) {
			meta, ok := r.extensionPrincipal()
			if !ok || work != nil || def.Name == "extension_change" && !meta.CanAdmin {
				continue
			}
		}
		if !flowerWorkToolAllowed(work, def.Name) {
			continue
		}
		if def.Name == "subagent_report" && (r == nil || r.subagentDepth == 0) {
			continue
		}
		if isComputerUseToolName(def.Name) && !computerEnabled {
			continue
		}
		if def.Name == "parent_file_copy" && (r == nil || r.host.copyParentFile == nil) {
			continue
		}
		if def.Name == "attachment_materialize" && (r == nil || r.host.openLiveAttachment == nil || r.stateDir == "" || r.threadID == "") {
			continue
		}
		if def.Name == "attachment_read" && (r == nil || r.host.openLiveAttachment == nil || !r.attachmentToolReadEnabled) {
			continue
		}
		if isFloretNativeTool(def.Name) && len(webBindings) > 0 {
			binding, ok := webBindings[0][def.Name]
			if !ok {
				continue
			}
			def = nativeWebToolDefinition(def.Name, binding)
		} else if def.Name == "web_search_pages" && (r == nil || !r.webSearch.LocalTool()) {
			continue
		}
		if !r.allowSubagentDelegate {
			switch def.Name {
			case "subagent_manage":
				continue
			}
		}
		if def.Name == "project_automation_create" && (r == nil || !r.canCreateRoleAutomation() || work == nil || work.Binding.Kind != "project.role") {
			continue
		}
		if def.Name == "worker_agent_delegate" || def.Name == "worker_agent_manage" || def.Name == "worker_agent_report" {
			if r == nil || work == nil || work.Binding.Kind != "project.role" || r.host.workerAgents == nil || r.sessionMeta == nil || !r.sessionMeta.CanRead {
				continue
			}
			if r.threadID != r.host.authorityThreadID || r.subagentDepth != 0 || !r.workerInteractionAllowed() || (def.Name != "worker_agent_report" && !session.AllowsProcessLaunch(r.sessionMeta)) || (def.Name == "worker_agent_delegate" && r.toolTargetPolicy.requiresExplicitTarget()) {
				continue
			}
		}
		if err := reg.Register(def); err != nil {
			return err
		}
	}
	return nil
}
