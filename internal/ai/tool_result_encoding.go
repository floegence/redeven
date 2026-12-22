package ai

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"

	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/toolnames"

	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/logsafe"
)

const (
	computerResultMaxBytes     = 1 << 20
	computerResultArchiveBytes = 64 << 10
)

// Execution owns these facts. Arbitrary result data and presentation cannot
// establish effect completion or authorize a target.
type toolExecutionFacts struct {
	callID           string
	toolName         string
	targetID         string
	completed        bool
	completedActions []string
	needsObservation bool
}

type encodedModelToolResult struct {
	result     ToolResult
	text       []byte
	structured map[string]any
	fullOutput *fltools.FullOutputPlan
}

var errComputerResultTooLarge = errors.New("computer result exceeds final JSON envelope limit")

func encodeToolResultEnvelope(result ToolResult) ([]byte, map[string]any, error) {
	payload, err := modelToolResultPayload(result)
	if err != nil {
		return nil, nil, err
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, nil, err
	}
	if isComputerUseTool(result.ToolName) && len(raw) > computerResultMaxBytes {
		return nil, nil, errComputerResultTooLarge
	}
	value, err := decodeToolJSON(raw)
	if err != nil {
		return nil, nil, err
	}
	return raw, value.(map[string]any), nil
}

// One final encoder supplies both model text and an independent, exact snapshot.
// A failed projection is settled from execution facts, never from damaged data.
func encodeModelToolResult(result ToolResult) (encodedModelToolResult, error) {
	if result.Pending == nil {
		status, err := validateToolResultStatus(result.Status)
		if err != nil {
			return encodedModelToolResult{}, err
		}
		result.Status = status
		if result.Error != nil && status == toolResultStatusSuccess {
			return encodedModelToolResult{}, errors.New("successful tool result cannot carry an error")
		}
	}
	prepared := result
	if len(result.ruleDelivery) > 0 {
		// Activity and structured projections carry the receipt only. Text is the
		// independently budgeted, complete model-facing source, not a UI preview.
		_, receipt, err := encodeToolResultEnvelope(result)
		if err != nil {
			return encodedModelToolResult{}, err
		}
		model := cloneAnyMap(receipt)
		model["rule_sources"] = result.ruleDelivery
		text, err := json.Marshal(model)
		return encodedModelToolResult{result: result, text: text, structured: receipt}, err
	}
	if result.ToolName == "computer_exec" {
		if data, ok := result.Data.(map[string]any); ok && data["observation"] != nil {
			for index, raw := range toAnySlice(data["observations"]) {
				emitted, _ := raw.(map[string]any)
				if reflect.DeepEqual(data["observation"], emitted["observation"]) {
					compact := cloneAnyMap(data)
					delete(compact, "observation")
					compact["current_observation_index"] = index
					prepared.Data = compact
					break
				}
			}
		}
	}
	// The canonical source is captured before presentation-only pruning.
	raw, snapshot, err := encodeToolResultEnvelope(prepared)
	if err == nil {
		if !isComputerUseTool(result.ToolName) {
			prepared.Data, err = normalizeJSONCompatibleToolPayload(prepared.Data)
			if err != nil {
				return encodedModelToolResult{}, err
			}
		}
		payload, _ := prepared.Data.(map[string]any)
		if ownsModelOutputBoundary(result.ToolName) || result.ToolName == "project_route" && payload["page"] != nil {
			return encodedModelToolResult{result: prepared, text: raw, structured: snapshot}, nil
		}
		source, sourceErr := toolResultPayload(prepared, false)
		if sourceErr != nil {
			return encodedModelToolResult{}, sourceErr
		}
		fullBytes, sourceErr := json.Marshal(source)
		if sourceErr != nil {
			return encodedModelToolResult{}, sourceErr
		}
		var full *fltools.FullOutputPlan
		if len(raw) > modelToolPreviewBytes || string(fullBytes) != string(raw) {
			full = &fltools.FullOutputPlan{Text: string(fullBytes), MIME: "application/json; charset=utf-8"}
		}
		if len(raw) <= modelToolPreviewBytes {
			return encodedModelToolResult{result: prepared, text: raw, structured: snapshot, fullOutput: full}, nil
		}
		preview := map[string]any{"status": snapshot["status"], "truncated": true}
		for _, key := range []string{"summary", "details"} {
			if value, ok := snapshot[key].(string); ok && value != "" {
				preview[key] = toolHeadTailPreview(value, 128)
			}
		}
		if value, ok := snapshot["outcome"]; ok {
			preview["outcome"] = value
		}
		if result.Error != nil {
			preview["error"] = map[string]any{"code": result.Error.Code, "retryable": result.Error.Retryable, "message": toolHeadTailPreview(result.Error.Message, 256)}
		}
		// Plugin build/status contracts keep actionable identity and readiness.
		if strings.HasPrefix(result.ToolName, "app_author_") {
			data, _, projectionErr := normalizeTruncatedToolPayload(result.ToolName, prepared.Data)
			if projectionErr != nil {
				return encodedModelToolResult{}, projectionErr
			}
			preview["data"] = data
		} else {
			// Measure the serialized envelope, including JSON escaping and marker.
			// Floret remains the sole owner of head/tail selection.
			low, high := 64, modelToolPreviewBytes
			for low < high {
				mid := (low + high + 1) / 2
				preview["data"] = map[string]any{"preview": toolHeadTailPreview(string(fullBytes), mid)}
				candidate, marshalErr := json.Marshal(preview)
				if marshalErr != nil {
					return encodedModelToolResult{}, marshalErr
				}
				if len(candidate) <= modelToolPreviewBytes {
					low = mid
				} else {
					high = mid - 1
				}
			}
			projection := fltools.BuildOutputProjection(fltools.Result{Text: string(fullBytes)}, fltools.OutputPolicy{VisibleMaxBytes: low, Strategy: fltools.OutputHeadTail, PreserveFullSet: true})
			preview["data"] = map[string]any{"preview": projection.VisibleText}
			full.Omitted = projection.Omitted
		}
		preview["truncated"] = true
		prepared.Truncated = true
		visible, marshalErr := json.Marshal(preview)
		if marshalErr != nil {
			return encodedModelToolResult{}, marshalErr
		}
		return encodedModelToolResult{result: prepared, text: visible, structured: preview, fullOutput: full}, nil
	}
	code := aitools.ErrorCodeToolResultEncodingFailed
	if errors.Is(err, errComputerResultTooLarge) {
		code = aitools.ErrorCodeToolResultTooLarge
	}
	safe := safeToolResultAfterEncodingFailure(result, code)
	raw, snapshot, err = encodeToolResultEnvelope(safe)
	if err != nil {
		return encodedModelToolResult{}, fmt.Errorf("encode safe tool result: %w", err)
	}
	return encodedModelToolResult{result: safe, text: raw, structured: snapshot}, nil
}

func safeToolResultAfterEncodingFailure(source ToolResult, code aitools.ErrorCode) ToolResult {
	guidance := "The tool result could not be encoded."
	if code == aitools.ErrorCodeToolResultTooLarge {
		guidance = "The final Computer JSON result exceeds 1 MiB."
	}
	guidance += " Unavailable output does not establish that an action did not execute. Use confirmed effects and current observations to decide the next step. Completed actions must not be replayed; uncertain effects must not be blindly repeated."
	facts := source.executionFacts
	data := map[string]any{"result_unavailable": true, "result_error_code": string(code)}
	identified := facts.callID != "" && facts.callID == source.ToolID && facts.toolName == source.ToolName
	if identified {
		data["tool_call_id"] = facts.callID
		data["invocation_completed"] = facts.completed
		data["completed_actions"] = append([]string{}, facts.completedActions...)
		data["needs_observation"] = facts.needsObservation
		if facts.targetID != "" {
			data["target_id"] = facts.targetID
		}
	}
	safe := ToolResult{ToolID: source.ToolID, ToolName: source.ToolName, Status: toolResultStatusError, Summary: "Tool result unavailable", Details: guidance, Data: data, Error: &aitools.ToolError{Code: code, Message: guidance}, dispatchErr: source.dispatchErr, effectUncertain: source.effectUncertain, executionFacts: facts}
	// Content loss cannot replace the execution owner's failure classification.
	// Retain bounded scalar diagnostics without reusing unencodable metadata.
	if source.Error != nil {
		safe.Error = &aitools.ToolError{Code: source.Error.Code, Message: logsafe.Text(source.Error.Message, 4096) + " " + guidance}
	}
	// Terminal dispatch/cancellation authority always wins over optional content.
	if source.dispatchErr != nil || source.Status == toolResultStatusAborted {
		safe.Status = source.Status
		safe.cancellationConfirmed = source.cancellationConfirmed
		return safe
	}
	if source.Pending != nil {
		safe.Pending = source.Pending
		return safe
	}
	return safe
}

// Source-side semantic pruning is independent of the Activity display budget.
func computerSourceTruncated(value any) bool {
	return computerSourceTruncatedAtDepth(value, 0)
}
func computerSourceTruncatedAtDepth(value any, depth int) bool {
	if depth > 4 {
		return false
	}
	record, ok := value.(map[string]any)
	if !ok {
		return false
	}
	if record["truncated"] == true {
		return true
	}
	for _, key := range []string{"observation", "semantic", "result"} {
		if computerSourceTruncatedAtDepth(record[key], depth+1) {
			return true
		}
	}
	return false
}

const modelToolPreviewBytes = 8000

func toolHeadTailPreview(text string, maxBytes int) string {
	return fltools.BuildOutputProjection(fltools.Result{Text: text}, fltools.OutputPolicy{VisibleMaxBytes: maxBytes, Strategy: fltools.OutputHeadTail, PreserveFullSet: true}).VisibleText
}

func ownsModelOutputBoundary(name string) bool {
	if name == "content_read" {
		return true
	}
	if isComputerUseTool(name) || completeReportTool(name) || toolnames.IsCommand(name) || toolnames.IsSharedTerminal(name) {
		return true
	}
	switch name {
	case "worker_agent_report", "worker_result":
		// The Worker journal already bounds each page. A second preview would
		// discard its structured continuation and final-chunk coordinates.
		return true
	case "app_author_read_guide":
		// A closed, versioned catalog owns this bounded reference. Keep complete
		// declarations with their explanation, as with an activated Skill.
		return true
	case "automation_edit_definition", "automation_read_schema", "automation_read_definition", "automation_read_context", "file_read", "file_read_many", "file_search", "path_find", "attachment_read", "attachment_materialize", "parent_file_copy", "image_read", "thread_read", "thread_query", "tool_output_search", "subagent_report", "skill_use":
		return true
	}
	return false
}
