package ai

import (
	"context"
	"database/sql"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

func (s *Service) sharedInteractions(ctx context.Context, meta *session.Meta, thread, turn string, list []flruntime.ThreadInteraction) []flruntime.ThreadInteraction {
	if len(list) == 0 || !s.ownsCloudTurn(ctx, meta, thread, turn) {
		return nil
	}
	var out []flruntime.ThreadInteraction
	for _, i := range list {
		if !i.Resolved && i.TurnID.String() == turn && (i.Kind == flruntime.ThreadInteractionInput || i.Kind == flruntime.ThreadInteractionApproval) {
			out = append(out, i)
		}
	}
	return out
}

func (s *Service) limitSharedHistoryView(ctx context.Context, meta *session.Meta, view *flruntime.ThreadView) {
	view.Interactions = s.sharedInteractions(ctx, meta, view.ThreadID.String(), view.TurnID.String(), view.Interactions)
	view.Queue, view.RestoredInputs = nil, nil
	view.ParentEvents, view.ToolCallPreviews = nil, nil
}

func limitSharedThreadMetadata(view *ThreadView, writable bool) {
	view.QueuedTurns, view.WaitingPrompt, view.StopScope, view.Subagents = nil, nil, nil, nil
	view.QueuedTurnCount, view.ApprovalPendingCount, view.ApprovalPending = 0, 0, nil
	if !writable {
		view.WorkingDir, view.ProjectDir = "", ""
		view.ReadOnlyReason = "workspace_history_only"
	}
}

func (s *Service) limitSharedHistoryUpdate(ctx context.Context, meta *session.Meta, update *flruntime.ThreadUpdate) {
	if update.Interactions != nil {
		part := *update.Interactions
		part.Value = s.sharedInteractions(ctx, meta, update.ThreadID.String(), update.TurnID.String(), part.Value)
		if part.Value == nil {
			part.Value = []flruntime.ThreadInteraction{}
		}
		update.Interactions = &part
	}
	update.Queue, update.RestoredInputs = nil, nil
	update.ParentEvents, update.ToolCallPreviews = nil, nil
}

func (s *Service) hasSharedHistorySubscribers() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, sub := range s.flowerLiveSubscribers {
		if !sub.closed && sub.sharedHistoryMeta != nil {
			return true
		}
	}
	return false
}

func (s *Service) readsSharedLocalRoots(ctx context.Context, meta *session.Meta) bool {
	_, scoped := pluginScope(ctx)
	return !scoped && meta != nil && meta.CloudBinding.Valid() && meta.CloudBinding.RuntimePublicID == s.workspaceRuntimeID && s.canReadLocalFlowerHistory != nil && s.canReadLocalFlowerHistory(meta)
}

func (s *Service) writesSharedWorkspace(ctx context.Context, meta *session.Meta) bool {
	_, scoped := pluginScope(ctx)
	return !scoped && meta != nil && meta.CloudBinding.Valid() && meta.CloudBinding.RuntimePublicID == s.workspaceRuntimeID && requireRWX(meta) == nil && s.canWriteSharedFlowerWorkspace != nil && s.canWriteSharedFlowerWorkspace(meta)
}

func (r *run) checkSharedExecution(ctx context.Context) error {
	if m := r.sessionMeta; m != nil && m.LocalAppSession && m.LocalEntry != nil && (m.LocalEntry.Current == nil || !m.LocalEntry.Current()) {
		return errRWXPermissionDenied
	}
	if r.host.catalogEndpointID == "" || r.host.catalogEndpointID == r.endpointID {
		return nil
	}
	if r.product.requireWorkspaceSession == nil || r.product.requireWorkspaceSession(ctx) != nil {
		return errRWXPermissionDenied
	}
	if r.product.requireAuthorityWritable == nil {
		return errRWXPermissionDenied
	}
	return r.product.requireAuthorityWritable(ctx)
}

func (s *Service) writableThreadStorage(ctx context.Context, meta *session.Meta, id string) (string, error) {
	if err := requireRWX(meta); err != nil {
		return "", err
	}
	if side, scoped := sideSessionFromContext(ctx); scoped {
		if side.child != id || !side.matches(meta) {
			return "", sql.ErrNoRows
		}
		if _, err := s.sideThreadParentForWrite(ctx, meta, side.parent); err != nil {
			return "", err
		}
		return side.storageEndpoint, nil
	}
	if s.readsSharedLocalRoots(ctx, meta) {
		row, err := s.ordinaryLocalRoot(ctx, id)
		if err != nil {
			return "", err
		}
		if row != nil {
			if !s.writesSharedWorkspace(ctx, meta) {
				return "", errRWXPermissionDenied
			}
			return row.EndpointID, nil
		}
	}
	if meta.EndpointID == "" {
		return "", sql.ErrNoRows
	}
	return meta.EndpointID, nil
}

func (s *Service) currentSharedWorkspaceSession(ctx context.Context, admitted *session.Meta) (*session.Meta, error) {
	if t, ok := ctx.Value(turnPreparationKey{}).(*interactiveTurn); ok && t.meta.CloudSession != nil && admitted != nil && admitted.CloudSession == t.meta.CloudSession && t.matches(admitted) && t.grant.Current() && s.writesSharedWorkspace(ctx, admitted) {
		copy := t.meta
		return &copy, nil
	}
	live, err := s.currentSharedSession(ctx, admitted)
	if err != nil || !s.writesSharedWorkspace(ctx, live) {
		return nil, errRWXPermissionDenied
	}
	return live, nil
}

func (s *Service) currentSharedSession(ctx context.Context, admitted *session.Meta) (*session.Meta, error) {
	if admitted == nil || s.resolveExtensionSession == nil {
		return nil, errRWXPermissionDenied
	}
	live, ok := s.resolveExtensionSession(admitted.ChannelID)
	if !ok || live == nil || live.CloudSession == nil || live.CloudSession.Lifetime == nil || live.CloudSession.Lifetime.Err() != nil || admitted.CloudSession != nil && admitted.CloudSession != live.CloudSession || live.ChannelID != admitted.ChannelID || live.UserPublicID != admitted.UserPublicID || live.EndpointID != admitted.EndpointID || live.NamespacePublicID != admitted.NamespacePublicID || live.CloudBinding != admitted.CloudBinding || live.FloeApp != admitted.FloeApp || live.CodeSpaceID != admitted.CodeSpaceID || live.SessionKind != admitted.SessionKind {
		return nil, errRWXPermissionDenied
	}
	current := *live
	current.CanAdmin = current.CanAdmin && admitted.CanAdmin
	return &current, nil
}

func (s *Service) historySettingsForRead(ctx context.Context, meta *session.Meta, id string) (*threadstore.ThreadSettings, error) {
	row, err := s.threadSettingsForRead(ctx, meta, id)
	if row != nil || err != nil {
		return row, err
	}
	return s.sharedLocalRootForRead(ctx, meta, id)
}

func (s *Service) sharedLocalRootForRead(ctx context.Context, meta *session.Meta, id string) (*threadstore.ThreadSettings, error) {
	if !s.readsSharedLocalRoots(ctx, meta) {
		return nil, nil
	}
	return s.ordinaryLocalRoot(ctx, id)
}

func (s *Service) workspacePinFilter(ctx context.Context, meta *session.Meta, endpoint string) threadstore.PinScopeFilter {
	if meta.EndpointID == endpoint {
		return s.pluginPinScopeFilter(ctx)
	}
	return func(list []threadstore.ThreadSettings) ([]threadstore.ThreadSettings, error) {
		visible := make([]threadstore.ThreadSettings, 0, len(list))
		for _, row := range list {
			if row.EndpointID == session.LocalEnvironmentEndpoint && row.NamespacePublicID == session.LocalEnvironmentNamespace {
				visible = append(visible, row)
			}
		}
		return s.ordinaryThreadSettings(ctx, visible)
	}
}

func (s *Service) ordinaryLocalRoot(ctx context.Context, id string) (*threadstore.ThreadSettings, error) {
	row, err := s.threadsDB.GetThreadSettings(ctx, session.LocalEnvironmentEndpoint, id)
	if err != nil || row == nil || row.NamespacePublicID != session.LocalEnvironmentNamespace || row.ParentThreadID != "" || row.SideOfThreadID != "" {
		return nil, err
	}
	visible, err := s.ordinaryThreadSettings(ctx, []threadstore.ThreadSettings{*row})
	if err != nil || len(visible) == 0 {
		return nil, err
	}
	return row, nil
}

func (s *Service) sharedHistoryEvent(endpoint, id string, audience flowerEventAudience) bool {
	if endpoint != session.LocalEnvironmentEndpoint || audience.namespace != session.LocalEnvironmentNamespace || audience.BindingID != "" || !s.hasSharedHistorySubscribers() {
		return false
	}
	ctx, cancel := context.WithTimeout(s.lifecycleCtx, s.persistTimeout())
	defer cancel()
	row, err := s.ordinaryLocalRoot(ctx, id)
	return row != nil && err == nil
}

func (subscriber *flowerLiveSubscriber) receivesThreadEvent(endpoint string, audience flowerEventAudience, sharedRoot bool) bool {
	if side, scoped := sideSessionFromContext(subscriber.observerContext); scoped {
		return !subscriber.closed && side.storageEndpoint == endpoint && subscriber.acceptsPluginAudience(audience)
	}
	if audience.sideParent != "" {
		return false
	}
	return !subscriber.closed && (subscriber.endpointID == endpoint && subscriber.acceptsPluginAudience(audience) || sharedRoot && subscriber.sharedHistoryMeta != nil)
}
