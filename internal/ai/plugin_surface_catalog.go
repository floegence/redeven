package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"

	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

// Window-local results precede saved history. Each store owns its own snapshot;
// the opaque outer cursor records which store supplies the next page.
func (s *Service) surfaceThreadCatalog(ctx context.Context, meta *session.Meta, inv capability.Invocation, life context.Context) (any, error) {
	src := inv.Execution.ExecutionBinding
	if meta == nil || life == nil || life.Err() != nil || src.SurfaceInstanceID == "" || src.BridgeChannelID == "" {
		return nil, pluginflower.ErrUnavailable
	}
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: src.PluginInstanceID}
	binding, _ := inv.Arguments["binding_id"].(string)
	original, err := s.pluginInvocationContext(ctx, meta, owner, binding, src)
	if err != nil {
		return nil, err
	}
	query, _ := inv.Arguments["query"].(string)
	agent, _ := inv.Arguments["agent"].(string)
	raw, _ := inv.Arguments["cursor"].(string)
	keyBytes, _ := json.Marshal([]string{owner.User, owner.Environment, meta.NamespacePublicID, owner.Installation, binding, src.ActiveFingerprint, src.SurfaceInstanceID, src.BridgeChannelID, meta.ChannelID, agent, query, fmt.Sprint(inv.Arguments["limit"])})
	pos, seal, err := pluginPageCursor(raw, string(keyBytes), libraryReadInput{}, "catalog")
	if err != nil {
		return nil, err
	}
	key := temporaryWindowKey{owner, binding, src.SurfaceInstanceID, src.BridgeChannelID, meta.ChannelID}
	s.temporaryMu.Lock()
	window := s.temporaryWindows[key]
	if window != nil && window.life == life && life.Err() == nil {
		window.uses.Add(1)
	} else {
		window = nil
	}
	s.temporaryMu.Unlock()
	if window != nil {
		defer window.uses.Done()
	}
	if raw != "" && pos.Leaf == "window" && window == nil {
		return nil, threadquery.ErrCursorInvalid
	}
	read := func(service *Service, cursor string) (libraryPage[libraryThread], error) {
		args := maps.Clone(inv.Arguments)
		delete(args, "cursor")
		if cursor != "" {
			args["cursor"] = cursor
		}
		req := inv
		req.Arguments = args
		out, e := service.InvokePluginFlower(ctx, meta, req)
		if e != nil {
			return libraryPage[libraryThread]{}, e
		}
		return out.(libraryPage[libraryThread]), nil
	}
	if window != nil && pos.Leaf != "saved" {
		page, e := read(window.service, pos.Anchor)
		if e != nil {
			return nil, e
		}
		if len(page.Items) > 0 {
			pos.Leaf = "window"
			pos.Anchor = page.Next
			if pos.Anchor == "" {
				pos.Leaf = "saved"
			}
			page.Next, e = seal(pos)
			if e != nil {
				return nil, e
			}
			if life.Err() != nil {
				return nil, ErrPluginConversationClosed
			}
			for _, item := range page.Items {
				c, e := window.service.pluginFlower.Conversation(ctx, owner, binding, item.ID)
				if e != nil || c.Lifecycle != "active" {
					return nil, ErrPluginConversationClosed
				}
			}
			return page, s.validatePluginFlowerResult(original, meta, owner, binding, src)
		}
		pos.Anchor = ""
	}
	page, e := read(s, pos.Anchor)
	if e != nil {
		return nil, e
	}
	if page.Next != "" {
		pos.Leaf = "saved"
		pos.Anchor = page.Next
		page.Next, e = seal(pos)
	}
	return page, e
}
