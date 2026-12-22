package ai

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

var ErrPluginWorkspaceUnavailable = errors.New("plugin workspace source directory is unavailable")

func (s *Service) executionWorkingDir(ctx context.Context, meta *session.Meta, settings *threadstore.ThreadSettings, requestKeys ...string) (string, error) {
	if settings == nil {
		return "", ErrThreadWorkspaceUnavailable
	}
	if len(requestKeys) > 0 && requestKeys[0] != "" {
		authority, err := s.threadsDB.GetExecutionAuthority(ctx, requestKeys[0])
		if err != nil {
			return "", err
		}
		if authority != nil {
			if authority.ThreadID != settings.ThreadID || meta == nil || authority.EndpointID != meta.EndpointID || authority.NamespacePublicID != meta.NamespacePublicID || authority.UserPublicID != meta.UserPublicID {
				return "", threadstore.ErrExecutionAuthorityConflict
			}
		}
	}
	if _, err := s.executionProjectDir(ctx, meta, settings); err != nil {
		return "", err
	}
	scratch, err := s.requireThreadWorkspace(ctx, settings)
	if err != nil {
		return "", err
	}
	return settings.EffectiveWorkingDir(scratch), nil
}

// The environment itself can live behind a volume alias. Below the private
// root, the backend's workspace and source must resolve to that exact location.
func withDraftSource(registry *filesystemscope.Registry, source plugincreation.SourceScope) (*filesystemscope.Registry, string, error) {
	root, err := filepath.EvalSymlinks(source.PrivateRoot)
	if err != nil {
		return nil, "", err
	}
	dir := source.Directory
	if rel, err := filepath.Rel(source.PrivateRoot, dir); err == nil && filepath.IsLocal(rel) {
		dir = filepath.Join(root, rel)
	}
	scope, err := registry.WithPrivateRoot(root, dir)
	if err != nil {
		return nil, "", err
	}
	resolved, err := validateThreadWorkingDir(dir, scope)
	if err != nil || resolved != dir {
		return nil, "", filesystemscope.ErrPathOutsideScope
	}
	return scope, dir, nil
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
			_, directory, err := withDraftSource(s.scope, source)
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
	ids := make([]string, 0, len(list))
	for _, item := range list {
		ids = append(ids, item.ThreadID)
	}
	managed := make(map[string]bool)
	projectThreads := make(map[string]projects.ThreadBinding)
	if s.projectThreads != nil {
		var err error
		projectThreads, err = s.projectThreads.ThreadAssignments(ctx, ids)
		if err != nil {
			return nil, err
		}
	}
	if s.pluginFlower != nil {
		var err error
		managed, err = s.pluginFlower.ManagedThreadIDs(ctx, ids)
		if err != nil {
			return nil, err
		}
	}
	if s.pluginCreation != nil {
		owned, err := s.pluginCreation.Store.ManagedThreadIDs(ctx, ids)
		if err != nil {
			return nil, err
		}
		for id := range owned {
			managed[id] = true
		}
	}
	out := make([]threadstore.ThreadSettings, 0, len(list))
	for _, item := range list {
		var canvasID string
		var err error
		if s.tessiven != nil {
			if item.ParentThreadID == "" {
				canvasID, err = s.tessiven.FlowerThreadCanvas(ctx, item.ThreadID)
			} else {
				canvasID, err = s.tessivenThreadCanvas(ctx, item.ThreadID)
			}
		}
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
		if !managed[item.ThreadID] && canvasID == "" && projectThreads[item.ThreadID].ProjectID == "" {
			out = append(out, item)
		}
	}
	return out, nil
}
