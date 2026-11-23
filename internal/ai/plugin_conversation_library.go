package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

type libraryReadInput struct {
	Binding string `json:"binding_id"`
	Thread  string `json:"thread_id,omitempty"`
	Query   string `json:"query,omitempty"`
	Cursor  string `json:"cursor,omitempty"`
	Ref     string `json:"ref,omitempty"`
	After   string `json:"after,omitempty"`
	Index   int    `json:"index,omitempty"`
	Limit   int    `json:"limit,omitempty"`
}

type libraryThread struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}
type libraryMessage struct {
	ID          string                    `json:"id"`
	Order       uint64                    `json:"order"`
	Role        string                    `json:"role"`
	ToolStatus  string                    `json:"tool_status,omitempty"`
	TurnID      identity.TurnID           `json:"turn_id,omitempty"`
	Preview     string                    `json:"preview"`
	Live        bool                      `json:"live,omitempty"`
	HasMoreText bool                      `json:"has_more_text,omitempty"`
	Attachments []publicMessageAttachment `json:"attachments,omitempty"`
}
type publicMessageAttachment struct {
	Name      string `json:"name"`
	MediaType string `json:"media_type"`
	Size      int64  `json:"size"`
}
type libraryPage[T any] struct {
	Items []T    `json:"items"`
	Next  string `json:"next_cursor,omitempty"`
}
type libraryBody struct {
	Text string `json:"text"`
	Next string `json:"next_cursor,omitempty"`
}

// A development library is the current binding's history. Selected native
// conversations keep their existing picker identity and independent authority.
func (s *Service) developmentLibrary(ctx context.Context, meta *session.Meta, source capability.ExecutionBinding) (bool, error) {
	s.mu.Lock()
	h, ok := s.pluginFlowerHost.(interface {
		DevelopmentLibrary(context.Context, *session.Meta, capability.ExecutionBinding) (bool, error)
	})
	s.mu.Unlock()
	if !ok {
		return false, nil
	}
	return h.DevelopmentLibrary(ctx, meta, source)
}

func (s *Service) scopedLibrary(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, in libraryReadInput, development bool) (threadquery.Scope, error) {
	if !development {
		return s.pluginLibraryScope(ctx, meta, owner, in)
	}
	if meta == nil || !meta.CanRead || meta.UserPublicID != owner.User || meta.EndpointID != owner.Environment || meta.NamespacePublicID == "" || s.temporaryParent != nil {
		return threadquery.Scope{}, pluginflower.ErrUnavailable
	}
	conversations, err := s.pluginFlower.Conversations(ctx, owner, in.Binding)
	if err != nil {
		return threadquery.Scope{}, err
	}
	scope := threadquery.Scope{Authority: pluginFlowerRequestKey(in.Binding, meta.NamespacePublicID, "development-library", in.Thread)}
	for _, c := range conversations {
		if c.ThreadID == "" || c.Lifecycle != "active" || in.Thread != "" && c.ThreadID != in.Thread {
			continue
		}
		var creation pluginConversationPreferences
		if err := decodePluginFlowerJSON(c.Creation, &creation); err != nil {
			return threadquery.Scope{}, err
		}
		if !creation.HostAgent {
			continue
		}
		row, err := s.threadsDB.GetThreadSettings(ctx, owner.Environment, c.ThreadID)
		if err != nil {
			return threadquery.Scope{}, err
		}
		if row != nil && row.NamespacePublicID == meta.NamespacePublicID {
			scope.ThreadIDs = append(scope.ThreadIDs, identity.ThreadID(c.ThreadID))
		}
	}
	if in.Thread != "" && len(scope.ThreadIDs) != 1 {
		return threadquery.Scope{}, pluginflower.ErrUnavailable
	}
	return scope, nil
}

// Ordinary roots have the same product membership as the native sidebar. A
// plugin authorization never adds that caller to ordinary execution or observations.
func (s *Service) pluginLibraryScope(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, in libraryReadInput) (threadquery.Scope, error) {
	empty := threadquery.Scope{}
	if meta == nil || !meta.CanRead || meta.UserPublicID == "" || meta.UserPublicID != owner.User || meta.EndpointID == "" || meta.EndpointID != owner.Environment || meta.NamespacePublicID == "" || in.Binding == "" || owner.Installation == "" || s.threadsDB == nil || s.temporaryParent != nil {
		return empty, pluginflower.ErrUnavailable
	}
	authority, err := json.Marshal([]string{"plugin-library", owner.User, owner.Environment, meta.NamespacePublicID, owner.Installation, in.Binding, in.Thread})
	if err != nil {
		return empty, err
	}
	scope := threadquery.Scope{Authority: string(authority)}
	if in.Thread != "" {
		row, err := s.threadsDB.GetThreadSettings(ctx, owner.Environment, in.Thread)
		if err != nil {
			return empty, err
		}
		if row == nil || row.NamespacePublicID != meta.NamespacePublicID || row.ParentThreadID != "" {
			return empty, pluginflower.ErrUnavailable
		}
		visible, err := s.ordinaryThreadSettings(ctx, []threadstore.ThreadSettings{*row})
		if err != nil {
			return empty, err
		}
		if len(visible) != 1 {
			return empty, pluginflower.ErrUnavailable
		}
		scope.ThreadIDs = []identity.ThreadID{identity.ThreadID(in.Thread)}
		return scope, nil
	}
	var position threadstore.ThreadsCursor
	for {
		rows, next, err := s.threadsDB.ListReadableRootSettings(ctx, owner.Environment, meta.NamespacePublicID, 200, position)
		if err != nil {
			return empty, err
		}
		visible, err := s.ordinaryThreadSettings(ctx, rows)
		if err != nil {
			return empty, err
		}
		for _, row := range visible {
			scope.ThreadIDs = append(scope.ThreadIDs, identity.ThreadID(row.ThreadID))
		}
		if next == "" {
			return scope, nil
		}
		var ok bool
		position, ok = threadstore.DecodeCursor(next)
		if !ok {
			return empty, errors.New("invalid library inventory position")
		}
	}
}

func (s *Service) readPluginLibrary(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, source capability.ExecutionBinding, arguments map[string]any, development bool) (any, error) {
	// This permission is distinct from reading the calling plugin's own history.
	if source.Effect != capability.EffectRead || !slices.Contains(source.Permissions.Granted, "agent.conversation.library.read") {
		return nil, pluginflower.ErrUnavailable
	}
	var in libraryReadInput
	raw, err := json.Marshal(arguments)
	if err != nil {
		return nil, err
	}
	if err = decodePluginFlowerJSON(raw, &in); err != nil {
		return nil, pluginflower.ErrInvalid
	}
	if in.Limit < 0 || in.Limit > 100 {
		return nil, pluginflower.ErrInvalid
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadQueryReader)
	if !ok {
		return nil, pluginflower.ErrUnavailable
	}
	scope, err := s.scopedLibrary(ctx, meta, owner, in, development)
	if err != nil {
		return nil, err
	}
	var result any
	switch source.TargetMethod {
	case "agent.conversation.library.attachment":
		if !development {
			ctx = context.WithValue(ctx, pluginConversationScopeKey{}, pluginConversationScope{Owner: owner, BindingID: in.Binding, SharedThread: in.Thread})
		}
		result, err = s.pluginAttachment(ctx, meta, scope, in, in.Index, source)
	case "agent.conversation.library.get":
		if in.Thread == "" {
			return nil, pluginflower.ErrInvalid
		}
		page, e := reader.Query(ctx, scope, threadquery.QueryInput{Object: threadquery.Threads, Limit: 1})
		if e != nil {
			return nil, e
		}
		if len(page.Records) != 1 || page.Records[0].ThreadID.String() != in.Thread {
			return nil, pluginflower.ErrUnavailable
		}
		result = libraryThread{ID: in.Thread, Title: page.Records[0].Title}
	case "agent.conversation.library.window":
		if in.Thread == "" {
			return nil, pluginflower.ErrInvalid
		}
		result, err = s.pluginPublicWindow(ctx, scope, in)
	case "agent.conversation.library.list":
		if in.Thread != "" {
			return nil, pluginflower.ErrInvalid
		}
		page, err := reader.Query(ctx, scope, threadquery.QueryInput{Object: threadquery.Threads, Filter: threadquery.Filter{Title: threadquery.TextMatch{Contains: in.Query}}, Sort: threadquery.Sort{Key: "updated", Descending: true}, Cursor: in.Cursor, Limit: in.Limit})
		if err != nil {
			return nil, err
		}
		out := libraryPage[libraryThread]{Items: make([]libraryThread, 0, len(page.Records)), Next: page.NextCursor}
		for _, record := range page.Records {
			out.Items = append(out.Items, libraryThread{ID: record.ThreadID.String(), Title: record.Title})
		}
		result = out
	case "agent.conversation.library.messages":
		if in.Thread == "" {
			return nil, pluginflower.ErrInvalid
		}
		result, err = s.pluginPublicMessages(ctx, scope, in)
	case "agent.conversation.library.body":
		if in.Thread == "" || in.Ref == "" {
			return nil, pluginflower.ErrInvalid
		}
		result, err = s.pluginPublicBody(ctx, scope, in)
	default:
		return nil, ErrPluginFlowerProtocol
	}
	if err != nil {
		return nil, err
	}
	if err := s.validatePluginFlowerResult(ctx, meta, owner, in.Binding, source); err != nil {
		return nil, err
	}
	if in.Thread != "" {
		if _, err := s.scopedLibrary(ctx, meta, owner, in, development); err != nil {
			return nil, err
		}
	}
	return result, nil
}
