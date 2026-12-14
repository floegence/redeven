package tools

import "strings"

// ResultStatus is the normalized status returned by the Go tool runtime.
type ResultStatus string

const (
	ResultStatusSuccess    ResultStatus = "success"
	ResultStatusError      ResultStatus = "error"
	ResultStatusRecovering ResultStatus = "recovering"
)

// ErrorCode is a stable, machine-readable tool error code.
type ErrorCode string

const (
	ErrorCodeToolResultEncodingFailed     ErrorCode = "TOOL_RESULT_ENCODING_FAILED"
	ErrorCodeToolResultTooLarge           ErrorCode = "TOOL_RESULT_TOO_LARGE"
	ErrorCodeNotFound                     ErrorCode = "NOT_FOUND"
	ErrorCodeInvalidPath                  ErrorCode = "INVALID_PATH"
	ErrorCodeFileReadNotText              ErrorCode = "FILE_READ_NOT_TEXT"
	ErrorCodeFileReadLineTooLong          ErrorCode = "FILE_READ_LINE_TOO_LONG"
	ErrorCodeInvalidArguments             ErrorCode = "INVALID_ARGUMENTS"
	ErrorCodePermissionDenied             ErrorCode = "PERMISSION_DENIED"
	ErrorCodeTargetRequired               ErrorCode = "TARGET_REQUIRED"
	ErrorCodeTargetUnavailable            ErrorCode = "TARGET_UNAVAILABLE"
	ErrorCodeTargetSetupRequired          ErrorCode = "TARGET_SETUP_REQUIRED"
	ErrorCodeTargetPermissionRequired     ErrorCode = "TARGET_PERMISSION_REQUIRED"
	ErrorCodeTargetConnectionRequired     ErrorCode = "TARGET_CONNECTION_REQUIRED"
	ErrorCodeTargetExecutorUnavailable    ErrorCode = "TARGET_EXECUTOR_UNAVAILABLE"
	ErrorCodeTargetNotReady               ErrorCode = "TARGET_NOT_READY"
	ErrorCodeTargetInUse                  ErrorCode = "TARGET_IN_USE"
	ErrorCodeTargetSelectionStale         ErrorCode = "TARGET_SELECTION_STALE"
	ErrorCodeTargetNotAllowed             ErrorCode = "TARGET_NOT_ALLOWED"
	ErrorCodeTakeoverRequired             ErrorCode = "TAKEOVER_REQUIRED"
	ErrorCodeTargetObservationUnavailable ErrorCode = "TARGET_OBSERVATION_UNAVAILABLE"
	ErrorCodeFrameUnavailable             ErrorCode = "FRAME_UNAVAILABLE"
	ErrorCodeAmbiguousElement             ErrorCode = "AMBIGUOUS_ELEMENT"
	ErrorCodeStaleReference               ErrorCode = "STALE_REFERENCE"
	ErrorCodeElementNotFound              ErrorCode = "ELEMENT_NOT_FOUND"
	ErrorCodeElementNotActionable         ErrorCode = "ELEMENT_NOT_ACTIONABLE"
	ErrorCodeConditionTimeout             ErrorCode = "CONDITION_TIMEOUT"
	ErrorCodeTargetCapabilityUnavailable  ErrorCode = "TARGET_CAPABILITY_UNAVAILABLE"
	ErrorCodeCommandFailed                ErrorCode = "COMMAND_FAILED"
	ErrorCodeTerminalRuntimeFailure       ErrorCode = "TERMINAL_RUNTIME_FAILURE"
	ErrorCodeScriptFailed                 ErrorCode = "SCRIPT_FAILED"
	ErrorCodeScriptOutputLimit            ErrorCode = "SCRIPT_OUTPUT_LIMIT"
	ErrorCodeTargetActionFailed           ErrorCode = "TARGET_ACTION_FAILED"
	ErrorCodeNavigationFailed             ErrorCode = "NAVIGATION_FAILED"
	ErrorCodeNavigationTimeout            ErrorCode = "NAVIGATION_TIMEOUT"
	ErrorCodeTimeout                      ErrorCode = "TIMEOUT"
	ErrorCodeCanceled                     ErrorCode = "CANCELED"
	ErrorCodePatchValidationFailed        ErrorCode = "PATCH_VALIDATION_FAILED"
	ErrorCodePatchCommitFailed            ErrorCode = "PATCH_COMMIT_FAILED"
	ErrorCodeThreadQueryIndexNotReady     ErrorCode = "THREAD_QUERY_INDEX_NOT_READY"
	ErrorCodeUnknown                      ErrorCode = "UNKNOWN"
)

// ToolError carries structured tool failure metadata.
type ToolError struct {
	Cause          error          `json:"-"`
	Code           ErrorCode      `json:"code"`
	Message        string         `json:"message"`
	Retryable      bool           `json:"retryable,omitempty"`
	SuggestedFixes []string       `json:"suggested_fixes,omitempty"`
	Meta           map[string]any `json:"meta,omitempty"`
}

func (e *ToolError) Error() string {
	return e.Message
}

func (e *ToolError) Unwrap() error {
	return e.Cause
}

func (e *ToolError) Normalize() {
	if e == nil {
		return
	}
	e.Message = strings.TrimSpace(e.Message)
	if e.Message == "" {
		e.Message = "Tool failed"
	}
	if e.Code == "" {
		e.Code = ErrorCodeUnknown
	}
	if len(e.SuggestedFixes) > 0 {
		out := make([]string, 0, len(e.SuggestedFixes))
		seen := make(map[string]struct{}, len(e.SuggestedFixes))
		for _, it := range e.SuggestedFixes {
			v := strings.TrimSpace(it)
			if v == "" {
				continue
			}
			if _, ok := seen[v]; ok {
				continue
			}
			seen[v] = struct{}{}
			out = append(out, v)
		}
		e.SuggestedFixes = out
	}
	if len(e.Meta) == 0 {
		e.Meta = nil
	}
}

// ToolResultEnvelope is the normalized payload for tool call completion.
type ToolResultEnvelope struct {
	RunID  string       `json:"run_id"`
	ToolID string       `json:"tool_id"`
	Status ResultStatus `json:"status"`
	Result any          `json:"result,omitempty"`
	Error  *ToolError   `json:"error,omitempty"`
}

func (e *ToolResultEnvelope) Normalize() {
	if e == nil {
		return
	}
	e.RunID = strings.TrimSpace(e.RunID)
	e.ToolID = strings.TrimSpace(e.ToolID)
	if e.Status == "" {
		e.Status = ResultStatusError
	}
	if e.Error != nil {
		e.Error.Normalize()
	}
}

// ToolPresentationKind classifies a tool for compact chat activity rendering.
type ToolPresentationKind string

const (
	ToolPresentationContext     ToolPresentationKind = "context"
	ToolPresentationCommand     ToolPresentationKind = "command"
	ToolPresentationMutation    ToolPresentationKind = "mutation"
	ToolPresentationResearch    ToolPresentationKind = "research"
	ToolPresentationTodo        ToolPresentationKind = "todo"
	ToolPresentationDelegation  ToolPresentationKind = "delegation"
	ToolPresentationInteraction ToolPresentationKind = "interaction"
	ToolPresentationSignal      ToolPresentationKind = "signal"
)

// ToolGroupingPolicy describes how adjacent tool activity can be grouped in chat.
type ToolGroupingPolicy struct {
	Enabled        bool     `json:"enabled"`
	GroupKey       string   `json:"group_key"`
	MergeWindowMS  int64    `json:"merge_window_ms,omitempty"`
	MaxInlineItems int      `json:"max_inline_items,omitempty"`
	TargetFields   []string `json:"target_fields,omitempty"`
}

// ToolRedactionSpec records which fields must stay out of compact activity payloads.
type ToolRedactionSpec struct {
	ArgFields    []string `json:"arg_fields,omitempty"`
	ResultFields []string `json:"result_fields,omitempty"`
}

// ToolPresentationSpec is the runtime-owned display contract consumed by the chat UI.
type ToolPresentationSpec struct {
	Kind                ToolPresentationKind `json:"kind"`
	Risk                string               `json:"risk"` // readonly|mutating|approval|blocking
	Renderer            string               `json:"renderer"`
	Grouping            ToolGroupingPolicy   `json:"grouping"`
	Operation           string               `json:"operation,omitempty"`
	ActivityLabelFields []string             `json:"activity_label_fields,omitempty"`
	CallLabelFallback   string               `json:"call_label_fallback,omitempty"`
	ResultLabelFallback string               `json:"result_label_fallback,omitempty"`
	CallPayloadFields   []string             `json:"call_payload_fields,omitempty"`
	ResultPayloadFields []string             `json:"result_payload_fields,omitempty"`
	ChipFields          []string             `json:"chip_fields,omitempty"`
	DetailKinds         []string             `json:"detail_kinds,omitempty"`
	Redaction           ToolRedactionSpec    `json:"redaction,omitempty"`
	SummaryVersion      int                  `json:"summary_version"`
}

// Definition describes built-in tool properties used by policies.
type Definition struct {
	Name             string
	Mutating         bool
	RequiresApproval bool
	Presentation     ToolPresentationSpec
}
