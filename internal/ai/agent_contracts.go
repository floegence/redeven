package ai

import (
	"context"
	"encoding/json"

	flidentity "github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/config"
)

// StreamEventType is the normalized stream event kind produced by provider adapters.
type StreamEventType string

const (
	StreamEventTransport     StreamEventType = "transport"
	StreamEventHostedTool    StreamEventType = "hosted_tool"
	StreamEventTextDelta     StreamEventType = "text_delta"
	StreamEventToolCallStart StreamEventType = "tool_call_start"
	StreamEventToolCallDelta StreamEventType = "tool_call_delta"
	StreamEventToolCallEnd   StreamEventType = "tool_call_end"
	StreamEventThinkingDelta StreamEventType = "thinking_delta"
	StreamEventUsage         StreamEventType = "usage"
	StreamEventFinishReason  StreamEventType = "finish_reason"
)

type PartialToolCall struct {
	ID        string         `json:"id,omitempty"`
	Name      string         `json:"name,omitempty"`
	Arguments map[string]any `json:"arguments,omitempty"`
}

type PartialUsage struct {
	OutputTokensReported    bool   `json:"output_tokens_reported,omitempty"`
	InputTokensReported     bool   `json:"input_tokens_reported,omitempty"`
	InputTokenScope         string `json:"input_token_scope,omitempty"`
	OutputIncludesReasoning bool   `json:"output_includes_reasoning,omitempty"`
	TotalTokensReported     bool   `json:"total_tokens_reported,omitempty"`
	TotalTokens             int64  `json:"total_tokens,omitempty"`
	Available               bool   `json:"available,omitempty"`
	InputTokens             int64  `json:"input_tokens,omitempty"`
	OutputTokens            int64  `json:"output_tokens,omitempty"`
	ReasoningTokens         int64  `json:"reasoning_tokens,omitempty"`
	CacheReadTokensReported bool   `json:"cache_read_tokens_reported,omitempty"`
	CacheReadTokens         int64  `json:"cache_read_tokens,omitempty"`
	CacheWriteTokens        int64  `json:"cache_write_tokens,omitempty"`
}

type StreamEvent struct {
	Transport       *flprovider.TransportObservation `json:"transport,omitempty"`
	OutputPart      *flprovider.OutputPart           `json:"output_part,omitempty"`
	HostedToolEvent *flprovider.Event                `json:"hosted_tool_event,omitempty"`
	Type            StreamEventType                  `json:"type"`
	Text            string                           `json:"text,omitempty"`
	ToolCall        *PartialToolCall                 `json:"tool_call,omitempty"`
	Usage           *PartialUsage                    `json:"usage,omitempty"`
	FinishHint      string                           `json:"finish_hint,omitempty"`
}

type ContentPart struct {
	ModelImage *modelImageRepresentation `json:"model_image,omitempty"`
	Type       string                    `json:"type"`
	Text       string                    `json:"text,omitempty"`
	FileURI    string                    `json:"file_uri,omitempty"`
	MimeType   string                    `json:"mime_type,omitempty"`
	ToolCallID string                    `json:"tool_call_id,omitempty"`
	ToolUseID  string                    `json:"tool_use_id,omitempty"`
	ToolName   string                    `json:"tool_name,omitempty"`
	ArgsJSON   string                    `json:"args_json,omitempty"`
	JSON       []byte                    `json:"json,omitempty"`
}

type Message struct {
	Attribution *flprovider.MessageAttribution `json:"attribution,omitempty"`
	Role        string                         `json:"role"`
	Content     []ContentPart                  `json:"content"`
}

type ProviderControls struct {
	ReasoningSelection  config.AIReasoningSelection  `json:"reasoning_selection,omitempty"`
	ReasoningCapability config.AIReasoningCapability `json:"reasoning_capability,omitempty"`
	CacheControl        string                       `json:"cache_control,omitempty"`
	ResponseFormat      string                       `json:"response_format,omitempty"`
	Temperature         *float64                     `json:"temperature,omitempty"`
	TopP                *float64                     `json:"top_p,omitempty"`
}

type TurnBudgets struct {
	// MaxOutputToken limits one provider request, not cumulative run output.
	MaxOutputToken int     `json:"max_output_tokens,omitempty"`
	MaxCostUSD     float64 `json:"max_cost_usd,omitempty"`
}

type ModeFlags struct {
	ReasoningOnly bool `json:"reasoning_only,omitempty"`
}

type ModelGatewayRequest struct {
	// Local read-only preparation only. Remote executors receive no sample tools.
	threadSample bool
	// Owned by a single Floret preparation. Other callers retain their own slices.
	ownedMessages        bool
	Compaction           bool                           `json:"compaction,omitempty"`
	CompactionConsumed   []Message                      `json:"compaction_consumed,omitempty"`
	CompactionFragmented []Message                      `json:"compaction_fragmented,omitempty"`
	ThreadID             flidentity.ThreadID            `json:"thread_id,omitempty"`
	TurnID               flidentity.TurnID              `json:"turn_id,omitempty"`
	TraceID              flidentity.TraceID             `json:"trace_id,omitempty"`
	LogicalRequestID     flidentity.LogicalRequestID    `json:"logical_request_id,omitempty"`
	AttemptID            string                         `json:"attempt_id,omitempty"`
	AttemptEpoch         int                            `json:"attempt_epoch,omitempty"`
	Step                 int                            `json:"step"`
	Protocol             string                         `json:"protocol,omitempty"`
	RunID                flidentity.RunID               `json:"run_id,omitempty"`
	PromptScopeID        flidentity.PromptScopeID       `json:"prompt_scope_id,omitempty"`
	ReusePolicy          *flprovider.RequestReusePolicy `json:"reuse_policy,omitempty"`
	PreviousState        *ModelGatewayState             `json:"previous_state,omitempty"`
	Model                string                         `json:"model"`
	Messages             []Message                      `json:"messages"`
	Tools                []ToolDef                      `json:"tools"`
	Budgets              TurnBudgets                    `json:"budgets"`
	ModeFlags            ModeFlags                      `json:"mode_flags"`
	ProviderControls     ProviderControls               `json:"provider_controls,omitempty"`
	WebSearchMode        string                         `json:"web_search_mode,omitempty"`
}

type ToolCall struct {
	ID   string         `json:"id"`
	Name string         `json:"name"`
	Args map[string]any `json:"args"`
	// ArgsJSON carries exact provider argument text, including rejected syntax.
	// It is mutually exclusive with Args; Floret owns model input validation.
	ArgsJSON string `json:"args_json,omitempty"`
}

type ToolResult struct {
	ruleDelivery          []ruleDocument
	rulePages             []*FileReadResult
	effectUncertain       bool
	executionFacts        toolExecutionFacts
	ToolID                string             `json:"tool_id,omitempty"`
	ToolName              string             `json:"tool_name,omitempty"`
	Status                string             `json:"status"`
	Summary               string             `json:"summary,omitempty"`
	Details               string             `json:"details,omitempty"`
	Data                  any                `json:"data,omitempty"`
	Pending               *PendingToolResult `json:"pending,omitempty"`
	Error                 *aitools.ToolError `json:"error,omitempty"`
	Truncated             bool               `json:"truncated,omitempty"`
	ContentRef            string             `json:"content_ref,omitempty"`
	Attachments           []ToolAttachment   `json:"attachments,omitempty"`
	cancellationConfirmed bool
	dispatchErr           error
	activityInput         map[string]any
}

type ToolAttachment struct {
	ResourceRef string `json:"resource_ref"`
	Name        string `json:"name,omitempty"`
	MIMEType    string `json:"mime_type"`
	SizeBytes   int64  `json:"size_bytes,omitempty"`
	SHA256      string `json:"sha256,omitempty"`
}

type PendingToolResult struct {
	Handle      string            `json:"handle"`
	Summary     string            `json:"summary"`
	Instruction string            `json:"instruction"`
	Metadata    map[string]string `json:"metadata,omitempty"`
}

type SourceRef struct {
	StartIndex *int   `json:"start_index,omitempty"`
	EndIndex   *int   `json:"end_index,omitempty"`
	Title      string `json:"title,omitempty"`
	URL        string `json:"url"`
}

type TurnUsage struct {
	OutputTokensReported    bool   `json:"output_tokens_reported,omitempty"`
	InputTokensReported     bool   `json:"input_tokens_reported,omitempty"`
	InputTokenScope         string `json:"input_token_scope,omitempty"`
	OutputIncludesReasoning bool   `json:"output_includes_reasoning,omitempty"`
	TotalTokensReported     bool   `json:"total_tokens_reported,omitempty"`
	TotalTokens             int64  `json:"total_tokens,omitempty"`
	Available               bool   `json:"available,omitempty"`
	InputTokens             int64  `json:"input_tokens,omitempty"`
	OutputTokens            int64  `json:"output_tokens,omitempty"`
	ReasoningTokens         int64  `json:"reasoning_tokens,omitempty"`
	CacheReadTokensReported bool   `json:"cache_read_tokens_reported,omitempty"`
	CacheReadTokens         int64  `json:"cache_read_tokens,omitempty"`
	CacheWriteTokens        int64  `json:"cache_write_tokens,omitempty"`
}

type ModelGatewayState struct {
	ReusePolicy flprovider.StateReusePolicy `json:"reuse_policy,omitempty"`
	Kind        string                      `json:"kind,omitempty"`
	ID          string                      `json:"id,omitempty"`
	Attributes  map[string]string           `json:"attributes,omitempty"`
}

type ModelGatewayResult struct {
	Measurement     *flprovider.RequestMeasurement `json:"-"`
	ResponseID      string                         `json:"-"`
	FinishReason    string                         `json:"finish_reason"`
	Text            string                         `json:"text,omitempty"`
	Reasoning       string                         `json:"reasoning,omitempty"`
	ToolCalls       []ToolCall                     `json:"tool_calls,omitempty"`
	Sources         []SourceRef                    `json:"sources,omitempty"`
	Usage           TurnUsage                      `json:"usage,omitempty"`
	ProviderState   *ModelGatewayState             `json:"provider_state,omitempty"`
	RawProviderDiag map[string]any                 `json:"raw_provider_diag,omitempty"`
	StreamEvents    []StreamEvent                  `json:"stream_events,omitempty"`
	ToolResults     []ToolResult                   `json:"tool_results,omitempty"`
}

// ModelGateway streams one provider request for a Floret hosted turn.
type ModelGateway interface {
	StreamTurn(ctx context.Context, req ModelGatewayRequest, onEvent func(StreamEvent)) (ModelGatewayResult, error)
}

type directModelGateway interface {
	Turn(ctx context.Context, req ModelGatewayRequest) (ModelGatewayResult, error)
}

type ToolDef struct {
	Strict           bool                         `json:"strict"`
	Name             string                       `json:"name"`
	Description      string                       `json:"description,omitempty"`
	InputSchema      json.RawMessage              `json:"input_schema,omitempty"`
	OutputSchema     json.RawMessage              `json:"output_schema,omitempty"`
	Mutating         bool                         `json:"mutating,omitempty"`
	RequiresApproval bool                         `json:"requires_approval,omitempty"`
	Visibility       ToolVisibilityClass          `json:"visibility,omitempty"`
	Capabilities     []ToolCapabilityClass        `json:"capabilities,omitempty"`
	Presentation     aitools.ToolPresentationSpec `json:"presentation,omitempty"`
	Source           string                       `json:"source,omitempty"`
	Namespace        string                       `json:"namespace,omitempty"`
	Priority         int                          `json:"priority,omitempty"`
}

type PermissionToolFilter interface {
	FilterTools(permissionType FlowerPermissionType, all []ToolDef) []ToolDef
}

type ModelSelectInput struct {
	Mode          string
	ReasoningOnly bool
	Configured    string
}

type ModelSelector interface {
	Select(ctx context.Context, in ModelSelectInput) (provider string, model string, reason string)
}
