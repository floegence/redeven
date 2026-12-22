package ai

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

func executionAuthorityFromMeta(meta *session.Meta, threadID, requestKey, turnID, permissionType string) (threadstore.ExecutionAuthority, error) {
	if meta == nil {
		return threadstore.ExecutionAuthority{}, errors.New("missing execution authority metadata")
	}
	authority := threadstore.ExecutionAuthority{
		RequestKey: requestKey, ThreadID: threadID, TurnID: turnID, PermissionType: permissionType,
		EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID,
		ChannelID: meta.ChannelID, UserPublicID: meta.UserPublicID, UserEmail: meta.UserEmail,
	}
	if strings.TrimSpace(authority.UserPublicID) == "" {
		return threadstore.ExecutionAuthority{}, errors.New("execution authority user is missing")
	}
	return authority, nil
}

func (s *Service) persistExecutionAuthority(ctx context.Context, meta *session.Meta, threadID, requestKey, turnID, permissionType string, requests ...SendUserTurnRequest) error {
	authority, err := executionAuthorityFromMeta(meta, threadID, requestKey, turnID, permissionType)
	if err != nil {
		return err
	}
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return errors.New("threads store not ready")
	}
	storageEndpoint, err := s.writableThreadStorage(ctx, meta, threadID)
	if err != nil {
		return err
	}
	settings, err := db.GetThreadSettings(ctx, storageEndpoint, threadID)
	if err != nil {
		return err
	}
	if _, err := s.requireThreadWorkspace(ctx, settings); err != nil {
		return err
	}
	_, pluginInvocation := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
	hasPersonalScope := meta.LocalAppSession || meta.CloudSession != nil || meta.RestoredPersonalOwner != nil
	if len(requests) > 0 || pluginInvocation || storageEndpoint != meta.EndpointID || hasPersonalScope {
		frozen := frozenExecutionConfig{Options: RunOptions{PermissionType: permissionType}}
		if hasPersonalScope {
			owner := meta.PersonalOwner()
			frozen.PersonalOwner = &owner
		}
		if storageEndpoint != meta.EndpointID {
			if _, err := s.currentSharedWorkspaceSession(ctx, meta); err != nil {
				return err
			}
			frozen.Workspace = &sharedWorkspaceExecution{StorageEndpoint: storageEndpoint, StorageNamespace: settings.NamespacePublicID, Binding: meta.CloudBinding, FloeApp: meta.FloeApp, CodeSpaceID: meta.CodeSpaceID, SessionKind: meta.SessionKind}
		}
		if len(requests) > 0 {
			frozen.Model = requests[0].Model
			frozen.RoleModelSelected = requests[0].roleModelSelected
			frozen.Options = requests[0].Options
			frozen.SubmissionMode = requests[0].SubmissionMode
			frozen.TerminalShare = requests[0].TerminalShare
			frozen.WithoutTerminal = requests[0].withoutTerminal
		}
		if plugin, ok := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority); ok {
			frozen.Plugin = &plugin
		} else {
			existing, err := db.GetExecutionAuthority(ctx, requestKey)
			if err != nil {
				return err
			}
			if existing != nil && existing.ExecutionConfigJSON != "" {
				var saved frozenExecutionConfig
				if err := json.Unmarshal([]byte(existing.ExecutionConfigJSON), &saved); err != nil {
					return err
				}
				frozen.Plugin = saved.Plugin
			}
		}
		raw, err := json.Marshal(frozen)
		if err != nil {
			return err
		}
		authority.ExecutionConfigJSON = string(raw)
	}
	return db.PutExecutionAuthority(ctxOrBackground(ctx), authority)
}

func (s *Service) persistExecutionAuthorityRecord(ctx context.Context, authority *threadstore.ExecutionAuthority, requestKey, turnID string) error {
	if authority == nil {
		return errors.New("execution authority is unavailable")
	}
	copy := *authority
	copy.RequestKey = strings.TrimSpace(requestKey)
	copy.TurnID = strings.TrimSpace(turnID)
	s.mu.Lock()
	db := s.threadsDB
	s.mu.Unlock()
	if db == nil {
		return errors.New("threads store not ready")
	}
	return db.PutExecutionAuthority(ctxOrBackground(ctx), copy)
}

// Local browser logins can share endpoint, channel and public user IDs.
// Only the same personal owner can bring a live session to a continuation.
func matchesExecutionOwner(meta *session.Meta, a *threadstore.ExecutionAuthority, frozen frozenExecutionConfig) bool {
	if a == nil || meta == nil || meta.EndpointID != a.EndpointID || meta.NamespacePublicID != a.NamespacePublicID || meta.UserPublicID != a.UserPublicID {
		return false
	}
	if frozen.PersonalOwner != nil {
		return *frozen.PersonalOwner == meta.PersonalOwner()
	}
	return !meta.LocalAppSession && meta.CloudSession == nil
}

func checkExecutionOwner(meta *session.Meta, a *threadstore.ExecutionAuthority) error {
	if a == nil {
		return threadstore.ErrExecutionAuthorityConflict
	}
	var frozen frozenExecutionConfig
	if a.ExecutionConfigJSON != "" {
		if err := json.Unmarshal([]byte(a.ExecutionConfigJSON), &frozen); err != nil {
			return err
		}
	}
	if !matchesExecutionOwner(meta, a, frozen) {
		return threadstore.ErrExecutionAuthorityConflict
	}
	return nil
}

// A new local channel may present the same authenticated personal owner.
// Remote channels remain bound to the original workspace grant.
func checkInteractionOwner(meta *session.Meta, a *threadstore.ExecutionAuthority) error {
	if err := checkExecutionOwner(meta, a); err != nil {
		return err
	}
	if meta.ChannelID != a.ChannelID && !(meta.LocalAppSession && liveInteractivePrincipal(meta)) {
		return threadstore.ErrExecutionAuthorityConflict
	}
	return nil
}

// A restarted service no longer has the original in-memory turn. Only a
// freshly authenticated local response may bind it again. Cloud responses
// must already have a live grant and pass ownsCloudTurn.
func (s *Service) stageInteraction(ctx context.Context, id identity.ThreadID, turn identity.TurnID, meta *session.Meta) (func(), error) {
	if !meta.LocalAppSession || turn == "" || s.liveInteractiveTurn(id.String(), turn.String()) != nil {
		return func() {}, nil
	}
	if !liveInteractivePrincipal(meta) {
		return nil, errRWXPermissionDenied
	}
	t, err := s.reserveInteractiveTurn(ctx, meta, id.String())
	if err != nil {
		return nil, err
	}
	if t == nil {
		return func() {}, nil
	}
	if err := s.bindInteractiveTurn(t, id.String(), turn.String()); err != nil {
		return nil, err
	}
	return func() { s.releaseInteractiveTurn(id.String(), turn.String(), t) }, nil
}

// Active steering retains the running Agent. A suspended question can
// start another Run of that same Turn after a service restart.
func (s *Service) stageWaitingSteer(ctx context.Context, id identity.ThreadID, meta *session.Meta) (func(), error) {
	if !meta.LocalAppSession || s.floretEffects == nil {
		return func() {}, nil
	}
	summary, err := threadSummaryFromRuntime(ctx, s.threadRuntime, id)
	if err != nil {
		return nil, err
	}
	if summary.Activity != flruntime.ThreadActivityActive || summary.TurnID == "" {
		return func() {}, nil
	}
	if !s.localTurnOwner(meta, id.String()) {
		return nil, errRWXPermissionDenied
	}
	if summary.Attention.InputCount == 0 || s.liveInteractiveTurn(id.String(), summary.TurnID.String()) != nil {
		return func() {}, nil
	}
	original, err := s.executionAuthorityForRequest(ctx, flruntime.AgentRequest{ThreadID: id, TurnID: summary.TurnID})
	if err != nil {
		return nil, err
	}
	if err := checkInteractionOwner(meta, original); err != nil {
		return nil, err
	}
	return s.stageInteraction(ctx, id, summary.TurnID, meta)
}

func sessionMetaFromExecutionAuthority(authority *threadstore.ExecutionAuthority) session.Meta {
	meta := session.Meta{
		ChannelID: strings.TrimSpace(authority.ChannelID), EndpointID: strings.TrimSpace(authority.EndpointID),
		NamespacePublicID: strings.TrimSpace(authority.NamespacePublicID), UserPublicID: strings.TrimSpace(authority.UserPublicID),
		UserEmail: strings.TrimSpace(authority.UserEmail), CanRead: true, CanWrite: true, CanExecute: true,
	}
	if authority.ExecutionConfigJSON != "" {
		var frozen frozenExecutionConfig
		if json.Unmarshal([]byte(authority.ExecutionConfigJSON), &frozen) == nil {
			meta.RestoredPersonalOwner = frozen.PersonalOwner
		}
	}
	return meta
}
