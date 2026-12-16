package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

// Thread tools browse one authorized conversation at a time. The product tool
// contract deliberately does not expose the engine's general query language.
type threadBrowseInput struct {
	Object   threadquery.Object `json:"object,omitempty"`
	ThreadID identity.ThreadID  `json:"thread_id,omitempty"`
	Title    string             `json:"title,omitempty"`
	Limit    int                `json:"limit,omitempty"`
	Cursor   string             `json:"cursor,omitempty"`
}

type projectQueryThreadKey struct{}

func builtInThreadQueryToolDefinitions() []ToolDef {
	str := map[string]any{"type": "string"}
	add := func(name, description string, properties map[string]any, required []string) ToolDef {
		properties["description"] = map[string]any{"type": "string", "minLength": 1, "maxLength": 160, "description": "User-facing intent in the user's language; omit IDs and private excerpts."}
		schema := map[string]any{"type": "object", "properties": properties, "additionalProperties": false, "required": required}
		return ToolDef{Name: name, Description: description, InputSchema: toolSchemaRaw(schema), Visibility: ToolVisibilitySharedReadonly, Capabilities: []ToolCapabilityClass{ToolCapabilityReadonlyLocal}, Source: "builtin", Namespace: "builtin.threads", Priority: 100}
	}
	return []ToolDef{
		add("thread_query", "Find a readable conversation, then browse its messages or tool calls by thread_id. Default: threads, most recently updated first. Follow next_cursor with unchanged input. To read a field, pass its read object unchanged to content_read. Excludes reasoning and secrets.", map[string]any{
			"object":    map[string]any{"type": "string", "enum": []string{"threads", "messages", "tool_calls"}, "default": "threads"},
			"thread_id": map[string]any{"type": "string", "minLength": 1, "description": "One conversation to browse. Required for messages or tool_calls."},
			"title":     map[string]any{"type": "string", "description": "Optional literal, case-insensitive title fragment; only for threads."},
			"limit":     map[string]any{"type": "integer", "minimum": 1, "maximum": 200}, "cursor": str,
		}, []string{}),
		add("content_read", "Read saved text if a preview is insufficient. Copy read or next_read unchanged (UTF-8 bytes, end exclusive). Describe the purpose and filename if known.", map[string]any{
			"source":     map[string]any{"type": "string", "minLength": 1, "maxLength": 32768},
			"start_byte": map[string]any{"type": "integer", "minimum": 0, "maximum": 9007199254740991},
			"end_byte":   map[string]any{"type": "integer", "minimum": 0, "maximum": 9007199254740991},
		}, []string{"source", "start_byte", "end_byte"}),
		add("tool_output_search", "Find a case-sensitive UTF-8 literal within one retained output:v1: source. No regex or cross-thread index. Each call scans at most 1 MiB; continue at next_offset with the same ref and literal.", map[string]any{"ref": str, "literal": map[string]any{"type": "string", "minLength": 1, "maxLength": 256}, "offset": map[string]any{"type": "integer", "minimum": 0}, "max_matches": map[string]any{"type": "integer", "minimum": 1, "maximum": 32}}, []string{"ref", "literal"}),
	}
}

func (s *Service) threadQueryScope(ctx context.Context, meta *session.Meta, canvasScope ...string) (threadquery.Scope, error) {
	if err := requireRead(meta); err != nil {
		return threadquery.Scope{}, err
	}
	if strings.TrimSpace(meta.UserPublicID) == "" || strings.TrimSpace(meta.EndpointID) == "" || strings.TrimSpace(meta.NamespacePublicID) == "" {
		return threadquery.Scope{}, errReadPermissionDenied
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return threadquery.Scope{}, errors.New("threads store not ready")
	}
	if side, scoped := sideSessionFromContext(ctx); scoped {
		if !side.matches(meta) {
			return threadquery.Scope{}, errReadPermissionDenied
		}
		if _, err := s.sideThreadAccess(ctx, meta, side.parent, side.child); err != nil {
			return threadquery.Scope{}, err
		}
		return side.queryScope()
	}
	ids, err := db.ReadableThreadIDs(ctx, meta.EndpointID, meta.NamespacePublicID)
	if err != nil {
		return threadquery.Scope{}, err
	}
	canvas := ""
	if len(canvasScope) > 0 {
		canvas = canvasScope[0]
	}
	plugin, pluginScoped := pluginScope(ctx)
	authority, err := json.Marshal([]string{meta.UserPublicID, meta.EndpointID, meta.NamespacePublicID, canvas, plugin.BindingID})
	if err != nil {
		return threadquery.Scope{}, err
	}
	scope := threadquery.Scope{Authority: string(authority)}
	if source, ok := ctx.Value(projectQueryThreadKey{}).(string); ok {
		scope.Authority += ":project-thread:" + source
		for _, id := range ids {
			if id == source {
				scope.ThreadIDs = []identity.ThreadID{identity.ThreadID(source)}
				return scope, nil
			}
		}
		return threadquery.Scope{}, errReadPermissionDenied
	}
	if s.projectThreads != nil {
		visible := make([]string, 0, len(ids))
		for start := 0; start < len(ids); start += 200 {
			batch := ids[start:min(start+200, len(ids))]
			assignments, err := s.projectThreads.ThreadAssignments(ctx, batch)
			if err != nil {
				return threadquery.Scope{}, err
			}
			for _, id := range batch {
				if _, found := assignments[id]; !found {
					visible = append(visible, id)
				}
			}
		}
		ids = visible
	}
	for _, id := range ids {
		if s.pluginFlower != nil || pluginScoped {
			binding, conversation, e := s.pluginThreadOwner(ctx, id)
			if e == nil {
				if !pluginScoped || binding.ID != plugin.BindingID || binding.Owner != plugin.Owner || binding.Owner.User != meta.UserPublicID || binding.Owner.Environment != meta.EndpointID || binding.Lifecycle == "deleting" || binding.Lifecycle == "deleted" || conversation.Lifecycle == "deleting" || conversation.Lifecycle == "deleted" {
					continue
				}
			} else if !errors.Is(e, pluginflower.ErrUnavailable) {
				return threadquery.Scope{}, e
			} else if pluginScoped {
				continue
			}
		}
		if s.automation != nil {
			owner, b, lookupErr := s.automation.AnyThread(ctx, id)
			if lookupErr == nil {
				expected, _ := automationOwnerForContext(ctx, meta)
				if owner != expected || b.RunID != "" {
					continue
				}
			}
			if lookupErr != nil && !errors.Is(lookupErr, automation.ErrNotFound) {
				return threadquery.Scope{}, lookupErr
			}
		}
		canvasID, err := s.tessivenThreadCanvas(ctx, id)
		if err != nil {
			return threadquery.Scope{}, err
		}
		if canvasID != canvas {
			continue
		}
		scope.ThreadIDs = append(scope.ThreadIDs, identity.ThreadID(id))
	}
	return scope, nil
}

func (s *Service) execThreadQueryTool(ctx context.Context, meta *session.Meta, name string, args map[string]any, canvasScope ...string) (any, error) {
	scope, err := s.threadQueryScope(ctx, meta, canvasScope...)
	if err != nil {
		return nil, err
	}
	reader, queryAvailable := s.threadRuntime.(flruntime.ThreadQueryReader)
	decode := func(out any) error {
		queryArgs := cloneAnyMap(args)
		delete(queryArgs, "description")
		raw, err := json.Marshal(queryArgs)
		if err != nil {
			return err
		}
		d := json.NewDecoder(bytes.NewReader(raw))
		d.DisallowUnknownFields()
		if err := d.Decode(out); err != nil {
			return threadQueryArgumentsError{cause: err}
		}
		return nil
	}
	switch name {
	case "thread_query":
		if !queryAvailable {
			return nil, errors.New("thread query is unavailable")
		}
		var browse threadBrowseInput
		if err := decode(&browse); err != nil {
			return nil, err
		}
		if browse.Object == "" {
			browse.Object = threadquery.Threads
		}
		input := threadquery.QueryInput{Object: browse.Object, Limit: browse.Limit, Cursor: browse.Cursor}
		if browse.ThreadID != "" {
			input.Filter.ThreadIDs = []identity.ThreadID{browse.ThreadID}
		}
		switch browse.Object {
		case threadquery.Threads:
			input.Filter.Title = threadquery.TextMatch{Contains: browse.Title}
			input.Sort = threadquery.Sort{Key: "updated", Descending: true}
		case threadquery.Messages, threadquery.ToolCalls:
			input.IncludeContent = true
			if strings.TrimSpace(browse.ThreadID.String()) == "" || browse.Title != "" {
				return nil, threadQueryArgumentsError{cause: threadquery.ErrInvalidQuery, message: "messages and tool_calls require one thread_id; title is only supported when listing threads"}
			}
			input.Sort.Key = "time"
			if browse.Object == threadquery.Messages {
				input.Sort.Key = "order"
			}
		default:
			return nil, threadQueryArgumentsError{cause: threadquery.ErrInvalidQuery, message: "object must be threads, messages, or tool_calls"}
		}
		page, err := reader.Query(ctx, scope, input)
		return page, threadQueryToolError(err)
	case "content_read":
		var in threadquery.ContentRange
		if err := decode(&in); err != nil {
			return nil, err
		}
		if args["start_byte"] == nil || args["end_byte"] == nil || in.Source == "" || len(in.Source) > 32768 || in.StartByte < 0 || in.EndByte < in.StartByte || in.EndByte > 1<<53-1 {
			return nil, threadQueryArgumentsError{cause: threadquery.ErrInvalidQuery}
		}
		if strings.HasPrefix(in.Source, "output:v1:") {
			return s.readOutputRange(ctx, scope, in)
		}
		r, ok := s.threadRuntime.(flruntime.ThreadQueryContentReader)
		if !ok {
			return nil, errors.New("saved content reader unavailable")
		}
		page, err := r.ReadQueryContent(ctx, scope, in)
		return page, threadQueryToolError(err)
	case "thread_read":
		if strings.HasPrefix(anyToString(args["ref"]), "output:v1:") {
			var input retainedOutputReadInput
			if err := decode(&input); err != nil {
				return nil, err
			}
			return s.readRetainedToolOutput(ctx, scope, input, false)
		}
		if !queryAvailable {
			return nil, errors.New("thread query is unavailable")
		}
		var input threadquery.ReadInput
		if err := decode(&input); err != nil {
			return nil, err
		}
		page, err := reader.Read(ctx, scope, input)
		return page, threadQueryToolError(err)

	case "tool_output_search":
		var input retainedOutputReadInput
		if err := decode(&input); err != nil {
			return nil, err
		}
		return s.readRetainedToolOutput(ctx, scope, input, true)
	default:
		return nil, errors.New("unknown thread query tool")
	}
}

type threadQueryArgumentsError struct {
	cause   error
	message string
	details map[string]any
}

func (e threadQueryArgumentsError) Error() string {
	if e.message != "" {
		return e.message
	}
	return e.cause.Error()
}

func (e threadQueryArgumentsError) Unwrap() error { return e.cause }

func (e threadQueryArgumentsError) InvalidArgumentsCode() string {
	return "invalid_arguments.threads"
}

func (e threadQueryArgumentsError) InvalidArgumentsMeta() map[string]any {
	return cloneAnyMap(e.details)
}

func threadQueryToolError(err error) error {
	if errors.Is(err, threadquery.ErrThreadQueryIndexNotReady) {
		return threadQueryIndexNotReadyFailure{cause: err}
	}
	if errors.Is(err, threadquery.ErrInvalidQuery) {
		return threadQueryArgumentsError{cause: err}
	}
	return err
}

type threadQueryIndexNotReadyFailure struct{ cause error }

func (failure threadQueryIndexNotReadyFailure) Error() string {
	return "conversation search index is not ready"
}

func (failure threadQueryIndexNotReadyFailure) Unwrap() error { return failure.cause }

func (threadQueryIndexNotReadyFailure) ThreadQueryIndexNotReady() bool { return true }

func isThreadQueryTool(name string) bool {
	switch name {
	case "thread_query", "content_read", "thread_read", "tool_output_search":
		return true
	}
	return false
}
