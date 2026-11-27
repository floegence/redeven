package ai

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"strings"

	aitools "github.com/floegence/redeven/internal/ai/tools"
)

// Navigation acknowledgement is distinct from destination load completion.
// This is an execution error, never an invalid-arguments or permission error.
type computerNavigationError struct {
	code          aitools.ErrorCode
	stage, reason string
}

func (e *computerNavigationError) Error() string {
	if e.code == aitools.ErrorCodeNavigationTimeout {
		return "Browser acknowledged navigation, but the page did not finish loading."
	}
	return "Browser navigation failed (" + e.reason + ")."
}

func (e *computerNavigationError) facts() map[string]any {
	facts := map[string]any{"action_executed": true, "navigation_stage": e.stage}
	if e.reason != "" {
		facts["network_error"] = e.reason
	}
	return facts
}

func computerNavigationReason(reason string) bool {
	switch reason {
	case "NETWORK_ERROR", "ERR_TUNNEL_CONNECTION_FAILED", "ERR_PROXY_CONNECTION_FAILED", "ERR_CONNECTION_FAILED",
		"ERR_CONNECTION_REFUSED", "ERR_CONNECTION_RESET", "ERR_CONNECTION_CLOSED", "ERR_NAME_NOT_RESOLVED",
		"ERR_INTERNET_DISCONNECTED", "ERR_NETWORK_CHANGED", "ERR_TIMED_OUT", "ERR_CONNECTION_TIMED_OUT",
		"ERR_EMPTY_RESPONSE", "ERR_TOO_MANY_REDIRECTS", "ERR_CERT_AUTHORITY_INVALID", "ERR_CERT_DATE_INVALID",
		"ERR_CERT_COMMON_NAME_INVALID", "ERR_SSL_PROTOCOL_ERROR", "ERR_ABORTED":
		return true
	}
	return false
}

// Lost or malformed exchanges cannot establish the result of a mutating call.
// Call this only after dispatch; validated browser failures use the mapper below.
func computerBrowserExchangeFailure(call TargetToolCall, private bool, err error) (TargetToolResult, error) {
	if !private && computerCallMutates(call) {
		reason := "response_unavailable"
		var failure *browserHostCallError
		if errors.As(err, &failure) {
			reason = failure.reason
		}
		facts := map[string]any{
			"stage": "helper_exchange", "reason": reason, "needs_observation": true,
		}
		// Preserve typed causes without publishing raw transport messages.
		switch {
		case errors.Is(err, context.DeadlineExceeded):
			facts["stop_reason"] = "deadline_exceeded"
		case errors.Is(err, context.Canceled):
			facts["stop_reason"] = "cancelled"
		case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, net.ErrClosed):
			facts["stop_reason"] = "connection_closed"
		}
		return TargetToolResult{TargetID: call.TargetID, Result: facts}, errors.Join(errComputerEffectUnknown, err)
	}
	return TargetToolResult{}, err
}

// One closed result classifier for managed/CDP and extension browser channels.
// The bool says whether the response was valid, not whether navigation succeeded.
func computerBrowserFailure(call TargetToolCall, private bool, code string, payload map[string]any, location string) (TargetToolResult, error, bool) {
	invalid := func() (TargetToolResult, error, bool) {
		result, err := computerBrowserExchangeFailure(call, private, errors.New("invalid browser failure result"))
		return result, err, false
	}
	if code == "NAVIGATION_FAILED" || code == "NAVIGATION_TIMEOUT" {
		if call.ToolName != "browser_navigate" && call.ToolName != "browser_go_back" && call.ToolName != "browser_reload" {
			return invalid()
		}
		executed, _ := payload["action_executed"].(bool)
		stage, _ := payload["navigation_stage"].(string)
		reason, _ := payload["network_error"].(string)
		_, hasReason := payload["network_error"]
		if !executed || (code == "NAVIGATION_FAILED" && (stage != "response" || !computerNavigationReason(reason))) ||
			(code == "NAVIGATION_TIMEOUT" && (stage != "load" || hasReason)) {
			return invalid()
		}
		failure := &computerNavigationError{code: aitools.ErrorCode(code), stage: stage, reason: reason}
		return TargetToolResult{TargetID: call.TargetID, ExecutionLocation: location, Result: failure.facts()}, failure, true
	}
	if code == "TARGET_OBSERVATION_UNAVAILABLE" {
		result, err := computerObservationFailure(call, payload, location)
		if !computerKnownRejection(err) {
			return invalid()
		}
		return result, err, true
	}
	if code == "EFFECT_OUTCOME_UNKNOWN" {
		facts := map[string]any{"needs_observation": true}
		if payload["preparation_executed"] == true {
			facts["preparation_executed"] = true
		}
		if progress := computerInputProgress(payload["input_progress"]); len(progress) > 0 {
			facts["input_progress"] = progress
		}
		for _, key := range []string{"stage", "reason"} {
			if value := computerDiagnosticValue(key, payload[key]); value != "" {
				facts[key] = value
			}
		}
		return TargetToolResult{TargetID: call.TargetID, ExecutionLocation: location, Result: facts}, errComputerEffectUnknown, true
	}
	err := computerTargetFailure(call, code)
	_, confirmed := payload["action_executed"].(bool)
	known := computerKnownRejection(err) || code == "TARGET_ACTION_FAILED" && confirmed || code == "TARGET_CONNECTION_REQUIRED" && confirmed
	if !known {
		result, exchangeErr := computerBrowserExchangeFailure(call, private, err)
		return result, exchangeErr, true
	}
	result := TargetToolResult{TargetID: call.TargetID, ExecutionLocation: location}
	if known && payload != nil {
		executed, _ := payload["action_executed"].(bool)
		result.Result = map[string]any{"action_executed": executed, "needs_observation": executed || code == "STALE_REFERENCE"}
		if code == "AMBIGUOUS_DOWNLOAD" {
			if downloads, ok := payload["downloads"].([]any); ok && len(downloads) <= 32 {
				result.Result.(map[string]any)["downloads"] = downloads
			}
		}
		if code == "ELEMENT_NOT_ACTIONABLE" {
			if facts := computerActionabilityFacts(payload["actionability"]); facts != nil {
				result.Result.(map[string]any)["actionability"] = facts
			}
		}
		if code == "ELEMENT_NOT_ACTIONABLE" && !executed && payload["stage"] == "focus" && payload["reason"] == "not_focusable" {
			result.Result.(map[string]any)["stage"] = "focus"
			result.Result.(map[string]any)["reason"] = "not_focusable"
		}
		if diagnostic := computerOperationDiagnostic(payload["diagnostic"]); diagnostic != nil {
			result.Result.(map[string]any)["diagnostic"] = diagnostic
		}
		if payload["preparation_executed"] == true {
			result.Result.(map[string]any)["preparation_executed"] = true
			result.Result.(map[string]any)["needs_observation"] = true
		}
		if progress := computerInputProgress(payload["input_progress"]); len(progress) > 0 {
			result.Result.(map[string]any)["input_progress"] = progress
			result.Result.(map[string]any)["needs_observation"] = true
		}
		if code == "TARGET_PERMISSION_REQUIRED" {
			if payload["permission_reason"] == "extension_file_access" {
				var failure *targetToolPolicyError
				if errors.As(err, &failure) {
					failure.repairAction, failure.targetState = "enable_extension_file_access", ""
				}
			}
			if parsed, parseErr := parseComputerNavigationURL(anyToString(payload["required_navigation_url"])); parseErr == nil {
				result.Result.(map[string]any)["required_navigation_url"] = normalizedComputerNavigationURL(parsed)
				var failure *targetToolPolicyError
				if errors.As(err, &failure) {
					failure.targetState = ""
				}
			}
		}
	}
	return result, err, true
}

// Both helper protocols use a closed error vocabulary. Raw browser exceptions
// can include endpoint credentials, typed text, or page content.
func computerTargetFailure(call TargetToolCall, wireCode string) error {
	failure := &targetToolPolicyError{tool: call.ToolName, target: call.TargetID}
	switch strings.TrimSpace(wireCode) {
	case "EFFECT_OUTCOME_UNKNOWN":
		return errComputerEffectUnknown
	case "TARGET_PERMISSION_REQUIRED":
		failure.code, failure.targetState, failure.repairAction = "target_permission_required", "permission_required", "grant_target_permission"
	case "TARGET_CONNECTION_REQUIRED":
		failure.code, failure.targetState, failure.repairAction = "target_connection_required", "connection_required", "connect_current_browser"
	case "TARGET_SETUP_REQUIRED":
		failure.code, failure.targetState = "target_setup_required", "setup_required"
	case "TARGET_IN_USE":
		failure.code = "target_in_use"
	case "TARGET_NOT_ALLOWED":
		failure.code = "target_not_allowed"
	case "TARGET_NOT_READY":
		failure.code, failure.targetState = "target_not_ready", "stopped"
	case "TAKEOVER_REQUIRED":
		failure.code = "interaction_takeover_required"
	case "TARGET_OBSERVATION_UNAVAILABLE":
		failure.code, failure.repairAction = "target_observation_unavailable", "observe_target"
	case "FRAME_UNAVAILABLE":
		failure.code, failure.repairAction = "frame_unavailable", "observe_target"
	case "ELEMENT_NOT_ACTIONABLE", "AMBIGUOUS_DOWNLOAD", "STALE_REFERENCE", "AMBIGUOUS_ELEMENT", "ELEMENT_NOT_FOUND", "CONDITION_TIMEOUT", "TARGET_CAPABILITY_UNAVAILABLE":
		failure.code = strings.ToLower(strings.TrimSpace(wireCode))
	case "INVALID_REQUEST", "INVALID_ARGUMENT":
		failure.code = "invalid_computer_arguments"
	default:
		failure.code = "target_action_failed"
	}
	return failure
}

func computerCallMutates(call TargetToolCall) bool {
	switch call.ToolName {
	case "computer_capture_screenshot", "computer_observe", "computer_wait", "computer_list_targets", "browser.wait_for_download", "browser.download_cursor", "browser.read_download", "computer.applications":
		return false
	case "computer.action":
		var operation map[string]any
		if json.Unmarshal(call.Arguments, &operation) != nil {
			return false
		}
		return computerOperationMutates(operation)
	default:
		return true
	}
}

// ComputerControlErrorCode exposes only a closed, non-secret UI classification.
func ComputerControlErrorCode(err error) string {
	var failure *targetToolPolicyError
	if errors.As(err, &failure) && failure.code == "interaction_takeover_required" {
		return "computer_control_not_ready"
	}
	return "computer_control_unavailable"
}

// ComputerControlErrorDetails carries only the latest host-observed blocking
// reason. It cannot authorize input or replace the canonical pending question.
func ComputerControlErrorDetails(err error) map[string]any {
	var failure *targetToolPolicyError
	if !errors.As(err, &failure) || failure.code != "interaction_takeover_required" || failure.safety == nil {
		return nil
	}
	safety := failure.safety
	detail := map[string]any{"kind": computerAssistanceKind(*safety)}
	if safety.RequiredOrigin != "" && (ComputerAccess{Origins: []string{safety.RequiredOrigin}}).Validate() == nil {
		detail["origin"] = safety.RequiredOrigin
	}
	if safety.RequiredApp != "" && (ComputerAccess{Apps: []string{safety.RequiredApp}}).Validate() == nil {
		detail["app"] = safety.RequiredApp
	}
	for _, reason := range safety.ReasonCodes {
		if reason == "foreground_permission" {
			detail["foreground"] = true
		}
	}
	return map[string]any{"computer_assistance": detail}
}

func computerKnownRejection(err error) bool {
	var failure *targetToolPolicyError
	if !errors.As(err, &failure) {
		return false
	}
	switch failure.code {
	case "element_not_actionable", "ambiguous_download", "target_in_use", "target_observation_unavailable", "stale_reference", "ambiguous_element", "element_not_found", "condition_timeout", "target_capability_unavailable", "invalid_computer_arguments", "target_not_allowed", "interaction_takeover_required", "target_permission_required":
		return true
	default:
		return false
	}
}

// ComputerSelectionErrorCode retains actionable selection failures without
// reflecting page contents, endpoints or arbitrary adapter exceptions.
func ComputerSelectionErrorCode(err error) string {
	var failure *targetToolPolicyError
	if errors.As(err, &failure) {
		switch failure.code {
		case "target_in_use", "target_selection_stale", "target_not_allowed", "target_permission_required", "target_setup_required", "target_connection_required", "interaction_takeover_required":
			return failure.code
		}
	}
	var startup *TargetStartupError
	if errors.As(err, &startup) {
		switch startup.Code {
		case "TARGET_PERMISSION_REQUIRED", "TARGET_SETUP_REQUIRED", "TARGET_CONNECTION_REQUIRED":
			return strings.ToLower(startup.Code)
		}
	}
	if errors.Is(err, errTargetNotRegistered) {
		return "target_selection_stale"
	}
	return "computer_target_selection_failed"
}

// A failed read is not an unknown effect. Only the helper's closed, confirmed
// progress facts may survive; never retain its raw data, exception or pixels.
func computerObservationFailure(call TargetToolCall, payload map[string]any, location string) (TargetToolResult, error) {
	executed, confirmed := payload["action_executed"].(bool)
	stage, _ := payload["observation_stage"].(string)
	if !confirmed || computerObservationStage(stage) == "unknown" {
		return TargetToolResult{}, errors.New("invalid browser observation failure")
	}
	facts := map[string]any{"action_executed": executed, "observation_stage": stage, "needs_observation": true}
	if payload["preparation_executed"] == true {
		facts["preparation_executed"] = true
	}
	if diagnostic := computerOperationDiagnostic(payload["diagnostic"]); diagnostic != nil && (diagnostic["phase"] == "protocol" || diagnostic["phase"] == "evaluation" || diagnostic["phase"] == "adapter") {
		facts["diagnostic"] = diagnostic
	}
	if payload["observation_invalidated"] == true && (payload["reason"] == "document_changed" || payload["reason"] == "candidate_changed") {
		facts["observation_invalidated"], facts["reason"] = true, payload["reason"]
		if wait := computerWaitFacts(payload["wait"]); wait != nil {
			facts["wait"] = wait
		}
		if detail := computerInvalidationFacts(payload["invalidation"]); detail != nil {
			facts["invalidation"] = detail
		}
	}
	if (facts["observation_invalidated"] == true || stage == "semantic_read" && payload["reason"] == "reference_not_retained") && computerCallMutates(call) && !executed && payload["preparation_executed"] != true && len(computerInputProgress(payload["input_progress"])) == 0 {
		facts["dispatch_status"] = "not_dispatched"
	}
	if stage == "semantic_read" && payload["reason"] == "reference_not_retained" {
		facts["reason"] = "reference_not_retained"
	}
	if stage == "capture" && payload["reason"] == "viewport_unstable" {
		facts["reason"] = "viewport_unstable"
	}
	if progress := computerInputProgress(payload["input_progress"]); len(progress) > 0 {
		facts["input_progress"] = progress
	}
	return TargetToolResult{TargetID: call.TargetID, ExecutionLocation: location, Result: facts}, computerTargetFailure(call, "TARGET_OBSERVATION_UNAVAILABLE")
}

func computerObservationStage(stage string) string {
	switch stage {
	case "frame_inventory", "safety_scan", "semantic_read", "capture", "metadata", "hit_test":
		return stage
	default:
		return "unknown"
	}
}

// Connection facts describe the failed stage, without classifying retry safety.
type computerConnectionError struct {
	cause      error
	diagnostic map[string]any
}

// A browser adapter received confirmation that a new tab was created before
// a later selection step failed. The wrapped error retains its own identity.
type computerTabCreatedError struct {
	cleanup, stage       string
	cause                error
	targetID, targetKind string
}

func (e *computerTabCreatedError) Error() string { return e.cause.Error() }
func (e *computerTabCreatedError) Unwrap() error { return e.cause }

func (e *computerConnectionError) Error() string { return e.cause.Error() }
func (e *computerConnectionError) Unwrap() error { return e.cause }
func computerConnectionDiagnostic(raw map[string]any) map[string]any {
	phase, reason := anyToString(raw["phase"]), anyToString(raw["reason"])
	if phase == "source_disconnected" {
		return map[string]any{"phase": phase, "reason": browserDetachReason(reason)}
	}
	if phase != "tab_lookup" && phase != "tab_restore" && phase != "debugger_attach" && phase != "binding_validation" {
		return nil
	}
	switch reason {
	case "unknown", "cancelled", "timed_out", "restored_document_changed", "restored_document_unavailable", "restored_document_failed", "restored_tab_closed":
	default:
		reason = "unknown"
	}
	out := map[string]any{"phase": phase, "reason": reason}
	if n, ok := raw["elapsed_ms"].(float64); ok && n >= 0 && n <= 60000 {
		out["elapsed_ms"] = n
	}
	return out
}

// Lifecycle diagnostics are facts, never retry or permission authority.
func computerInvalidationFacts(raw any) map[string]any {
	p, ok := raw.(map[string]any)
	if !ok {
		return nil
	}
	out := map[string]any{}
	if scope := anyToString(p["scope"]); scope == "content" || scope == "safety" {
		out["scope"] = scope
	}
	switch event := anyToString(p["event"]); event {
	case "Page.frameAttached", "Page.frameDetached", "Page.frameNavigated", "Page.navigatedWithinDocument", "DOM.documentUpdated", "document_inventory":
		out["event"] = event
	}
	if id := anyToString(p["frame_id"]); id != "" && len(id) <= 200 {
		out["frame_id"] = id
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// Preserve deadline measurements without inferring condition completion.
func computerWaitFacts(raw any) map[string]any {
	p, ok := raw.(map[string]any)
	if !ok {
		return nil
	}
	state := anyToString(p["requested_state"])
	switch state {
	case "visible", "hidden", "enabled", "text", "value":
	default:
		return nil
	}
	out := map[string]any{"requested_state": state}
	for _, key := range []string{"timeout_ms", "elapsed_ms", "samples"} {
		value := p[key]
		// Activity decoding preserves JSON numbers as json.Number.
		if number, ok := value.(json.Number); ok {
			parsed, err := number.Float64()
			if err != nil {
				return nil
			}
			value = parsed
		}
		n, valid := computerNonnegativeInteger(value)
		if !valid || (key == "timeout_ms" && n > 30000) {
			return nil
		}
		out[key] = n
	}
	return out
}

// Source lifetime carries a bounded observed disconnect cause. It says nothing
// about input delivery or which actor initiated a native detach.
type computerSourceDisconnectedError struct{ reason string }

func (e *computerSourceDisconnectedError) Error() string { return "browser source disconnected" }
func (e *computerSourceDisconnectedError) Unwrap() error { return net.ErrClosed }
