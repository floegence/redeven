package ai

import (
	"context"
	"errors"
	"fmt"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/session"
)

var ErrPluginWorkspaceUnavailable = errors.New("plugin workspace source directory is unavailable")

// New executions use thread-owned task directories. Already admitted executions
// retain their original directory semantics.
func (s *Service) executionWorkingDir(ctx context.Context, meta *session.Meta, settings *threadstore.ThreadSettings, requestKeys ...string) (string, error) {
	if settings == nil {
		return "", ErrThreadWorkspaceUnavailable
	}
	owned := true
	if len(requestKeys) > 0 && requestKeys[0] != "" {
		authority, err := s.threadsDB.GetExecutionAuthority(ctx, requestKeys[0])
		if err != nil {
			return "", err
		}
		if authority != nil {
			if authority.ThreadID != settings.ThreadID || authority.EndpointID != settings.EndpointID {
				return "", threadstore.ErrExecutionAuthorityConflict
			}
			owned = authority.ThreadWorkspace
		}
	}
	if owned {
		// Validate the plugin source even though it is now an explicit project
		// target, never the default cwd of a new execution.
		if _, err := s.executionProjectDir(ctx, meta, settings); err != nil {
			return "", err
		}
		return s.requireThreadWorkspace(ctx, settings)
	}
	return s.executionProjectDir(ctx, meta, settings)
}

func (s *Service) executionProjectDir(ctx context.Context, meta *session.Meta, settings *threadstore.ThreadSettings) (string, error) {
	if settings != nil && s.pluginCreation != nil {
		source, found, err := s.pluginCreation.ThreadSourceScope(ctx, meta, settings.ThreadID)
		if err != nil {
			if found {
				return "", fmt.Errorf("%w: %w", ErrPluginWorkspaceUnavailable, err)
			}
			return "", err
		}
		if found {
			scope, err := s.scope.WithPrivateRoot(source.PrivateRoot, source.Directory)
			if err != nil {
				return "", fmt.Errorf("%w: %w", ErrPluginWorkspaceUnavailable, err)
			}
			directory, err := validateThreadWorkingDir(source.Directory, scope)
			if err != nil {
				return "", fmt.Errorf("%w: %w", ErrPluginWorkspaceUnavailable, err)
			}
			return directory, nil
		}
	}
	return settings.WorkingDir, nil
}

// Sidebar membership is product policy, derived only from durable project
// ownership. It never changes canonical conversation or runtime authority.
func (s *Service) ordinaryThreadSettings(ctx context.Context, list []threadstore.ThreadSettings) ([]threadstore.ThreadSettings, error) {
	if len(list) == 0 {
		return list, nil
	}
	byEndpoint := make(map[string][]string)
	for _, item := range list {
		byEndpoint[item.EndpointID] = append(byEndpoint[item.EndpointID], item.ThreadID)
	}
	managed := make(map[string]bool)
	if s.pluginFlower != nil {
		ids := make([]string, 0, len(list))
		for _, item := range list {
			ids = append(ids, item.ThreadID)
		}
		var err error
		managed, err = s.pluginFlower.ManagedThreadIDs(ctx, ids)
		if err != nil {
			return nil, err
		}
	}
	for endpoint, ids := range byEndpoint {
		if s.pluginCreation == nil {
			break
		}
		owned, err := s.pluginCreation.Store.ManagedThreadIDs(ctx, endpoint, ids)
		if err != nil {
			return nil, err
		}
		for id := range owned {
			managed[id] = true
		}
	}
	out := make([]threadstore.ThreadSettings, 0, len(list))
	for _, item := range list {
		canvasID, err := s.tessivenThreadCanvas(ctx, item.ThreadID)
		if err != nil {
			return nil, err
		}
		if s.automation != nil {
			_, _, err := s.automation.AnyThread(ctx, item.ThreadID)
			if err == nil {
				managed[item.ThreadID] = true
			} else if !errors.Is(err, automation.ErrNotFound) {
				return nil, err
			}
		}
		if !managed[item.ThreadID] && canvasID == "" {
			out = append(out, item)
		}
	}
	return out, nil
}
