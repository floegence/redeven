package ai

import (
	"context"
	"time"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

type sidebarPageScope struct {
	endpoint, namespace, user, channel string
	sharedLocal                        bool
	plugin                             pluginConversationScope
	project                            projectScopeContext
}

type sidebarPageSnapshot struct {
	scope   sidebarPageScope
	clock   threadstore.RootClock
	after   threadstore.RootPosition
	expires time.Time
}

func (s *Service) rememberSidebarPage(page sidebarPageSnapshot) (string, error) {
	key, err := newProductRequestID("sidebar_")
	if err != nil {
		return "", err
	}
	now := time.Now()
	page.expires = now.Add(5 * time.Minute)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sidebarPages == nil {
		s.sidebarPages = make(map[string]sidebarPageSnapshot)
	}
	var oldest string
	for token, saved := range s.sidebarPages {
		if !now.Before(saved.expires) {
			delete(s.sidebarPages, token)
		} else if oldest == "" || saved.expires.Before(s.sidebarPages[oldest].expires) {
			oldest = token
		}
	}
	if len(s.sidebarPages) >= 4096 {
		delete(s.sidebarPages, oldest)
	}
	s.sidebarPages[key] = page
	return key, nil
}

func (s *Service) sidebarPage(ctx context.Context, meta *session.Meta, limit int, cursor string) (*ListThreadsResponse, error) {
	plugin, _ := pluginScope(ctx)
	project, _ := projectThreadScope(ctx)
	scope := sidebarPageScope{endpoint: meta.EndpointID, namespace: meta.NamespacePublicID, user: meta.UserPublicID, channel: meta.ChannelID, plugin: plugin, project: project, sharedLocal: s.readsSharedLocalRoots(ctx, meta)}
	page := sidebarPageSnapshot{scope: scope}
	if cursor != "" {
		s.mu.Lock()
		page = s.sidebarPages[cursor]
		s.mu.Unlock()
		if page.scope != scope || !time.Now().Before(page.expires) {
			return nil, threadstore.ErrRootWindowExpired
		}
	}
	visible, next, err := s.sidebarSettingsPage(ctx, page, limit)
	if err != nil {
		return nil, err
	}
	token := ""
	if next != nil {
		token, err = s.rememberSidebarPage(*next)
		if err != nil {
			return nil, err
		}
	}
	return s.threadListFromSettings(ctx, visible, token, meta)
}

func (s *Service) sidebarSettingsPage(ctx context.Context, page sidebarPageSnapshot, limit int) ([]threadstore.ThreadSettings, *sidebarPageSnapshot, error) {
	if limit <= 0 {
		limit = 50
	} else if limit > 200 {
		limit = 200
	}
	scope := page.scope
	scopes := []threadstore.RootScope{{Endpoint: scope.endpoint, Namespace: scope.namespace}}
	if scope.sharedLocal {
		scopes = append(scopes, threadstore.RootScope{Endpoint: session.LocalEnvironmentEndpoint, Namespace: session.LocalEnvironmentNamespace})
	}
	visible := []threadstore.ThreadSettings{}
	var last threadstore.RootPosition
	for {
		batchSize := max(limit+1, 32)
		keys, clock, err := s.threadsDB.RootWindow(ctx, scopes, page.clock, page.after, batchSize)
		if err != nil {
			return nil, nil, err
		}
		page.clock = clock
		batch := make([]threadstore.ThreadSettings, 0, len(keys))
		positions := make(map[string]threadstore.RootPosition, len(keys))
		for _, key := range keys {
			for _, owner := range scopes {
				row, err := s.threadsDB.GetThreadSettings(ctx, owner.Endpoint, key.ThreadID)
				if err != nil {
					return nil, nil, err
				}
				if row != nil && row.ParentThreadID == "" && row.NamespacePublicID == owner.Namespace {
					batch = append(batch, *row)
					positions[row.ThreadID] = key
					break
				}
			}
		}
		rows, err := s.visibleThreadSettings(ctx, batch)
		if err != nil {
			return nil, nil, err
		}
		for _, row := range rows {
			if len(visible) == limit {
				page.after = last
				return visible, &page, nil
			}
			visible = append(visible, row)
			last = positions[row.ThreadID]
		}
		if len(keys) < batchSize {
			return visible, nil, nil
		}
		page.after = keys[len(keys)-1]
	}
}
