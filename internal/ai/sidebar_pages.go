package ai

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

type sidebarPageScope struct {
	endpoint, namespace, user, channel string
	sharedLocal                        bool
	plugin                             pluginConversationScope
}

type sidebarPageSnapshot struct {
	scope   sidebarPageScope
	ids     []string
	expires time.Time
	bytes   int
}

func (s *Service) rememberSidebarPage(page sidebarPageSnapshot) (string, error) {
	key, err := newProductRequestID("sidebar_")
	if err != nil {
		return "", err
	}
	now := time.Now()
	page.expires = now.Add(5 * time.Minute)
	for _, id := range page.ids {
		page.bytes += len(id) + 16
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sidebarPages == nil {
		s.sidebarPages = make(map[string]sidebarPageSnapshot)
	}
	bytes := page.bytes
	for key, old := range s.sidebarPages {
		if old.expires.Before(now) {
			delete(s.sidebarPages, key)
		} else {
			bytes += old.bytes
		}
	}
	for len(s.sidebarPages) > 0 && (len(s.sidebarPages) >= 32 || bytes > flowerLiveEnvelopeByteLimit) {
		var oldest string
		for key, old := range s.sidebarPages {
			if oldest == "" || old.expires.Before(s.sidebarPages[oldest].expires) {
				oldest = key
			}
		}
		bytes -= s.sidebarPages[oldest].bytes
		delete(s.sidebarPages, oldest)
	}
	s.sidebarPages[key] = page
	return key, nil
}

func (s *Service) sidebarPage(ctx context.Context, meta *session.Meta, limit int, cursor string) (*ListThreadsResponse, error) {
	plugin, _ := pluginScope(ctx)
	scope := sidebarPageScope{endpoint: meta.EndpointID, namespace: meta.NamespacePublicID, user: meta.UserPublicID, channel: meta.ChannelID, plugin: plugin, sharedLocal: s.readsSharedLocalRoots(ctx, meta)}
	var page sidebarPageSnapshot
	var position int
	var key string
	if cursor == "" {
		sharedEndpoint, sharedNamespace := "", ""
		if scope.sharedLocal {
			sharedEndpoint, sharedNamespace = session.LocalEnvironmentEndpoint, session.LocalEnvironmentNamespace
		}
		ids, err := s.threadsDB.ListRootThreadIDsInScopes(ctx, scope.endpoint, scope.namespace, sharedEndpoint, sharedNamespace, flowerLiveEnvelopeByteLimit)
		if err != nil {
			return nil, err
		}
		page = sidebarPageSnapshot{scope: scope, ids: ids}
	} else {
		var raw string
		key, raw, _ = strings.Cut(cursor, ".")
		s.mu.Lock()
		page = s.sidebarPages[key]
		s.mu.Unlock()
		var err error
		position, err = strconv.Atoi(raw)
		if page.scope != scope || !time.Now().Before(page.expires) || err != nil || position < 0 || position >= len(page.ids) {
			return nil, errors.New("conversation cursor expired; refresh the conversation list")
		}
	}
	visible := make([]threadstore.ThreadSettings, 0, limit)
	next := -1
	for position < len(page.ids) && next < 0 {
		end := min(position+max(limit+1, 32), len(page.ids))
		batch := make([]threadstore.ThreadSettings, 0, end-position)
		for _, id := range page.ids[position:end] {
			item, err := s.threadsDB.GetThreadSettings(ctx, scope.endpoint, id)
			if err != nil {
				return nil, err
			}
			expectedNamespace := scope.namespace
			if item == nil && scope.sharedLocal {
				item, err = s.threadsDB.GetThreadSettings(ctx, session.LocalEnvironmentEndpoint, id)
				if err != nil {
					return nil, err
				}
				expectedNamespace = session.LocalEnvironmentNamespace
			}
			if item != nil && item.ParentThreadID == "" && item.NamespacePublicID == expectedNamespace {
				batch = append(batch, *item)
			}
		}
		items, err := s.visibleThreadSettings(ctx, batch)
		if err != nil {
			return nil, err
		}
		for _, item := range items {
			if len(visible) == limit {
				for page.ids[position] != item.ThreadID {
					position++
				}
				next = position
				break
			}
			visible = append(visible, item)
		}
		position = end
	}
	nextCursor := ""
	if next >= 0 {
		if key == "" {
			var err error
			key, err = s.rememberSidebarPage(page)
			if err != nil {
				return nil, err
			}
		}
		nextCursor = key + "." + strconv.Itoa(next)
	}
	return s.threadListFromSettings(ctx, visible, nextCursor, meta)
}
