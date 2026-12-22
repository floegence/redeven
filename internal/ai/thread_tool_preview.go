package ai

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/toolnames"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/session"
)

var ErrFlowerToolPreviewNotFound = errors.New("tool preview is unavailable")

const threadPreviewRowLimit = 10

type FlowerToolPreviewRequest struct {
	DescribeOutput bool   `json:"describe_output,omitempty"`
	RetainedOutput bool   `json:"retained_output,omitempty"`
	Offset         int64  `json:"offset,omitempty"`
	ThreadID       string `json:"-"`
	TurnID         string `json:"turn_id"`
	RunID          string `json:"run_id"`
	ToolCallID     string `json:"tool_call_id"`
}

type FlowerToolPreview struct {
	TerminalRef           string                          `json:"terminal_ref,omitempty"`
	CanReadOutput         bool                            `json:"can_read_output,omitempty"`
	TerminalRetainedBytes *int64                          `json:"terminal_retained_bytes,omitempty"`
	Output                *flruntime.ToolOutputPage       `json:"output,omitempty"`
	OutputUnavailable     string                          `json:"output_unavailable,omitempty"`
	ToolName              string                          `json:"tool_name"`
	Inputs                []fltools.StructuredActivityRow `json:"inputs"`
	Rows                  []fltools.StructuredActivityRow `json:"rows"`
	Total                 *int                            `json:"total,omitempty"`
	HasMore               bool                            `json:"has_more"`
	ContentUnavailable    bool                            `json:"content_unavailable,omitempty"`
}

// Cloud workspace readers can inspect their own confirmed shared-terminal
// records after reconnecting. Never infer ownership from thread visibility.
func (s *Service) ownWorkspaceTerminalPreview(ctx context.Context, meta *session.Meta, req FlowerToolPreviewRequest) bool {
	if req.DescribeOutput || req.RetainedOutput || req.Offset != 0 || !s.writesSharedWorkspace(ctx, meta) {
		return false
	}
	live, err := s.currentSharedWorkspaceSession(ctx, meta)
	if err != nil || !liveInteractivePrincipal(live) {
		return false
	}
	row, err := s.sharedLocalRootForRead(ctx, live, req.ThreadID)
	if err != nil || row == nil {
		return false
	}
	a, err := s.threadsDB.GetExecutionAuthorityByTurn(ctx, req.ThreadID, req.TurnID)
	if err != nil || a == nil || a.EndpointID != live.EndpointID || a.NamespacePublicID != live.NamespacePublicID || a.UserPublicID != live.UserPublicID {
		return false
	}
	var f frozenExecutionConfig
	if json.Unmarshal([]byte(a.ExecutionConfigJSON), &f) != nil || f.PersonalOwner == nil || *f.PersonalOwner != live.PersonalOwner() {
		return false
	}
	w := f.Workspace
	return w != nil && w.Binding == live.CloudBinding && w.StorageEndpoint == row.EndpointID && w.StorageNamespace == row.NamespacePublicID && w.FloeApp == live.FloeApp && w.CodeSpaceID == live.CodeSpaceID
}

// ReadFlowerToolPreview projects an authorized confirmed result without changing
// the canonical journal or adding private query content to Activity snapshots.
func (s *Service) ReadFlowerToolPreview(ctx context.Context, meta *session.Meta, req FlowerToolPreviewRequest) (FlowerToolPreview, error) {
	if strings.TrimSpace(req.ThreadID) == "" || strings.TrimSpace(req.TurnID) == "" || strings.TrimSpace(req.RunID) == "" || strings.TrimSpace(req.ToolCallID) == "" {
		return FlowerToolPreview{}, ErrFlowerToolPreviewNotFound
	}
	settings, err := s.threadSettingsForRead(ctx, meta, req.ThreadID)
	if err != nil || settings == nil && !s.ownWorkspaceTerminalPreview(ctx, meta, req) {
		return FlowerToolPreview{}, ErrFlowerToolPreviewNotFound
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadToolResultReader)
	if !ok {
		return FlowerToolPreview{}, ErrFlowerToolPreviewNotFound
	}
	result, found, err := reader.LookupToolResult(ctx, flruntime.LookupToolResultInput{ThreadID: identity.ThreadID(req.ThreadID), TurnID: identity.TurnID(req.TurnID), RunID: identity.RunID(req.RunID), ToolCallID: req.ToolCallID})
	// Resolve historical names only for display. Preserve the recorded call identity.
	displayName := toolnames.Historical(result.ToolName)
	if err != nil || !found || settings == nil && !toolnames.IsSharedTerminal(displayName) {
		return FlowerToolPreview{}, ErrFlowerToolPreviewNotFound
	}
	if toolnames.IsSharedTerminal(displayName) && req.Offset == 0 && !req.DescribeOutput && !req.RetainedOutput {
		var envelope struct{ Data map[string]any }
		if json.Unmarshal([]byte(result.Content), &envelope) != nil {
			return FlowerToolPreview{}, ErrFlowerToolPreviewNotFound
		}
		preview := FlowerToolPreview{TerminalRef: anyToString(envelope.Data["terminal_ref"]), ToolName: result.ToolName, Inputs: []fltools.StructuredActivityRow{}, Rows: []fltools.StructuredActivityRow{}}
		if displayName == toolnames.SharedTerminalObserveScreen {
			preview.Rows = append(preview.Rows, fltools.StructuredActivityRow{Content: result.Content, Format: "text"})
		}
		if displayName == toolnames.SharedTerminalSendInput {
			var args map[string]any
			if json.Unmarshal([]byte(result.Arguments), &args) == nil {
				preview.Inputs = append(preview.Inputs, fltools.StructuredActivityRow{Content: sharedInputDisplay(args), Format: "text"})
			}
		}
		return preview, nil
	}
	if req.RetainedOutput || req.DescribeOutput {
		preview := FlowerToolPreview{ToolName: result.ToolName, Inputs: []fltools.StructuredActivityRow{}, Rows: []fltools.StructuredActivityRow{}, OutputUnavailable: result.OutputUnavailable}
		preview.CanReadOutput = result.OutputRef != "" && result.PreviewOmitted
		if toolnames.IsCommand(displayName) {
			var envelope struct {
				Data struct {
					OutputRef string                         `json:"output_ref"`
					Retention *flruntime.ToolOutputRetention `json:"retention"`
				} `json:"data"`
			}
			if json.Unmarshal([]byte(result.Content), &envelope) == nil && envelope.Data.OutputRef != "" {
				ref, parseErr := fltools.ParseOutputReference(envelope.Data.OutputRef)
				if parseErr != nil || ref.Kind != "host_work" {
					return preview, ErrFlowerToolPreviewNotFound
				}
				// Fork inherits the immutable source, never the source thread authority.
				ref.ThreadID = identity.ThreadID(req.ThreadID)
				result.OutputRef = ref.String()
				preview.CanReadOutput = false
				if req.DescribeOutput && displayName == toolnames.CommandRun && (envelope.Data.Retention == nil || !envelope.Data.Retention.Sealed) {
					envelope.Data.Retention, err = s.terminalPreviewRetention(ctx, req, ref, envelope.Data.Retention)
					if err != nil {
						return preview, err
					}
				}
				if retention := envelope.Data.Retention; retention != nil {
					preview.TerminalRetainedBytes = &retention.RetainedBytes
					if retention.Reason != "" {
						preview.OutputUnavailable = retention.Reason
					}
				}
			}
		}
		if req.DescribeOutput {
			if req.RetainedOutput || req.Offset != 0 {
				return FlowerToolPreview{}, ErrFlowerToolPreviewNotFound
			}
			return preview, nil
		}
		if req.Offset < 0 {
			return preview, ErrFlowerToolPreviewNotFound
		}
		if result.OutputRef == "" {
			if req.Offset != 0 {
				return preview, ErrFlowerToolPreviewNotFound
			}
			preview.Rows = []fltools.StructuredActivityRow{{Content: toolHeadTailPreview(result.Content, modelToolPreviewBytes), Format: "text", Truncated: len(result.Content) > modelToolPreviewBytes}}
			return preview, nil
		}
		ref, err := fltools.ParseOutputReference(result.OutputRef)
		if err != nil || ref.ThreadID.String() != req.ThreadID {
			return preview, ErrFlowerToolPreviewNotFound
		}
		output, ok := s.threadRuntime.(flruntime.ThreadOutputService)
		if !ok {
			return preview, ErrFlowerToolPreviewNotFound
		}
		page, err := output.ReadToolOutput(ctx, flruntime.ToolOutputReadInput{ThreadID: ref.ThreadID, Ref: result.OutputRef, Offset: req.Offset, MaxBytes: modelToolPreviewBytes})
		if err != nil {
			return preview, err
		}
		preview.Output, preview.HasMore = &page, page.HasMore
		return preview, nil
	}
	if req.Offset != 0 || !(isThreadQueryTool(displayName) || result.ToolName == "threads.aggregate") {
		return FlowerToolPreview{}, ErrFlowerToolPreviewNotFound
	}
	preview, err := threadToolPreview(result)
	if err == nil && result.ToolName == "content_read" {
		if command := s.savedReadCommand(ctx, reader, req.ThreadID, result.Arguments); command != "" {
			preview.Inputs, _ = boundedThreadPreviewRows([]fltools.StructuredActivityRow{{
				Title: "source_command", Content: command, Format: fltools.StructuredActivityRowFormatText,
			}}, 1)
		}
	}
	return preview, err
}

// The saved page stands on its own. Resolve only the originating command in
// this authorized thread, without rereading output or following foreign refs.
func (s *Service) savedReadCommand(ctx context.Context, reader flruntime.ThreadToolResultReader, threadID, arguments string) string {
	var input threadquery.ContentRange
	if json.Unmarshal([]byte(arguments), &input) != nil {
		return ""
	}
	ref, err := fltools.ParseOutputReference(input.Source)
	if err != nil || ref.Kind != "host_work" || ref.ThreadID.String() != threadID {
		return ""
	}
	work, ok := s.threadRuntime.(flruntime.ThreadHostWorkService)
	if !ok {
		return ""
	}
	jobs, err := work.ListHostWork(ctx, ref.ThreadID)
	if err != nil {
		return ""
	}
	for _, job := range jobs {
		if job.WorkID != ref.ID || !job.StreamingOutput || toolnames.Historical(job.ToolName) != toolnames.CommandRun {
			continue
		}
		origin, found, err := reader.LookupToolResult(ctx, flruntime.LookupToolResultInput{
			ThreadID: ref.ThreadID, TurnID: job.TurnID, RunID: job.RunID, ToolCallID: job.ToolCallID,
		})
		if err != nil || !found || origin.ToolName != job.ToolName {
			return ""
		}
		var args struct {
			Command string `json:"command"`
		}
		if json.Unmarshal([]byte(origin.Arguments), &args) == nil {
			return strings.TrimSpace(args.Command)
		}
	}
	return ""
}

func (s *Service) terminalPreviewRetention(ctx context.Context, req FlowerToolPreviewRequest, ref fltools.OutputReference, initial *flruntime.ToolOutputRetention) (*flruntime.ToolOutputRetention, error) {
	work, ok := s.threadRuntime.(flruntime.ThreadHostWorkService)
	if !ok {
		return initial, nil
	}
	jobs, err := work.ListHostWork(ctx, ref.ThreadID)
	if err != nil {
		return nil, err
	}
	for _, job := range jobs {
		if job.WorkID != ref.ID {
			continue
		}
		if job.TurnID.String() != req.TurnID || job.RunID.String() != req.RunID || job.ToolCallID != req.ToolCallID {
			return nil, ErrFlowerToolPreviewNotFound
		}
		if len(job.Result) == 0 {
			break
		}
		var settled commandProcessSnapshot
		if json.Unmarshal(job.Result, &settled) != nil || settled.ProcessID != ref.ID || settled.RunID != req.RunID || settled.TurnID != req.TurnID || settled.ToolID != req.ToolCallID {
			return nil, ErrFlowerToolPreviewNotFound
		}
		return settled.Retention, nil
	}
	return initial, nil
}

func threadToolPreview(result flruntime.ThreadToolResult) (FlowerToolPreview, error) {
	preview := FlowerToolPreview{ToolName: result.ToolName, Inputs: []fltools.StructuredActivityRow{}, Rows: []fltools.StructuredActivityRow{}}
	// Select the renderer without changing the returned canonical identity.
	result.ToolName = toolnames.Historical(result.ToolName)
	row := func(title, content string) fltools.StructuredActivityRow {
		return fltools.StructuredActivityRow{Title: title, Content: content, Format: "text"}
	}
	var envelope struct {
		Status string          `json:"status"`
		Data   json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal([]byte(result.Content), &envelope); err != nil || envelope.Status != "success" || result.Status != "success" {
		return preview, ErrFlowerToolPreviewNotFound
	}
	switch result.ToolName {
	case "thread_query", "threads.aggregate":
		var input threadquery.AggregateInput
		input.Sort.Descending = result.ToolName == "thread_query"
		if err := json.Unmarshal([]byte(result.Arguments), &input); err != nil {
			return preview, ErrFlowerToolPreviewNotFound
		}
		// Flat browsing arguments belong to the current tool. Nested filters are
		// decoded only for displaying immutable results of released tool versions.
		var fields map[string]json.RawMessage
		if err := json.Unmarshal([]byte(result.Arguments), &fields); err != nil {
			return preview, ErrFlowerToolPreviewNotFound
		}
		// An object-only saved call is shared by old and current contracts. Do not
		// invent which default ordering produced its immutable result.
		ambiguousOrder := result.ToolName == "thread_query" && fields["object"] != nil && fields["thread_id"] == nil && fields["title"] == nil && fields["filter"] == nil && fields["sort"] == nil
		if result.ToolName == "thread_query" && !ambiguousOrder && fields["filter"] == nil && fields["sort"] == nil {
			var browse threadBrowseInput
			if err := json.Unmarshal([]byte(result.Arguments), &browse); err != nil {
				return preview, ErrFlowerToolPreviewNotFound
			}
			if input.Object == "" {
				input.Object = threadquery.Threads
			}
			input.Filter.Title.Contains = browse.Title
			if browse.ThreadID != "" {
				input.Filter.ThreadIDs = []identity.ThreadID{browse.ThreadID}
			}
			input.Sort = threadquery.Sort{Key: "time"}
			if input.Object == threadquery.Threads {
				input.Sort = threadquery.Sort{Key: "updated", Descending: true}
			}
			if input.Object == threadquery.Messages {
				input.Sort.Key = "order"
			}
		}
		for _, match := range []struct {
			name  string
			value threadquery.TextMatch
		}{{"query", input.Filter.Text}, {"title", input.Filter.Title}, {"arguments", input.Filter.Arguments}, {"result", input.Filter.Result}} {
			values := []string{}
			if match.value.Contains != "" {
				values = append(values, match.value.Contains)
			}
			if match.value.Phrase != "" {
				values = append(values, "\""+match.value.Phrase+"\"")
			}
			if len(match.value.Keywords) > 0 {
				separator := " ∧ "
				if match.value.AnyKeyword {
					separator = " ∨ "
				}
				values = append(values, strings.Join(match.value.Keywords, separator))
			}
			if len(values) > 0 {
				preview.Inputs = append(preview.Inputs, row(match.name, strings.Join(values, " · ")))
			}
		}
		preview.Inputs = append(preview.Inputs, row("object", string(input.Object)))
		limit := input.Limit
		if limit == 0 {
			limit = 50
		}
		preview.Inputs = append(preview.Inputs, row("limit", strconv.Itoa(limit)))
		sortKey := input.Sort.Key
		if sortKey == "" {
			sortKey = "key"
			if result.ToolName == "thread_query" {
				keys := historicalThreadQuerySortKeys(input.Object)
				if len(keys) == 0 {
					return preview, ErrFlowerToolPreviewNotFound
				}
				sortKey = keys[0]
			}
		}
		direction := " ↑"
		if input.Sort.Descending {
			direction = " ↓"
		}
		if !ambiguousOrder {
			preview.Inputs = append(preview.Inputs, row("sort", sortKey+direction))
		}
		scope := "all"
		if len(input.Filter.ThreadIDs) > 0 {
			scope = strconv.Itoa(len(input.Filter.ThreadIDs))
		} else if len(input.Filter.ParentThreadIDs) > 0 || len(input.Filter.TurnIDs) > 0 || len(input.Filter.RunIDs) > 0 {
			scope = ""
		}
		if scope != "" {
			preview.Inputs = append(preview.Inputs, row("scope", scope))
		}
		for _, filter := range []struct {
			name   string
			values []string
		}{{"roles", input.Filter.Roles}, {"tool_names", input.Filter.ToolNames}, {"statuses", input.Filter.Statuses}, {"tool_kinds", input.Filter.ToolKinds}, {"activities", input.Filter.Activities}, {"outcomes", input.Filter.Outcomes}} {
			if len(filter.values) > 0 {
				preview.Inputs = append(preview.Inputs, row(filter.name, strings.Join(filter.values, ", ")))
			}
		}
		for _, span := range []struct {
			name  string
			value threadquery.TimeRange
		}{{"time", input.Filter.Time}, {"created", input.Filter.Created}, {"updated", input.Filter.Updated}, {"completed", input.Filter.Completed}} {
			if !span.value.From.IsZero() {
				preview.Inputs = append(preview.Inputs, row(span.name+".from", span.value.From.UTC().Format(time.RFC3339)))
			}
			if !span.value.To.IsZero() {
				preview.Inputs = append(preview.Inputs, row(span.name+".to", span.value.To.UTC().Format(time.RFC3339)))
			}
		}
		if input.GroupBy != "" {
			preview.Inputs = append(preview.Inputs, row("group_by", input.GroupBy))
		}
		if result.ToolName == "thread_query" {
			var page threadquery.Page
			if err := json.Unmarshal(envelope.Data, &page); err != nil {
				return preview, ErrFlowerToolPreviewNotFound
			}
			preview.Total = &page.Total
			preview.HasMore = page.NextCursor != ""
			for _, record := range page.Records {
				preview.Rows = append(preview.Rows, threadRecordPreviewRow(record))
			}
		} else {
			var page threadquery.AggregatePage
			if err := json.Unmarshal(envelope.Data, &page); err != nil {
				return preview, ErrFlowerToolPreviewNotFound
			}
			preview.Total = &page.Total
			preview.HasMore = page.NextCursor != ""
			for _, group := range page.Groups {
				title := group.Key
				if input.GroupBy == "thread" {
					title = ""
				}
				preview.Rows = append(preview.Rows, fltools.StructuredActivityRow{Title: title, Content: strconv.Itoa(group.Count), Format: "text"})
			}
		}
	case "content_read":
		var page threadquery.ContentPage
		if err := json.Unmarshal(envelope.Data, &page); err != nil {
			return preview, ErrFlowerToolPreviewNotFound
		}
		// One read is already a bounded page. Let the disclosure expand the
		// full page instead of clipping it again to a search-result snippet.
		preview.HasMore = page.NextRead != nil
		preview.Rows = append(preview.Rows, row("", page.Text))
		if len(page.Text) <= contentReadPageBytes {
			return preview, nil
		}
	case "thread_read":
		var page threadquery.ReadPage
		if err := json.Unmarshal(envelope.Data, &page); err != nil {
			return preview, ErrFlowerToolPreviewNotFound
		}
		preview.HasMore = page.NextCursor != ""
		if page.Record.Object != "" {
			preview.Inputs = append(preview.Inputs, row("object", string(page.Record.Object)))
		}
		if page.Record.Role != "" {
			preview.Inputs = append(preview.Inputs, row("roles", page.Record.Role))
		}
		if page.Record.ToolName != "" {
			preview.Inputs = append(preview.Inputs, row("tool_names", page.Record.ToolName))
		}
		title := page.Record.Title
		if title == "" {
			title = page.Record.ToolName
		}
		if title != "" {
			preview.Inputs = append(preview.Inputs, row("name", title))
		}
		// Show readable content only; references, context, presentation and opaque
		// identifiers are not useful content previews. Preserve chunk whitespace.
		field := ""
		end := -1
		for _, chunk := range page.Chunks {
			if chunk.Field != "body" && chunk.Field != "title" && chunk.Field != "arguments" && chunk.Field != "result" {
				continue
			}
			if chunk.Field == field && chunk.Offset == end && len(preview.Rows) > 0 {
				preview.Rows[len(preview.Rows)-1].Content += chunk.Text
			} else {
				preview.Rows = append(preview.Rows, row(chunk.Field, chunk.Text))
			}
			field = chunk.Field
			end = chunk.Offset + len(chunk.Text)
		}
		readable := []fltools.StructuredActivityRow{}
		for _, chunk := range preview.Rows {
			if chunk.Title == "arguments" || chunk.Title == "result" {
				readable = append(readable, threadToolContentRows(page.Record.ToolName, chunk.Title, chunk.Content)...)
			} else {
				readable = append(readable, chunk)
			}
		}
		preview.ContentUnavailable = len(page.Chunks) > 0 && len(readable) == 0
		preview.Rows = readable
	default:
		return preview, ErrFlowerToolPreviewNotFound
	}
	preview.Inputs, _ = boundedThreadPreviewRows(preview.Inputs, 24)
	var clipped bool
	preview.Rows, clipped = boundedThreadPreviewRows(preview.Rows, threadPreviewRowLimit)
	preview.HasMore = preview.HasMore || clipped
	return preview, nil
}

func threadRecordPreviewRow(record threadquery.Record) fltools.StructuredActivityRow {
	meta := []string{}
	for _, value := range []string{record.Role, record.Status} {
		if value != "" {
			meta = append(meta, value)
		}
	}
	if !record.Time.IsZero() {
		meta = append(meta, record.Time.UTC().Format(time.RFC3339))
	}
	return fltools.StructuredActivityRow{Title: firstNonEmptyString(record.Title, record.ToolName), Meta: strings.Join(meta, " · "), Content: record.Snippet, Format: "text"}
}

func boundedThreadPreviewRows(rows []fltools.StructuredActivityRow, limit int) ([]fltools.StructuredActivityRow, bool) {
	clipped := len(rows) > limit
	if clipped {
		rows = rows[:limit]
	}
	for i := range rows {
		for _, field := range []struct {
			value *string
			limit int
		}{{&rows[i].Title, 160}, {&rows[i].Meta, 240}, {&rows[i].Content, 1200}} {
			runes := []rune(*field.value)
			if len(runes) > field.limit {
				*field.value = string(runes[:field.limit-1]) + "…"
				rows[i].Truncated = true
				clipped = true
			}
		}
	}
	return rows, clipped
}

// Reuse the tool presentation allowlist when a read targets a tool call. Raw
// argument/result envelopes and unrelated metadata never become a JSON dump.
func threadToolContentRows(toolName, field, content string) []fltools.StructuredActivityRow {
	var data map[string]any
	if json.Unmarshal([]byte(content), &data) != nil {
		return nil
	}
	var rows []fltools.StructuredActivityRow
	if field == "arguments" {
		spec, ok := aitools.PresentationSpec(toolName)
		if ok {
			rows = structuredToolInputs(toolName, data, spec)
		}
		if len(rows) == 0 {
			for _, key := range []string{"description", "command", "query"} {
				if text, ok := data[key].(string); ok && text != "" {
					rows = append(rows, toolDetailRow(field, "", text, fltools.StructuredActivityRowFormatText, "", false))
					break
				}
			}
		}
	} else {
		payload, ok := data["data"].(map[string]any)
		if !ok {
			return nil
		}
		rows = structuredToolResults(toolName, payload, nil)
		if len(rows) == 0 {
			for _, key := range []string{"output", "content", "text", "summary"} {
				if text, ok := payload[key].(string); ok && text != "" {
					rows = append(rows, toolDetailRow(field, "", text, fltools.StructuredActivityRowFormatText, "", false))
					break
				}
			}
		}
	}
	for i := range rows {
		rows[i].Title = field
		rows[i].Format = fltools.StructuredActivityRowFormatText
	}
	return rows
}

// Retain ordering labels for displaying immutable released tool results.
func historicalThreadQuerySortKeys(object threadquery.Object) []string {
	switch object {
	case threadquery.Threads:
		return []string{"created"}
	case threadquery.Messages, threadquery.ToolCalls:
		return []string{"time"}
	default:
		return nil
	}
}
