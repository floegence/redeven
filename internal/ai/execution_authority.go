package ai

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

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
			frozen.Options = requests[0].Options
			frozen.SubmissionMode = requests[0].SubmissionMode
			frozen.TerminalShare = requests[0].TerminalShare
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
