package ai

// This package defines the Go-side implementation of the Env App AI feature.
//
// Design notes:
// - The browser talks to the runtime via the existing local API (/_redeven_proxy/api/ai/*) over Flowersec E2EE proxy.
// - The runtime enforces permissions using authoritative session_meta (direct control channel), not browser-claimed flags.
// - The LLM orchestration runs inside Go runtime; the Go runtime is the only authority that can execute tools.

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	contextmodel "github.com/floegence/redeven/internal/ai/context/model"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/plugincreation"
)

type Model struct {
	BillingSource             string                         `json:"billing_source,omitempty"`
	DefaultReasoningSelection config.AIReasoningSelection    `json:"default_reasoning_selection,omitempty"`
	AliasGroup                string                         `json:"alias_group,omitempty"`
	Quantization              string                         `json:"quantization,omitempty"`
	WebSearch                 config.AIWebSearchAvailability `json:"web_search"`
	ID                        string                         `json:"id"`
	Label                     string                         `json:"label,omitempty"`
	Source                    string                         `json:"source,omitempty"`
	SourceLabel               string                         `json:"source_label,omitempty"`
	ContextWindow             int                            `json:"context_window,omitempty"`
	MaxOutputTokens           int                            `json:"max_output_tokens,omitempty"`
	InputModalities           []string                       `json:"input_modalities,omitempty"`
	SupportsImageInput        bool                           `json:"supports_image_input,omitempty"`
	ReasoningCapability       config.AIReasoningCapability   `json:"reasoning_capability,omitempty"`
}

// ComputerInputAssistance is derived from authorized canonical tool evidence.
// It describes product actions; it never grants permission or owns waiting state.
type ComputerInputAssistance struct {
	Continuation *ComputerInputContinuation `json:"continuation,omitempty"`
	Kind         string                     `json:"kind"`
	TargetID     string                     `json:"target_id,omitempty"`
	ToolCallID   string                     `json:"tool_call_id"`
}

// ComputerInputContinuation identifies the one response owned by a Computer tool.
// The value is the opaque Floret answer, independent of any display label.
type ComputerInputContinuation struct {
	QuestionID string `json:"question_id"`
	Value      string `json:"value"`
}

type RequestUserInputPrompt struct {
	ComputerAssistance *ComputerInputAssistance    `json:"computer_assistance,omitempty"`
	PromptID           string                      `json:"prompt_id"`
	MessageID          string                      `json:"message_id"`
	ToolID             string                      `json:"tool_id"`
	ToolName           string                      `json:"tool_name"`
	ReasonCode         string                      `json:"reason_code,omitempty"`
	ReasoningSelection config.AIReasoningSelection `json:"reasoning_selection,omitempty"`
	RequiredFromUser   []string                    `json:"required_from_user,omitempty"`
	EvidenceRefs       []string                    `json:"evidence_refs,omitempty"`
	Questions          []RequestUserInputQuestion  `json:"questions,omitempty"`
	PublicSummary      string                      `json:"public_summary,omitempty"`
	ContainsSecret     bool                        `json:"contains_secret,omitempty"`
}

type RequestUserInputQuestion struct {
	ID                string                   `json:"id"`
	Header            string                   `json:"header"`
	Question          string                   `json:"question"`
	IsSecret          bool                     `json:"is_secret"`
	ResponseMode      string                   `json:"response_mode,omitempty"`
	ChoicesExhaustive *bool                    `json:"choices_exhaustive,omitempty"`
	WriteLabel        string                   `json:"write_label,omitempty"`
	WritePlaceholder  string                   `json:"write_placeholder,omitempty"`
	Choices           []RequestUserInputChoice `json:"choices,omitempty"`
}

type RequestUserInputChoice struct {
	ChoiceID         string                   `json:"choice_id"`
	Label            string                   `json:"label"`
	Description      string                   `json:"description,omitempty"`
	Kind             string                   `json:"kind"`
	InputPlaceholder string                   `json:"input_placeholder,omitempty"`
	Actions          []RequestUserInputAction `json:"actions,omitempty"`
}

type RequestUserInputAction struct {
	Type string `json:"type"`
}

type RequestUserInputResponse struct {
	PromptID string                            `json:"prompt_id"`
	Answers  map[string]RequestUserInputAnswer `json:"answers"`
}

type RequestUserInputAnswer struct {
	ChoiceID string `json:"choice_id,omitempty"`
	Text     string `json:"text,omitempty"`
}

type RequestUserInputResolvedQuestion struct {
	QuestionID          string `json:"question_id"`
	Header              string `json:"header,omitempty"`
	Question            string `json:"question,omitempty"`
	SelectedChoiceID    string `json:"selected_choice_id,omitempty"`
	SelectedChoiceLabel string `json:"selected_choice_label,omitempty"`
	Text                string `json:"text,omitempty"`
	PublicSummary       string `json:"public_summary,omitempty"`
	ContainsSecret      bool   `json:"contains_secret,omitempty"`
}

type RequestUserInputResponseRecord struct {
	PromptID       string                             `json:"prompt_id"`
	ToolID         string                             `json:"tool_id,omitempty"`
	ReasonCode     string                             `json:"reason_code,omitempty"`
	Responses      []RequestUserInputResolvedQuestion `json:"responses,omitempty"`
	PublicSummary  string                             `json:"public_summary,omitempty"`
	ContainsSecret bool                               `json:"contains_secret,omitempty"`
}

type RequestUserInputSecretAnswer struct {
	QuestionID string `json:"question_id"`
	Text       string `json:"text,omitempty"`
}

type SubmitRequestUserInputResponseRequest struct {
	ThreadID string                   `json:"thread_id"`
	Model    string                   `json:"model,omitempty"`
	Response RequestUserInputResponse `json:"response"`
	Input    RunInput                 `json:"input"`
	Options  RunOptions               `json:"options"`
}

type SubmitRequestUserInputResponseResponse struct {
	PublicCurrent           json.RawMessage      `json:"-"`
	Kind                    string               `json:"kind"`
	ConsumedWaitingPromptID string               `json:"consumed_waiting_prompt_id,omitempty"`
	AppliedPermissionType   string               `json:"applied_permission_type,omitempty"`
	Current                 flruntime.ThreadView `json:"current"`
}

// --- HTTP API types (snake_case, stable) ---

type ModelsResponse struct {
	Directory    ModelDirectory   `json:"directory"`
	CurrentModel string           `json:"current_model"`
	Models       []Model          `json:"models"`
	Runtime      *AIRuntimeStatus `json:"runtime,omitempty"`
}

// NewModelsResponse keeps the public models contract stable for empty results.
func NewModelsResponse(runtime *AIRuntimeStatus) *ModelsResponse {
	return &ModelsResponse{
		Directory: ModelDirectory{Models: []ModelDirectoryModel{}, Sources: []ModelDirectorySource{}},
		Models:    make([]Model, 0),
		Runtime:   runtime,
	}
}

// ThreadSummaryUnavailable identifies a settings-only row. It carries no
// canonical title, timestamps or lifecycle; consumers must keep its failure local.
type ThreadSummaryUnavailable struct {
	Code string `json:"code"`
}

type ThreadView struct {
	projectTurnID         string
	projectInputTitle     string
	catalogEndpointID     string
	ReadStatus            *FlowerThreadReadView         `json:"read_status,omitempty"`
	TessivenCanvasID      string                        `json:"tessiven_canvas_id,omitempty"`
	SummaryUnavailable    *ThreadSummaryUnavailable     `json:"summary_unavailable,omitempty"`
	Cancellation          *flruntime.ThreadCancellation `json:"cancellation,omitempty"`
	ThreadID              string                        `json:"thread_id"`
	ProjectRoleID         string                        `json:"project_role_id,omitempty"`
	ProjectWorkItemID     string                        `json:"work_item_id,omitempty"`
	ProjectRoleName       string                        `json:"project_role_name,omitempty"`
	ProjectRoleVersion    int64                         `json:"project_role_version,omitempty"`
	Title                 string                        `json:"title"`
	TitleStatus           string                        `json:"title_status"`
	TitleGeneration       int64                         `json:"title_generation"`
	ModelID               string                        `json:"model_id"`
	PermissionType        string                        `json:"permission_type"`
	WorkingDir            string                        `json:"working_dir"`
	ProjectDir            string                        `json:"project_dir,omitempty"`
	QueuedTurnCount       int                           `json:"queued_turn_count"`
	QueuedTurns           []QueuedTurnView              `json:"queued_turns"`
	RunStatus             string                        `json:"run_status"`
	ReadOnlyReason        string                        `json:"read_only_reason,omitempty"`
	RunUpdatedAtUnixMs    int64                         `json:"run_updated_at_unix_ms"`
	RunErrorCode          string                        `json:"run_error_code,omitempty"`
	RunErrorDetail        string                        `json:"run_error_detail,omitempty"`
	RunError              string                        `json:"run_error,omitempty"`
	WaitingPrompt         *RequestUserInputPrompt       `json:"waiting_prompt,omitempty"`
	ActiveRunID           string                        `json:"active_run_id,omitempty"`
	RunProgress           *FlowerRunProgress            `json:"run_progress,omitempty"`
	ApprovalPending       *bool                         `json:"approval_pending,omitempty"`
	ApprovalPendingCount  int                           `json:"approval_pending_count,omitempty"`
	ReasoningSelection    config.AIReasoningSelection   `json:"reasoning_selection,omitempty"`
	ReasoningCapability   config.AIReasoningCapability  `json:"reasoning_capability,omitempty"`
	PinRank               int64                         `json:"pin_rank"`
	PinnedAtUnixMs        int64                         `json:"pinned_at_unix_ms,omitempty"`
	SettingsRevision      int64                         `json:"settings_revision"`
	InteractionAtUnixMs   int64                         `json:"interaction_at_unix_ms,omitempty"`
	CreatedAtUnixMs       int64                         `json:"created_at_unix_ms"`
	UpdatedAtUnixMs       int64                         `json:"updated_at_unix_ms"`
	LastMessageAtUnixMs   int64                         `json:"last_message_at_unix_ms"`
	LastMessagePreview    string                        `json:"last_message_preview"`
	Subagents             []FlowerSubagentSummary       `json:"subagents,omitempty"`
	StopScope             *FlowerStopScope              `json:"stop_scope,omitempty"`
	ModelContext          *flruntime.ThreadModelContext `json:"model_context,omitempty"`
	ContextUsage          *FlowerContextUsage           `json:"context_usage,omitempty"`
	ContextCompactions    []FlowerContextCompaction     `json:"context_compactions,omitempty"`
	TimelineDecorations   []FlowerTimelineDecoration    `json:"timeline_decorations,omitempty"`
	FlowerActivity        FlowerThreadReadSnapshot      `json:"-"`
	SideContextOnly       bool                          `json:"side_context_only,omitempty"`
	PersistentSideThreads string                        `json:"persistent_side_threads,omitempty"`
}

type ListThreadsResponse struct {
	Threads    []ThreadView `json:"threads"`
	NextCursor string       `json:"next_cursor,omitempty"`
}

// FlowerThreadDetail joins Redeven-owned thread metadata with Floret's typed
// current view. Current is serialized through the Redi projection boundary,
// which redacts opaque resource references and adds scoped attachment URLs.
// The two fields have distinct owners and are replaced atomically by the detail
// endpoint; summary updates never write Current.
type FlowerThreadDetail struct {
	ComputerEvidence *FlowerComputerEvidence `json:"-"`
	Window           *FlowerHistoryWindow    `json:"window,omitempty"`
	Thread           ThreadView              `json:"thread"`
	Current          flruntime.ThreadView    `json:"current"`
}

type FlowerSubagentSummary struct {
	Title           string `json:"title"`
	TitleStatus     string `json:"title_status"`
	TitleGeneration int64  `json:"title_generation"`
	ParentThreadID  string `json:"parent_thread_id"`
	ThreadID        string `json:"thread_id"`
	TaskName        string `json:"task_name,omitempty"`
	TaskDescription string `json:"task_description,omitempty"`
	ContextMode     string `json:"context_mode,omitempty"`
	Status          string `json:"status"`
	LastMessage     string `json:"last_message,omitempty"`
	WaitingPrompt   string `json:"waiting_prompt,omitempty"`
	QueuedInputs    int    `json:"queued_inputs,omitempty"`
	CanSendInput    bool   `json:"can_send_input"`
	CanInterrupt    bool   `json:"can_interrupt"`
	CanClose        bool   `json:"can_close"`
	CreatedAtUnixMs int64  `json:"created_at_ms,omitempty"`
	UpdatedAtUnixMs int64  `json:"updated_at_ms,omitempty"`
}

type FlowerSubagentDetailResponse struct {
	ComputerEvidence    *FlowerComputerEvidence       `json:"-"`
	Window              *FlowerHistoryWindow          `json:"window,omitempty"`
	ContextCompactions  []FlowerContextCompaction     `json:"context_compactions"`
	TimelineDecorations []FlowerTimelineDecoration    `json:"timeline_decorations"`
	ModelContext        *flruntime.ThreadModelContext `json:"model_context,omitempty"`
	ContextUsage        *FlowerContextUsage           `json:"context_usage,omitempty"`
	Summary             FlowerSubagentSummary         `json:"summary"`
	Current             flruntime.ThreadView          `json:"current"`
}

type CreateThreadRequest struct {
	pluginConversationID string
	automationWork       *automation.ThreadBinding
	TessivenCanvasID     string `json:"tessiven_canvas_id,omitempty"`
	// managedSource is assigned only after authenticated draft resolution.
	managedSource      *plugincreation.SourceScope
	appDraftID         string
	ClientRequestID    string                      `json:"client_request_id"`
	Title              string                      `json:"title"`
	ModelID            string                      `json:"model_id,omitempty"`
	PermissionType     string                      `json:"permission_type,omitempty"`
	WorkingDir         *string                     `json:"working_dir,omitempty"`
	ReasoningSelection config.AIReasoningSelection `json:"reasoning_selection,omitempty"`
}

type CreateThreadResponse struct {
	ClientRequestID string     `json:"client_request_id"`
	Thread          ThreadView `json:"thread"`
}

type ForkThreadRequest struct {
	sideThread           bool
	sideContextOnly      bool
	sidePassages         []SideTurnPassage
	validateSideDraft    func() error
	pluginConversationID string
	SourceItemID         string `json:"source_item_id,omitempty"`
	ClientRequestID      string `json:"client_request_id"`
	Title                string `json:"title,omitempty"`
}

type ForkThreadResponse struct {
	ClientRequestID string     `json:"client_request_id"`
	Thread          ThreadView `json:"thread"`
}

type PatchThreadRequest struct {
	StopIncompatibleProcesses bool            `json:"stop_incompatible_processes,omitempty"`
	Title                     *string         `json:"title,omitempty"`
	ModelID                   *string         `json:"model_id,omitempty"`
	PermissionType            *string         `json:"permission_type,omitempty"`
	Pinned                    *bool           `json:"pinned,omitempty"`
	ReasoningSelection        json.RawMessage `json:"reasoning_selection,omitempty"`
}

type ListThreadMessagesResponse struct {
	Messages            []any                      `json:"messages"`
	TimelineDecorations []FlowerTimelineDecoration `json:"timeline_decorations,omitempty"`
	NextBeforeID        int64                      `json:"next_before_id,omitempty"`
	HasMore             bool                       `json:"has_more,omitempty"`
	TotalReturned       int                        `json:"total_returned,omitempty"`
}

type FlowerAttachmentView struct {
	AttachmentID      string `json:"attachment_id"`
	Name              string `json:"name"`
	MimeType          string `json:"mime_type"`
	SizeBytes         int64  `json:"size_bytes"`
	UnicodeCodePoints *int64 `json:"unicode_code_points,omitempty"`
	LogicalLineCount  *int64 `json:"logical_line_count,omitempty"`
	URL               string `json:"url,omitempty"`
}

type QueuedTurnView struct {
	QueueID         string                 `json:"queue_id"`
	RequestKey      string                 `json:"request_key"`
	Text            string                 `json:"text"`
	CreatedAtUnixMs int64                  `json:"created_at_unix_ms"`
	Attachments     []FlowerAttachmentView `json:"attachments,omitempty"`
	ContextAction   *ContextActionEnvelope `json:"context_action,omitempty"`
}

type ReorderQueueRequest struct {
	OrderedQueueIDs []string `json:"ordered_queue_ids"`
}

// StopThreadRequest binds a user stop action to the displayed execution.
// Empty fields preserve the existing unbound API for internal callers.
type StopThreadRequest struct {
	Subtree         *flruntime.StopSubtreeInput `json:"subtree,omitempty"`
	ExpectedTurnID  string                      `json:"expected_turn_id,omitempty"`
	ExpectedRunID   string                      `json:"expected_run_id,omitempty"`
	ClientRequestID string                      `json:"client_request_id,omitempty"`
}

type StopThreadResponse struct {
	Result *flruntime.StopSubtreeResult `json:"result,omitempty"`
	Status string                       `json:"status,omitempty"`
	OK     bool                         `json:"ok"`
}

type RetryThreadContinuationResponse struct {
	OK bool `json:"ok"`
}

// RunStartRequest is the HTTP request body for starting an AI run.
//
// Notes:
// - thread_id is mandatory; the agent builds history from the persisted thread store.
// - history must NOT be provided by clients (agent is the source of truth).
type RunStartRequest struct {
	ThreadID          string                   `json:"thread_id"`
	Model             string                   `json:"model"`
	Input             RunInput                 `json:"input"`
	Options           RunOptions               `json:"options"`
	StagingScopeID    string                   `json:"-"`
	StagingCapability string                   `json:"-"`
	Retry             *FloretContinuationRetry `json:"-"`
}

// RunRequest is the internal run request for Go runtime execution.
type RunRequest struct {
	TurnKind        flruntime.TurnKind           `json:"-"`
	Model           string                       `json:"model"`
	Objective       string                       `json:"objective,omitempty"`
	Input           RunInput                     `json:"input"`
	Options         RunOptions                   `json:"options"`
	ModelCapability contextmodel.ModelCapability `json:"-"`
	Retry           *FloretContinuationRetry     `json:"-"`
}

type FloretContinuationRetry struct {
	LogicalRequestID identity.LogicalRequestID
	Reason           string
}

type RunInput struct {
	Text               string                          `json:"text"`
	Attachments        []RunAttachmentIn               `json:"attachments"`
	ContextAction      *ContextActionEnvelope          `json:"context_action,omitempty"`
	StructuredResponse *RequestUserInputResponseRecord `json:"-"`
	SecretAnswers      []RequestUserInputSecretAnswer  `json:"-"`
}

func (input *RunInput) UnmarshalJSON(data []byte) error {
	type runInputWire RunInput
	var decoded runInputWire
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&decoded); err != nil {
		return err
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		if err == nil {
			return errors.New("invalid run input")
		}
		return err
	}
	*input = RunInput(decoded)
	return nil
}

type RunAttachmentIn struct {
	AttachmentID string `json:"attachment_id"`
}

type RunOptions struct {
	// ReasoningOnly relaxes tool-pressure heuristics while preserving the same Floret turn flow.
	ReasoningOnly bool `json:"reasoning_only,omitempty"`

	// NoUserInteraction prevents direct user-input prompts for autonomous runs.
	// Tool approval waits are governed by the explicit approver/delegation policy.
	NoUserInteraction bool `json:"no_user_interaction,omitempty"`

	// ToolAllowlist is an internal runtime guard that limits the visible tool surface
	// for the current run. It is intended for runtime-owned callers such as evals and
	// subagent_manage rather than general user-facing requests.
	ToolAllowlist []string `json:"tool_allowlist,omitempty"`

	// PermissionType controls the run tool surface and approval policy.
	PermissionType string `json:"permission_type,omitempty"`

	// Provider controls.
	ReasoningSelection config.AIReasoningSelection `json:"reasoning_selection,omitempty"`
	CacheControl       string                      `json:"cache_control,omitempty"`
	ResponseFormat     string                      `json:"response_format,omitempty"`
	Temperature        *float64                    `json:"temperature,omitempty"`
	TopP               *float64                    `json:"top_p,omitempty"`

	// Optional hard budgets (0 means unset). Input is cumulative across one run;
	// output is the maximum for each provider request.
	MaxInputTokens  int     `json:"max_input_tokens,omitempty"`
	MaxOutputTokens int     `json:"max_output_tokens,omitempty"`
	MaxCostUSD      float64 `json:"max_cost_usd,omitempty"`

	// CompactionThreshold controls when runtime compaction is triggered.
	// Value is a fraction in range [0,1]. 0 means use runtime default.
	CompactionThreshold float64 `json:"compaction_threshold,omitempty"`
}

type ToolApprovalRequest struct {
	ToolID   string `json:"tool_id"`
	Approved bool   `json:"approved"`
}

type UploadResponse struct {
	AttachmentID      string `json:"attachment_id"`
	URL               string `json:"url"`
	DownloadURL       string `json:"download_url"`
	LogicalLocator    string `json:"logical_locator"`
	Name              string `json:"name"`
	DisplayName       string `json:"display_name"`
	Size              int64  `json:"size"`
	SizeBytes         int64  `json:"size_bytes"`
	MimeType          string `json:"mime_type"`
	DetectedMediaType string `json:"detected_media_type"`
	ContentSHA256     string `json:"content_sha256"`
	UnicodeCodePoints *int64 `json:"unicode_code_points"`
	LogicalLineCount  *int64 `json:"logical_line_count"`
	Source            string `json:"source"`
}

type AttachmentMediaTypeCapability struct {
	MediaType string `json:"media_type"`
	Mode      string `json:"mode"`
}

// AttachmentCapabilities reports upload limits and provider presentation routes.
// Model modalities and tools never decide whether an attachment can be admitted.
type AttachmentCapabilities struct {
	Revision         string                          `json:"revision"`
	ModelID          string                          `json:"model_id"`
	Enabled          bool                            `json:"enabled"`
	MaxCount         int                             `json:"max_count"`
	MaxItemBytes     int64                           `json:"max_item_bytes"`
	MaxTurnBytes     int64                           `json:"max_turn_bytes"`
	MediaTypes       []AttachmentMediaTypeCapability `json:"media_types"`
	SupportsLongText bool                            `json:"supports_long_text"`
}

type StagedLongTextResponse struct {
	Attachment    *UploadResponse `json:"attachment"`
	Text          string          `json:"text"`
	ContentSHA256 string          `json:"content_sha256"`
}

// RunState is the normalized state machine for a single AI run.
type RunState string

const (
	RunStateIdle            RunState = "idle"
	RunStateAccepted        RunState = "accepted"
	RunStateRunning         RunState = "running"
	RunStateWaitingApproval RunState = "waiting_approval"
	RunStateRecovering      RunState = "recovering"
	RunStateFinalizing      RunState = "finalizing"
	RunStateWaitingUser     RunState = "waiting_user"
	RunStateSuccess         RunState = "success"
	RunStateFailed          RunState = "failed"
	RunStateCanceled        RunState = "canceled"
	RunStateTimedOut        RunState = "timed_out"
)

func NormalizeRunState(raw string) RunState {
	v := strings.TrimSpace(strings.ToLower(raw))
	switch RunState(v) {
	case RunStateAccepted, RunStateRunning, RunStateWaitingApproval, RunStateRecovering, RunStateFinalizing, RunStateWaitingUser, RunStateSuccess, RunStateFailed, RunStateCanceled, RunStateTimedOut:
		return RunState(v)
	default:
		return RunStateIdle
	}
}

func IsActiveRunState(raw string) bool {
	s := NormalizeRunState(raw)
	switch s {
	case RunStateAccepted, RunStateRunning, RunStateWaitingApproval, RunStateRecovering, RunStateFinalizing:
		return true
	default:
		return false
	}
}

// --- StreamEvent types (camelCase, aligned with @floegence/floe-webapp-core) ---

type streamEventMessageStart struct {
	Type         string `json:"type"`
	MessageID    string `json:"messageId"`
	AttemptEpoch int    `json:"attemptEpoch,omitempty"`
}

type streamEventBlockStart struct {
	Type       string `json:"type"`
	MessageID  string `json:"messageId"`
	BlockIndex int    `json:"blockIndex"`
	BlockType  string `json:"blockType"`
}

type streamEventBlockDelta struct {
	Type       string `json:"type"`
	MessageID  string `json:"messageId"`
	BlockIndex int    `json:"blockIndex"`
	Delta      string `json:"delta"`
}

type streamEventBlockSet struct {
	Type       string      `json:"type"`
	MessageID  string      `json:"messageId"`
	BlockIndex int         `json:"blockIndex"`
	Block      interface{} `json:"block"`
}

type streamEventMessageEnd struct {
	Type      string `json:"type"`
	MessageID string `json:"messageId"`
}

type streamEventError struct {
	Type      string `json:"type"`
	MessageID string `json:"messageId"`
	Error     string `json:"error"`
}

type streamEventLifecyclePhase struct {
	Type      string         `json:"type"`
	MessageID string         `json:"messageId,omitempty"`
	Phase     string         `json:"phase"`
	Diag      map[string]any `json:"diag,omitempty"`
}

// RealtimeEventType defines the high-level AI event category sent over Flowersec RPC notify.
type RealtimeEventType string

const (
	RealtimeEventTypeStream        RealtimeEventType = "stream_event"
	RealtimeEventTypeThreadState   RealtimeEventType = "thread_state"
	RealtimeEventTypeThreadSummary RealtimeEventType = "thread_summary"
)

// RealtimeStreamKind is a low-cardinality stream category for diagnostics/UI routing.
type RealtimeStreamKind string

const (
	RealtimeStreamKindLifecycle RealtimeStreamKind = "lifecycle"
	RealtimeStreamKindAssistant RealtimeStreamKind = "assistant"
	RealtimeStreamKindTool      RealtimeStreamKind = "tool"
	RealtimeStreamKindContext   RealtimeStreamKind = "context"
)

// RealtimeLifecyclePhase marks lifecycle transitions.
type RealtimeLifecyclePhase string

const (
	RealtimePhaseStart       RealtimeLifecyclePhase = "start"
	RealtimePhaseStateChange RealtimeLifecyclePhase = "state_change"
	RealtimePhaseEnd         RealtimeLifecyclePhase = "end"
	RealtimePhaseError       RealtimeLifecyclePhase = "error"
)

// RealtimeEvent is emitted by the agent for cross-session AI chat collaboration.
//
// JSON fields use snake_case because this payload is transported over Redeven RPC wire.
type RealtimeEvent struct {
	EventType     RealtimeEventType       `json:"event_type"`
	EndpointID    string                  `json:"endpoint_id"`
	ThreadID      string                  `json:"thread_id"`
	TurnID        string                  `json:"turn_id,omitempty"`
	RunID         string                  `json:"run_id"`
	AtUnixMs      int64                   `json:"at_unix_ms"`
	StreamKind    RealtimeStreamKind      `json:"stream_kind,omitempty"`
	Phase         RealtimeLifecyclePhase  `json:"phase,omitempty"`
	Diag          map[string]any          `json:"diag,omitempty"`
	StreamEvent   any                     `json:"stream_event,omitempty"`
	RunStatus     string                  `json:"run_status,omitempty"`
	RunErrorCode  string                  `json:"run_error_code,omitempty"`
	RunError      string                  `json:"run_error,omitempty"`
	WaitingPrompt *RequestUserInputPrompt `json:"waiting_prompt,omitempty"`

	// Thread summary events (EventType=thread_summary).
	Title                string                       `json:"title,omitempty"`
	TitleStatus          string                       `json:"title_status,omitempty"`
	ModelID              string                       `json:"model_id,omitempty"`
	UpdatedAtUnixMs      int64                        `json:"updated_at_unix_ms,omitempty"`
	LastMessagePreview   string                       `json:"last_message_preview,omitempty"`
	LastMessageAtUnixMs  int64                        `json:"last_message_at_unix_ms,omitempty"`
	ActiveRunID          string                       `json:"active_run_id,omitempty"`
	ApprovalPending      *bool                        `json:"approval_pending,omitempty"`
	ApprovalPendingCount int                          `json:"approval_pending_count,omitempty"`
	PermissionType       string                       `json:"permission_type,omitempty"`
	QueuedTurnCount      int                          `json:"queued_turn_count,omitempty"`
	QueuedTurns          []QueuedTurnView             `json:"queued_turns,omitempty"`
	ReasoningSelection   config.AIReasoningSelection  `json:"reasoning_selection,omitempty"`
	ReasoningCapability  config.AIReasoningCapability `json:"reasoning_capability,omitempty"`
}

// ActiveThreadRun is returned in subscribe snapshots so late subscribers can discover
// currently running threads before live events arrive.
type ActiveThreadRun struct {
	ThreadID string `json:"thread_id"`
	RunID    string `json:"run_id"`
}

// EditQueuedInputRequest supports text-only callers or complete content edits.
type EditQueuedInputRequest struct {
	ClientRequestID string             `json:"client_request_id"`
	Text            string             `json:"text"`
	ExpectedText    *string            `json:"expected_text"`
	Content         *EditQueuedContent `json:"content,omitempty"`
}

type EditQueuedContent struct {
	ExpectedInputFingerprint string                 `json:"expected_input_fingerprint"`
	Text                     string                 `json:"text"`
	RetainedAttachmentIDs    []string               `json:"retained_attachment_ids"`
	RetainedReferenceIDs     []string               `json:"retained_reference_ids"`
	Attachments              []RunAttachmentIn      `json:"attachments,omitempty"`
	ContextAction            *ContextActionEnvelope `json:"context_action,omitempty"`
	StagingScopeID           string                 `json:"staging_scope_id,omitempty"`
	StagingCapability        string                 `json:"-"`
}
