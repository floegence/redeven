package ai

import (
	"context"
	"errors"
	"slices"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

func (s *Service) ArchivePluginConversation(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID, id string, revision int64, archived bool) (pluginflower.Conversation, error) {
	if err := requireRWX(meta); err != nil {
		return pluginflower.Conversation{}, err
	}
	ctx, _, err := s.pluginConversationContext(ctx, meta, owner, bindingID)
	if err != nil {
		return pluginflower.Conversation{}, err
	}
	unlock, err := s.pluginFlower.Lock(ctx, owner, bindingID)
	if err != nil {
		return pluginflower.Conversation{}, err
	}
	defer unlock()
	c, err := s.pluginFlower.Conversation(ctx, owner, bindingID, id)
	if err != nil {
		return c, err
	}
	if archived && c.ThreadID != "" {
		if err := s.requirePluginConversationTreeIdle(ctx, identity.ThreadID(c.ThreadID)); err != nil {
			return c, err
		}
	}
	return s.pluginFlower.SetArchived(ctx, owner, bindingID, id, revision, archived)
}

func (s *Service) requirePluginConversationTreeIdle(ctx context.Context, id identity.ThreadID) error {
	current, err := s.threadRuntime.View(ctx, id)
	if err != nil {
		return err
	}
	if canonicalThreadBusy(current) {
		return ErrThreadBusy
	}
	if work, ok := s.threadRuntime.(flruntime.ThreadHostWorkService); ok {
		pending, err := work.ListHostWork(ctx, id)
		if err != nil {
			return err
		}
		for _, item := range pending {
			if item.State == "bound" && !item.Inherited {
				return ErrThreadBusy
			}
		}
	}
	children, err := s.threadRuntime.List(ctx, flruntime.ThreadScope{ParentID: &id})
	if err != nil {
		return err
	}
	for _, child := range children {
		if err := s.requirePluginConversationTreeIdle(ctx, child.ID); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) DeletePluginConversation(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID, id string, revision int64) error {
	if err := requireRWX(meta); err != nil {
		return err
	}
	ctx, _, err := s.pluginConversationContext(ctx, meta, owner, bindingID)
	if err != nil {
		return err
	}
	unlock, err := s.pluginFlower.Lock(ctx, owner, bindingID)
	if err != nil {
		return err
	}
	defer unlock()
	c, err := s.pluginFlower.BeginDeleteConversation(ctx, owner, bindingID, id, revision)
	if err != nil {
		return err
	}
	return s.finishPluginConversationDeletion(ctx, meta, owner, c)
}

func (s *Service) DeletePluginAgent(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID string, revision int64) error {
	if err := requireRWX(meta); err != nil {
		return err
	}
	ctx, _, err := s.pluginConversationContext(ctx, meta, owner, bindingID)
	if err != nil {
		return err
	}
	unlock, err := s.pluginFlower.Lock(ctx, owner, bindingID)
	if err != nil {
		return err
	}
	defer unlock()
	if _, err := s.pluginFlower.BeginDeleteBinding(ctx, owner, bindingID, revision); err != nil {
		return err
	}
	return s.finishPluginBindingDeletion(ctx, meta, owner, bindingID)
}

func (s *Service) finishPluginBindingDeletion(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID string) error {
	conversations, err := s.pluginFlower.Conversations(ctx, owner, bindingID)
	if err != nil {
		return err
	}
	for _, c := range conversations {
		if c.Lifecycle == "deleting" {
			if err := s.finishPluginConversationDeletion(ctx, meta, owner, c); err != nil {
				return err
			}
		}
	}
	b, err := s.pluginFlower.Get(ctx, owner, bindingID)
	if err != nil {
		return err
	}
	if b.Lifecycle == "deleting" {
		return s.pluginFlower.FinishDeleteBinding(ctx, owner, bindingID)
	}
	return nil
}

func (s *Service) finishPluginConversationDeletion(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, c pluginflower.Conversation) error {
	if c.Lifecycle == "deleted" {
		return nil
	}
	if c.Lifecycle != "deleting" {
		return pluginflower.ErrConflict
	}
	ctx = context.WithValue(ctx, pluginConversationScopeKey{}, pluginConversationScope{Owner: owner, BindingID: c.BindingID})
	ctx = context.WithValue(ctx, pluginConversationCleanupKey{}, true)
	if c.ThreadID == "" {
		// Reconcile only this reserved creation identity. These canonical
		// operations create no turn and never replay a provider or tool effect.
		var current flruntime.ThreadView
		var err error
		if c.SourceThreadID == "" {
			current, err = s.threadRuntime.Create(ctx, flruntime.CreateThreadInput{RequestKey: flruntime.RequestKey(c.RequestKey)})
		} else {
			current, err = s.threadRuntime.Fork(ctx, flruntime.ForkThreadInput{SourceThreadID: identity.ThreadID(c.SourceThreadID), SourceItemID: c.SourceItemID, RequestKey: flruntime.RequestKey(c.RequestKey)})
		}
		if errors.Is(err, flruntime.ErrThreadDeleted) || c.SourceThreadID != "" && errors.Is(err, flruntime.ErrThreadNotFound) {
			// Fork resolves its durable origin before the source. These typed
			// results establish that no live reserved target can remain.
			return s.pluginFlower.FinishDeleteConversation(ctx, owner, c.BindingID, c.ID)
		}
		if err != nil {
			return err
		}
		c, err = s.pluginFlower.ResolveDeletionThread(ctx, owner, c.BindingID, c.ID, c.RequestKey, current.ThreadID.String())
		if err != nil {
			return err
		}
	}
	ids, err := s.pluginFlower.DeletionThreads(ctx, owner, c.BindingID, c.ID)
	if err != nil {
		return err
	}
	if len(ids) == 0 {
		ids = []string{c.ThreadID}
		for index := 0; index < len(ids); index++ {
			parentID := identity.ThreadID(ids[index])
			children, err := s.threadRuntime.List(ctx, flruntime.ThreadScope{ParentID: &parentID})
			if err != nil {
				return err
			}
			for _, child := range children {
				if err := s.requirePluginThreadScope(ctx, child.ID.String()); err != nil {
					return err
				}
				ids = append(ids, child.ID.String())
			}
		}
		if err := s.pluginFlower.RecordDeletionThreads(ctx, owner, c.BindingID, c.ID, ids); err != nil {
			return err
		}
	}
	settings, err := s.threadsDB.GetThreadSettingsByCanonicalThreadID(ctx, c.ThreadID)
	if err != nil {
		return err
	}
	if settings == nil {
		if err := s.threadRuntime.Delete(ctx, flruntime.DeleteThreadInput{ThreadID: identity.ThreadID(c.ThreadID), RequestKey: flruntime.RequestKey("delete:" + c.ThreadID)}); err != nil && !errors.Is(err, flruntime.ErrThreadDeleted) {
			return err
		}
	} else {
		if settings.EndpointID != owner.Environment || settings.NamespacePublicID != meta.NamespacePublicID {
			return pluginflower.ErrUnavailable
		}
		if err := s.deleteThread(ctx, meta, c.ThreadID, true, false, ""); err != nil {
			return err
		}
	}
	for _, id := range ids {
		_, err := threadSummaryFromRuntime(ctx, s.threadRuntime, identity.ThreadID(id))
		if !errors.Is(err, flruntime.ErrThreadDeleted) {
			if err == nil {
				err = errors.New("canonical plugin conversation deletion is incomplete")
			}
			return err
		}
		if err := s.deleteThreadFilesAndProductData(ctx, owner.Environment, id); err != nil {
			return err
		}
	}
	if err := s.pluginFlower.FinishDeleteConversation(ctx, owner, c.BindingID, c.ID); err != nil {
		return err
	}
	if s.temporaryParent != nil {
		s.closeConversationObservers(c.BindingID, c.ID, ids)
		s.closeConversationUploads(c.BindingID, c.ID)
	} else {
		s.closePluginUploads(c.BindingID)
		s.closePluginConversationObservers(c.BindingID)
	}
	return nil
}

func (s *Service) closePluginConversationObservers(bindingID string) {
	s.closeConversationObservers(bindingID, "", nil)
}

func (s *Service) closeConversationObservers(bindingID, conversationID string, threads []string) {
	s.pluginApprovalsMu.Lock()
	for key, value := range s.pluginApprovals {
		if value.authority.BindingID == bindingID && (conversationID == "" || slices.Contains(threads, key.Thread)) {
			delete(s.pluginApprovals, key)
		}
	}
	for key, value := range s.pluginApprovalReviews {
		if value.scope.BindingID == bindingID && (conversationID == "" || value.scope.ConversationID == conversationID) {
			delete(s.pluginApprovalReviews, key)
		}
	}
	s.pluginApprovalsMu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, sub := range s.flowerLiveSubscribers {
		if scope, scoped := pluginScope(sub.observerContext); scoped && scope.BindingID == bindingID && (conversationID == "" || scope.ConversationID == conversationID) {
			closeFlowerLiveSubscriberLocked(s, sub, flowerLiveSubscriberCloseRuntime)
		}
	}
}

// ResumePluginConversationCleanup uses only previously recorded delete intents.
// It cannot admit a new turn or restore a revoked plugin execution grant.
func (s *Service) ResumePluginConversationCleanup(ctx context.Context) error {
	if s.pluginFlower == nil {
		return nil
	}
	bindings, err := s.pluginFlower.PendingDeletion(ctx)
	if err != nil {
		return err
	}
	for _, b := range bindings {
		unlock, err := s.pluginFlower.Lock(ctx, b.Owner, b.ID)
		if err != nil {
			return err
		}
		meta := &session.Meta{UserPublicID: b.Owner.User, EndpointID: b.Owner.Environment, CanRead: true, CanWrite: true, CanExecute: true}
		conversations, err := s.pluginFlower.Conversations(ctx, b.Owner, b.ID)
		if err == nil {
			for _, c := range conversations {
				if c.ThreadID == "" {
					continue
				}
				settings, lookupErr := s.threadsDB.GetThreadSettingsByCanonicalThreadID(ctx, c.ThreadID)
				if lookupErr != nil {
					err = lookupErr
					break
				}
				if settings != nil {
					meta.NamespacePublicID = settings.NamespacePublicID
					break
				}
			}
		}
		if err == nil {
			err = s.finishPluginBindingDeletion(ctx, meta, b.Owner, b.ID)
		}
		unlock()
		if err != nil {
			return err
		}
	}
	return nil
}
