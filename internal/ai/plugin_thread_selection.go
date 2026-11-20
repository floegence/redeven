package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

type selectionReviewKey struct {
	owner                                      pluginflower.Owner
	channel, namespace, binding, hash, request string
}
type preparedSelection struct {
	thread, access, fingerprint string
	until                       time.Time
}
type PluginSelectionReview struct {
	PluginFlowerConfigurationScope
	Hash    string `json:"request_hash"`
	Request string `json:"request_id"`
	Access  string `json:"access"`
	Thread  string `json:"thread_id"`
	Grant   string `json:"grant_id,omitempty"`
}
type sharedThreadReview struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Access string `json:"access"`
}

// Candidates are delivered only to the authenticated parent dialog.
func (s *Service) PluginSelectionCandidates(ctx context.Context, meta *session.Meta, target PluginFlowerConfigurationScope, query, cursor string) (any, error) {
	ctx, b, err := s.pluginConfigurationContext(ctx, meta, target)
	if err != nil {
		return nil, err
	}
	if len(query) > 1024 {
		return nil, pluginflower.ErrInvalid
	}
	scope, err := s.pluginLibraryScope(ctx, meta, b.Owner, libraryReadInput{Binding: b.ID})
	if err != nil {
		return nil, err
	}
	r, ok := s.threadRuntime.(flruntime.ThreadQueryReader)
	if !ok {
		return nil, pluginflower.ErrUnavailable
	}
	page, err := r.Query(ctx, scope, threadquery.QueryInput{Object: threadquery.Threads, Filter: threadquery.Filter{Title: threadquery.TextMatch{Contains: query}}, Limit: 30, Cursor: cursor, Sort: threadquery.Sort{Key: "updated", Descending: true}})
	if errors.Is(err, threadquery.ErrCursorInvalid) {
		return nil, pluginflower.ErrConflict
	}
	if err != nil {
		return nil, err
	}
	out := libraryPage[libraryThread]{Items: []libraryThread{}, Next: page.NextCursor}
	for _, row := range page.Records {
		out.Items = append(out.Items, libraryThread{ID: row.ThreadID.String(), Title: row.Title})
	}
	return out, nil
}

func (s *Service) ReviewPluginSelection(ctx context.Context, meta *session.Meta, in PluginSelectionReview, revoke bool) error {
	ctx, b, err := s.pluginConfigurationContext(ctx, meta, in.PluginFlowerConfigurationScope)
	if err != nil {
		return err
	}
	if revoke {
		_, err = s.changeSelectedThreads(ctx, b, func(g *pluginflower.Grants) error {
			g.SelectedThreads = slices.DeleteFunc(g.SelectedThreads, func(v pluginflower.SelectedThread) bool {
				return v.ID == in.Grant && v.Namespace == meta.NamespacePublicID
			})
			return nil
		})
		if err != nil {
			return err
		}
		return s.RevalidatePluginFlowerExecutions(ctx, b.Owner.Installation)
	}
	if in.Hash == "" || len(in.Hash) > 128 || in.Thread == "" || in.Request == "" || len(in.Request) > 128 || (in.Access != "read" && in.Access != "continue") {
		return pluginflower.ErrInvalid
	}
	if _, err = s.pluginLibraryScope(ctx, meta, b.Owner, libraryReadInput{Binding: b.ID, Thread: in.Thread}); err != nil {
		return err
	}
	key := selectionReviewKey{b.Owner, meta.ChannelID, meta.NamespacePublicID, b.ID, in.Hash, in.Request}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.pluginSelections == nil {
		s.pluginSelections = map[selectionReviewKey]preparedSelection{}
	}
	now := time.Now()
	for k, v := range s.pluginSelections {
		if !v.until.After(now) {
			delete(s.pluginSelections, k)
		}
	}
	if len(s.pluginSelections) >= 128 {
		return pluginflower.ErrUnavailable
	}
	s.pluginSelections[key] = preparedSelection{in.Thread, in.Access, b.Fingerprint, now.Add(time.Minute)}
	return nil
}

func (s *Service) changeSelectedThreads(ctx context.Context, b pluginflower.Binding, change func(*pluginflower.Grants) error) (pluginflower.Binding, error) {
	unlock, err := s.pluginFlower.Lock(ctx, b.Owner, b.ID)
	if err != nil {
		return b, err
	}
	defer unlock()
	current, err := s.pluginFlower.Get(ctx, b.Owner, b.ID)
	if err != nil {
		return b, err
	}
	if current.Fingerprint != b.Fingerprint || current.Lifecycle != "active" {
		return b, pluginflower.ErrUnavailable
	}
	p, err := pluginflower.DecodeProfile(current.Profile)
	if err != nil {
		return b, err
	}
	g, err := pluginflower.DecodeGrants(current.Grants, p)
	if err != nil {
		return b, err
	}
	if err = change(&g); err != nil {
		return b, err
	}
	raw, err := json.Marshal(g)
	if err != nil {
		return b, err
	}
	if _, err = pluginflower.DecodeGrants(raw, p); err != nil {
		return b, err
	}
	return s.pluginFlower.SetGrants(ctx, current.Owner, current.ID, current.Revision, raw)
}

func (s *Service) consumePluginSelection(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, binding, request, access string, src capability.ExecutionBinding) (PluginFlowerConversation, error) {
	var zero PluginFlowerConversation
	if !src.Confirmation.Confirmed || src.Confirmation.ConfirmationID == "" || src.Confirmation.RequestSHA256 == "" {
		return zero, pluginflower.ErrUnavailable
	}
	key := selectionReviewKey{owner, meta.ChannelID, meta.NamespacePublicID, binding, src.Confirmation.RequestSHA256, request}
	s.mu.Lock()
	review, ok := s.pluginSelections[key]
	delete(s.pluginSelections, key)
	s.mu.Unlock()
	if !ok || review.access != access || review.fingerprint != src.ActiveFingerprint || !time.Now().Before(review.until) {
		return zero, pluginflower.ErrUnavailable
	}
	b, err := s.pluginFlower.Get(ctx, owner, binding)
	if err != nil {
		return zero, err
	}
	if b.Fingerprint != review.fingerprint {
		return zero, pluginflower.ErrUnavailable
	}
	grantID, err := newProductRequestID("pfs_")
	if err != nil {
		return zero, err
	}
	grant := pluginflower.SelectedThread{ID: grantID, Thread: review.thread, Namespace: meta.NamespacePublicID, Fingerprint: review.fingerprint, Access: access}
	if _, err := s.pluginLibraryScope(ctx, meta, owner, libraryReadInput{Binding: binding, Thread: grant.Thread}); err != nil {
		return zero, err
	}
	b, err = s.changeSelectedThreads(ctx, b, func(g *pluginflower.Grants) error {
		for _, v := range g.SelectedThreads {
			if v.Thread == grant.Thread && v.Namespace == grant.Namespace && v.Fingerprint == grant.Fingerprint && v.Access == access {
				grant = v
				return nil
			}
		}
		g.SelectedThreads = append(g.SelectedThreads, grant)
		return nil
	})
	if err != nil {
		return zero, err
	}
	return s.selectedThreadView(ctx, meta, b, grant)
}

func (s *Service) selectedThread(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, binding, id string, write bool) (pluginflower.Binding, pluginflower.SelectedThread, error) {
	b, err := s.pluginFlower.Get(ctx, owner, binding)
	if err != nil {
		return b, pluginflower.SelectedThread{}, err
	}
	p, err := pluginflower.DecodeProfile(b.Profile)
	if err != nil {
		return b, pluginflower.SelectedThread{}, err
	}
	g, err := pluginflower.DecodeGrants(b.Grants, p)
	if err != nil {
		return b, pluginflower.SelectedThread{}, err
	}
	for _, v := range g.SelectedThreads {
		if v.ID == id && v.Namespace == meta.NamespacePublicID && v.Fingerprint == b.Fingerprint && b.Lifecycle == "active" && (!write || v.Access == "continue") {
			_, err = s.pluginLibraryScope(ctx, meta, owner, libraryReadInput{Binding: binding, Thread: v.Thread})
			return b, v, err
		}
	}
	return b, pluginflower.SelectedThread{}, pluginflower.ErrUnavailable
}

func (s *Service) selectedThreadView(ctx context.Context, meta *session.Meta, b pluginflower.Binding, g pluginflower.SelectedThread) (PluginFlowerConversation, error) {
	var zero PluginFlowerConversation
	if _, err := s.pluginLibraryScope(ctx, meta, b.Owner, libraryReadInput{Binding: b.ID, Thread: g.Thread}); err != nil {
		return zero, err
	}
	ctx = context.WithValue(ctx, pluginConversationScopeKey{}, pluginConversationScope{Owner: b.Owner, BindingID: b.ID, SharedThread: g.Thread})
	c := pluginflower.Conversation{ID: g.ID, Key: g.ID, BindingID: b.ID, ThreadID: g.Thread, Lifecycle: "active", Revision: b.Revision}
	return s.pluginFlowerConversationView(ctx, meta, c)
}
