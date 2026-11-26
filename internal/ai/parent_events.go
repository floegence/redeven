package ai

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/session"
)

func builtInParentEventToolDefinitions() []ToolDef {
	return []ToolDef{
		{Name: "subagent_report", Description: "You are a child task managed by your direct parent. Report a discovery, question, blocker or help request to that parent. Returns an event ref; does not pause, complete or wake a task. Finishing your response automatically notifies the parent; the parent reads your full result through subagent_manage await, inspect or bounded wait.", InputSchema: toolSchemaRaw(map[string]any{"type": "object", "properties": map[string]any{"message": map[string]any{"type": "string", "minLength": 1, "maxLength": 8192, "description": "At most 8192 UTF-8 bytes."}}, "required": []string{"message"}, "additionalProperties": false}), Visibility: ToolVisibilitySharedReadonly, Capabilities: []ToolCapabilityClass{ToolCapabilityInteraction}, Source: "builtin", Namespace: "builtin.subagent", Priority: 100},
		{Name: "subagent_read_events", Description: "List child event refs or read report text addressed to the current parent thread, including earlier turns. This is not a global event stream. read requires event_id or a fixed first_event_id/last_event_id range; continue with next_after_event_id. Completion events contain no final report; use subagent_manage await, inspect or bounded wait for reports and failures.", InputSchema: toolSchemaRaw(map[string]any{"type": "object", "properties": map[string]any{"action": map[string]any{"type": "string", "enum": []string{"list", "read"}}, "event_id": map[string]any{"type": "string"}, "first_event_id": map[string]any{"type": "string"}, "last_event_id": map[string]any{"type": "string"}, "after_event_id": map[string]any{"type": "string"}, "limit": map[string]any{"type": "integer", "minimum": 1, "maximum": 100}}, "required": []string{"action"}, "additionalProperties": false}), Visibility: ToolVisibilitySharedReadonly, Capabilities: []ToolCapabilityClass{ToolCapabilityReadonlyLocal}, Source: "builtin", Namespace: "builtin.subagent", Priority: 100},
	}
}

func (r *run) parentEventService() (flruntime.ThreadParentEventService, error) {
	if r == nil {
		return nil, errors.New("parent event runtime unavailable")
	}
	service, ok := r.threadRuntime.(flruntime.ThreadParentEventService)
	if !ok {
		return nil, errors.New("parent event runtime unavailable")
	}
	return service, nil
}

// Inv carries the exact one-shot authorization already consumed by buildFloretTools.
// Neither the model nor a product setting supplies sender or recipient identities.
func (r *run) reportToParent(ctx context.Context, inv fltools.Invocation[map[string]any]) (fltools.Result, error) {
	if r.subagentDepth == 0 {
		return fltools.Result{}, errors.New("subagent_report is available only to child tasks")
	}
	message, ok := inv.Args["message"].(string)
	if !ok || !utf8.ValidString(message) || strings.TrimSpace(message) == "" || len(message) > 8192 {
		return fltools.Result{}, errors.New("message requires nonempty UTF-8 text of at most 8192 bytes")
	}
	service, err := r.parentEventService()
	if err != nil {
		return fltools.Result{}, err
	}
	receipt, err := service.ReportToParent(ctx, flruntime.ReportToParentInput{ThreadID: inv.ThreadID, TurnID: inv.TurnID, RunID: inv.RunID, ToolCallID: inv.CallID, ToolName: inv.Name, ArgumentHash: floretEffectArgumentHash(inv.RawArgs), RequestKey: flruntime.RequestKey("report:" + inv.CallID), Message: message})
	if err != nil {
		return fltools.Result{}, err
	}
	return floretToolResultFromFlower(r, ToolResult{ToolID: inv.CallID, ToolName: inv.Name, Status: toolResultStatusSuccess, Summary: "parent.report.accepted", Data: receipt})
}

func (r *run) readSubagentEvents(ctx context.Context, args map[string]any) (any, error) {
	service, err := r.parentEventService()
	if err != nil {
		return nil, err
	}
	page, err := readParentEventPage(ctx, service, identity.ThreadID(r.threadID), args)
	if err != nil {
		return nil, err
	}
	return page, nil
}

func readParentEventPage(ctx context.Context, service flruntime.ThreadParentEventService, threadID identity.ThreadID, args map[string]any) (flruntime.ParentEventPage, error) {
	limit := parseIntArg(args, "limit", 50)
	if limit < 1 || limit > 100 {
		return flruntime.ParentEventPage{}, errors.New("limit must be between 1 and 100")
	}
	field := func(key string) string { return strings.TrimSpace(anyToString(args[key])) }
	switch field("action") {
	case "list":
		if field("event_id") != "" || field("first_event_id") != "" || field("last_event_id") != "" {
			return flruntime.ParentEventPage{}, errors.New("list accepts only after_event_id and limit")
		}
		return service.ListParentEvents(ctx, flruntime.ListParentEventsInput{ThreadID: threadID, AfterEventID: field("after_event_id"), Limit: limit})
	case "read":
		return service.ReadParentEvents(ctx, flruntime.ReadParentEventsInput{ThreadID: threadID, EventID: field("event_id"), FirstEventID: field("first_event_id"), LastEventID: field("last_event_id"), AfterEventID: field("after_event_id"), Limit: limit})
	default:
		return flruntime.ParentEventPage{}, fmt.Errorf("unsupported subagent_read_events action %q", field("action"))
	}
}

// GetFlowerParentEvents authorizes the current recipient before any canonical read.
// Event references and thread references never grant access by themselves.
func (s *Service) GetFlowerParentEvents(ctx context.Context, meta *session.Meta, threadID string, query ParentEventReadRequest) (flruntime.ParentEventPage, error) {
	if err := requireRead(meta); err != nil {
		return flruntime.ParentEventPage{}, err
	}
	settings, err := s.threadSettingsForRead(ctx, meta, threadID)
	if err != nil {
		return flruntime.ParentEventPage{}, err
	}
	if settings == nil {
		return flruntime.ParentEventPage{}, errors.New("parent conversation is unavailable")
	}
	service, ok := s.threadRuntime.(flruntime.ThreadParentEventService)
	if !ok {
		return flruntime.ParentEventPage{}, errors.New("parent event runtime unavailable")
	}
	limit := query.Limit
	if limit == 0 {
		limit = 50
	}
	if limit < 1 || limit > 100 {
		return flruntime.ParentEventPage{}, errors.New("limit must be between 1 and 100")
	}
	switch query.Action {
	case "list":
		if query.EventID != "" || query.FirstEventID != "" || query.LastEventID != "" {
			return flruntime.ParentEventPage{}, errors.New("list does not accept fixed event ranges")
		}
		return service.ListParentEvents(ctx, flruntime.ListParentEventsInput{ThreadID: identity.ThreadID(threadID), LeafID: query.LeafID, AfterOrdinal: query.AfterOrdinal, BeforeOrdinal: query.BeforeOrdinal, AfterEventID: query.AfterEventID, BeforeEventID: query.BeforeEventID, Latest: query.Latest, Limit: limit})
	case "read":
		if query.LeafID != "" || query.AfterOrdinal != 0 || query.BeforeOrdinal != 0 {
			return flruntime.ParentEventPage{}, errors.New("report detail does not accept source position selectors")
		}
		return service.ReadParentEvents(ctx, flruntime.ReadParentEventsInput{ThreadID: identity.ThreadID(threadID), EventID: query.EventID, FirstEventID: query.FirstEventID, LastEventID: query.LastEventID, AfterEventID: query.AfterEventID, BeforeEventID: query.BeforeEventID, Latest: query.Latest, Limit: limit})
	default:
		return flruntime.ParentEventPage{}, errors.New("unsupported event page action")
	}
}

type ParentEventReadRequest struct {
	LeafID        string `json:"leaf_id,omitempty"`
	AfterOrdinal  uint64 `json:"after_ordinal,omitempty"`
	BeforeOrdinal uint64 `json:"before_ordinal,omitempty"`
	BeforeEventID string `json:"before_event_id,omitempty"`
	Latest        bool   `json:"latest,omitempty"`
	Action        string `json:"action"`
	EventID       string `json:"event_id,omitempty"`
	FirstEventID  string `json:"first_event_id,omitempty"`
	LastEventID   string `json:"last_event_id,omitempty"`
	AfterEventID  string `json:"after_event_id,omitempty"`
	Limit         int    `json:"limit,omitempty"`
}
