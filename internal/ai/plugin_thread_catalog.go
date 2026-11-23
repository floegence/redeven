package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

type optionalPluginLibrary interface {
	AllowsLibraryRead(context.Context, *session.Meta, capability.ExecutionBinding) (bool, error)
}
type pluginThreadLocator struct {
	libraryThread
	Origin string `json:"origin"`
}

func (s *Service) pluginThreadCatalog(ctx context.Context, meta *session.Meta, binding string, owner pluginflower.Owner, src capability.ExecutionBinding, args map[string]any) (any, error) {
	var in struct {
		Binding string `json:"binding_id"`
		ID      string `json:"id,omitempty"`
		Agent   string `json:"agent,omitempty"`
		Query   string `json:"query,omitempty"`
		Cursor  string `json:"cursor,omitempty"`
		Limit   int    `json:"limit,omitempty"`
	}
	raw, err := json.Marshal(args)
	if err != nil {
		return nil, err
	}
	if err = decodePluginFlowerJSON(raw, &in); err != nil {
		return nil, err
	}
	if in.Limit < 0 || in.Limit > 100 || in.Binding != binding {
		return nil, pluginflower.ErrInvalid
	}
	b, err := s.pluginFlower.Get(ctx, owner, binding)
	if err != nil {
		return nil, err
	}
	profile, err := pluginflower.DecodeProfile(b.Profile)
	if err != nil {
		return nil, err
	}
	g, err := pluginflower.DecodeGrants(b.Grants, profile)
	if err != nil {
		return nil, err
	}
	readAll := false
	development, err := s.developmentLibrary(ctx, meta, src)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	host, ok := s.pluginFlowerHost.(optionalPluginLibrary)
	s.mu.Unlock()
	if ok && in.Agent != "binding" && s.temporaryParent == nil {
		readAll, err = host.AllowsLibraryRead(ctx, meta, src)
		if err != nil {
			return nil, err
		}
	}
	byID := map[identity.ThreadID]pluginThreadLocator{}
	add := func(canonical, id, origin string) {
		if in.ID != "" && id != in.ID {
			return
		}
		byID[identity.ThreadID(canonical)] = pluginThreadLocator{libraryThread: libraryThread{ID: id}, Origin: origin}
	}
	if in.Agent != "host" || s.temporaryParent != nil {
		own, err := s.pluginFlower.Conversations(ctx, owner, binding)
		if err != nil {
			return nil, err
		}
		for _, c := range own {
			if c.ThreadID == "" || c.Lifecycle != "active" {
				continue
			}
			if development && s.temporaryParent == nil {
				var creation pluginConversationPreferences
				if err := decodePluginFlowerJSON(c.Creation, &creation); err != nil {
					return nil, err
				}
				if creation.HostAgent {
					continue
				}
			}
			settings, err := s.threadsDB.GetThreadSettings(ctx, owner.Environment, c.ThreadID)
			if err != nil {
				return nil, err
			}
			if settings == nil || settings.NamespacePublicID != meta.NamespacePublicID {
				continue
			}
			if s.temporaryParent != nil && in.Agent != "" {
				var prefs pluginConversationPreferences
				if err := decodePluginFlowerJSON(c.Creation, &prefs); err != nil {
					return nil, err
				}
				if (in.Agent == "host") != prefs.HostAgent {
					continue
				}
			}
			add(c.ThreadID, c.ID, "binding")
		}
	}
	if s.temporaryParent == nil && in.Agent != "binding" {
		for _, v := range g.SelectedThreads {
			if in.ID != "" && v.ID != in.ID || v.Namespace != meta.NamespacePublicID || v.Fingerprint != b.Fingerprint {
				continue
			}
			_, e := s.pluginLibraryScope(ctx, meta, owner, libraryReadInput{Binding: binding, Thread: v.Thread})
			if errors.Is(e, pluginflower.ErrUnavailable) {
				continue
			}
			if e != nil {
				return nil, e
			}
			add(v.Thread, v.ID, "selected")
		}
		if readAll && (in.ID == "" || len(byID) == 0) {
			ord, e := s.scopedLibrary(ctx, meta, owner, libraryReadInput{Binding: binding, Thread: in.ID}, development)
			if e != nil {
				return nil, e
			}
			for _, id := range ord.ThreadIDs {
				add(id.String(), id.String(), "host")
			}
		}
	}
	if src.TargetMethod == "agent.conversation.locate" && (in.ID == "" || len(byID) != 1) {
		return nil, pluginflower.ErrUnavailable
	}
	authority, _ := json.Marshal([]string{"thread-catalog", owner.User, owner.Environment, meta.NamespacePublicID, owner.Installation, binding, in.Agent, in.ID, src.ActiveFingerprint})
	scope := threadquery.Scope{Authority: string(authority)}
	for id := range byID {
		scope.ThreadIDs = append(scope.ThreadIDs, id)
	}
	slices.Sort(scope.ThreadIDs)
	r, ok := s.threadRuntime.(flruntime.ThreadQueryReader)
	if !ok {
		return nil, pluginflower.ErrUnavailable
	}
	page, e := r.Query(ctx, scope, threadquery.QueryInput{Object: threadquery.Threads, Filter: threadquery.Filter{Title: threadquery.TextMatch{Contains: in.Query}}, Limit: in.Limit, Cursor: in.Cursor, Sort: threadquery.Sort{Key: "updated", Descending: true}})
	if e != nil {
		return nil, e
	}
	out := libraryPage[libraryThread]{Items: []libraryThread{}, Next: page.NextCursor}
	var located pluginThreadLocator
	for _, row := range page.Records {
		located, ok = byID[row.ThreadID]
		if !ok {
			return nil, pluginflower.ErrUnavailable
		}
		located.Title = row.Title
		out.Items = append(out.Items, located.libraryThread)
	}
	current, e := s.pluginFlower.Get(ctx, owner, binding)
	if e != nil {
		return nil, e
	}
	if current.Revision != b.Revision {
		return nil, pluginflower.ErrConflict
	}
	if readAll {
		allowed, err := host.AllowsLibraryRead(ctx, meta, src)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, pluginflower.ErrUnavailable
		}
	}
	if err = s.validatePluginFlowerResult(ctx, meta, owner, binding, src); err != nil {
		return nil, err
	}
	if src.TargetMethod == "agent.conversation.locate" {
		if located.ID != in.ID {
			return nil, pluginflower.ErrUnavailable
		}
		return located, nil
	}
	return out, nil
}

func (s *Service) managePluginLibrary(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, binding, thread, title, req string, src capability.ExecutionBinding, development bool) (any, error) {
	create := src.TargetMethod == "agent.conversation.library.create"
	remove := src.TargetMethod == "agent.conversation.library.delete"
	permission := "agent.conversation.library.manage"
	if create {
		permission = "agent.conversation.library.create"
	}
	if !slices.Contains(src.Permissions.Granted, "agent.conversation.library.read") || !slices.Contains(src.Permissions.Granted, permission) || s.temporaryParent != nil {
		return nil, pluginflower.ErrUnavailable
	}
	if create {
		if src.Effect != capability.EffectWrite || !validClientRequestID(req) {
			return nil, pluginflower.ErrInvalid
		}
		key := pluginFlowerRequestKey(binding, meta.NamespacePublicID, "library.create", req)
		if development {
			_, v, err := s.openPluginConversation(ctx, meta, owner, binding, key, title, &pluginConversationPreferences{HostAgent: true})
			if err != nil {
				return nil, err
			}
			return libraryThread{ID: v.ThreadID, Title: v.Title}, nil
		}
		v, e := s.CreateThreadWithOptions(ctx, meta, CreateThreadRequest{ClientRequestID: key, Title: title, PermissionType: "approval_required"})
		if e != nil {
			return nil, e
		}
		return libraryThread{ID: v.ThreadID, Title: v.Title}, nil
	}
	if thread == "" {
		return nil, pluginflower.ErrInvalid
	}
	if _, e := s.scopedLibrary(ctx, meta, owner, libraryReadInput{Binding: binding, Thread: thread}, development); e != nil {
		return nil, e
	}
	if remove {
		if src.Effect != capability.EffectDelete || !src.Confirmation.Confirmed {
			return nil, pluginflower.ErrUnavailable
		}
		if development {
			b, c, err := s.pluginThreadOwner(ctx, thread)
			if err != nil || b.ID != binding || b.Owner != owner {
				return nil, pluginflower.ErrUnavailable
			}
			return pluginEmpty{}, s.DeletePluginConversation(ctx, meta, owner, binding, c.ID, c.Revision)
		}
		return pluginEmpty{}, s.DeleteThread(ctx, meta, thread, false)
	}
	if src.Effect != capability.EffectWrite || strings.TrimSpace(title) == "" {
		return nil, pluginflower.ErrInvalid
	}
	if e := s.RenameThread(ctx, meta, thread, title); e != nil {
		return nil, e
	}
	return libraryThread{ID: thread, Title: strings.TrimSpace(title)}, nil
}
