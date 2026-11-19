package ai

import (
	"context"
	"errors"
	"io"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

var ErrPluginConversationClosed = errors.New("plugin conversation has ended")

type temporaryWindowKey struct {
	owner                                     pluginflower.Owner
	binding, surface, channel, sessionChannel string
}
type temporaryWindow struct {
	key     temporaryWindowKey
	life    context.Context
	service *Service
	dir     string
	stop    func() bool
	uses    sync.WaitGroup // Add under parent's temporaryMu, before retirement
}

func (s *Service) createTemporaryWindow(ctx context.Context, k temporaryWindowKey, life context.Context) (*temporaryWindow, error) {
	dir, err := os.MkdirTemp("", "redeven-flower-window-")
	if err != nil {
		return nil, err
	}
	store, err := s.pluginFlower.Temporary(ctx, k.owner, k.binding)
	if err != nil {
		_ = os.RemoveAll(dir)
		return nil, err
	}
	s.mu.Lock()
	opts := Options{StateDir: dir, temporaryParent: s, skipStorageMaintenance: true, PluginFlower: store, PluginFlowerHost: s.pluginFlowerHost, Config: s.cfg, Logger: s.log, ChatGPT: s.chatGPT, AgentHomeDir: s.agentHomeDir, Shell: s.shell, FilesystemScope: s.scope, FilesystemMutationCoordinator: s.filesystemMutationCoordinator, PlatformHTTPTransport: s.platformHTTPTransport, BuildVersion: s.buildVersion, ToolTargetPolicy: s.toolTargetPolicy, TargetToolExecutor: s.targetToolExecutor, TargetResolver: s.targetResolver, InteractionSafetyGate: s.interactionSafetyGate, WorkloadAdmission: s.workloadAdmission, PersistOpTimeout: s.persistOpTO, ProviderRequestTimeoutPolicy: s.providerRequestTimeoutPolicy, ToolApprovalTimeout: s.approvalTimeout, StreamWriteTimeout: s.streamWriteTO, ResolveProviderAPIKey: s.resolveProviderKey, ResolveWebSearchProviderAPIKey: s.resolveWebSearchKey}
	s.mu.Unlock()
	child, err := NewServiceContext(ctx, opts)
	if err != nil {
		_ = store.Close()
		_ = os.RemoveAll(dir)
		return nil, err
	}
	return &temporaryWindow{key: k, life: life, dir: dir, service: child}, nil
}

func (s *Service) acquireTemporaryWindow(ctx context.Context, k temporaryWindowKey, life context.Context, create bool) (*temporaryWindow, func(), error) {
	if life == nil || life.Err() != nil || k.surface == "" || k.channel == "" {
		return nil, nil, ErrPluginConversationClosed
	}
	s.temporaryMu.Lock()
	defer s.temporaryMu.Unlock()
	s.mu.Lock()
	closing := s.serviceClosing
	s.mu.Unlock()
	if closing || s.lifecycleCtx.Err() != nil {
		return nil, nil, ErrPluginConversationClosed
	}
	w := s.temporaryWindows[k]
	if w == nil {
		if !create {
			return nil, nil, ErrPluginConversationClosed
		}
		if len(s.temporaryWindows) >= 64 {
			return nil, nil, errors.New("too many open plugin conversation windows")
		}
		var err error
		w, err = s.createTemporaryWindow(ctx, k, life)
		if err != nil {
			return nil, nil, err
		}
		if s.temporaryWindows == nil {
			s.temporaryWindows = map[temporaryWindowKey]*temporaryWindow{}
		}
		s.temporaryWindows[k] = w
		s.serviceWorkers.Add(1)
		w.stop = context.AfterFunc(life, func() { s.retireTemporaryWindow(w) })
	}
	if w.life != life || life.Err() != nil {
		return nil, nil, ErrPluginConversationClosed
	}
	w.uses.Add(1)
	return w, w.uses.Done, nil
}

func (s *Service) retireTemporaryWindow(w *temporaryWindow) {
	s.temporaryMu.Lock()
	if s.temporaryWindows[w.key] != w {
		s.temporaryMu.Unlock()
		return
	}
	delete(s.temporaryWindows, w.key)
	w.stop()
	s.temporaryMu.Unlock()
	defer s.serviceWorkers.Done()
	w.service.lifecycleCancel()
	w.uses.Wait()
	if err := errors.Join(w.service.Close(), w.service.pluginFlower.Close(), os.RemoveAll(w.dir)); err != nil {
		s.log.Warn("close temporary conversation window", "error", err)
	}
}
func (s *Service) closeTemporaryWindows() {
	s.temporaryMu.Lock()
	windows := make([]*temporaryWindow, 0, len(s.temporaryWindows))
	for _, w := range s.temporaryWindows {
		windows = append(windows, w)
	}
	s.temporaryMu.Unlock()
	for _, w := range windows {
		s.retireTemporaryWindow(w)
	}
}

// InvokePluginFlowerSurface binds the call to host-owned surface lifetime;
// neither an opaque conversation ID nor a plugin-supplied key grants access.
func (s *Service) InvokePluginFlowerSurface(ctx context.Context, meta *session.Meta, inv capability.Invocation, life context.Context) (any, error) {
	text := func(key string) string { v, _ := inv.Arguments[key].(string); return v }
	source := inv.Execution.ExecutionBinding
	if source.TargetMethod == "agent.conversation.threads" && life != nil {
		return s.surfaceThreadCatalog(ctx, meta, inv, life)
	}
	create := source.TargetMethod == "agent.conversation.open" && text("lifetime") == "temporary"
	id := text("conversation_id")
	if source.TargetMethod == "agent.conversation.locate" {
		id = text("id")
	}
	if !create && !strings.HasPrefix(id, "pft_") {
		return s.InvokePluginFlower(ctx, meta, inv)
	}
	if meta == nil || !meta.CanRead || s.pluginFlower == nil {
		return nil, pluginflower.ErrUnavailable
	}
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: source.PluginInstanceID}
	binding := text("binding_id")
	if _, err := s.pluginInvocationContext(ctx, meta, owner, binding, source); err != nil {
		return nil, err
	}
	k := temporaryWindowKey{owner, binding, source.SurfaceInstanceID, source.BridgeChannelID, meta.ChannelID}
	w, release, err := s.acquireTemporaryWindow(ctx, k, life, create)
	if err != nil {
		return nil, err
	}
	defer release()
	call, cancel := context.WithCancel(ctx)
	stop := context.AfterFunc(w.service.lifecycleCtx, cancel)
	defer func() { stop(); cancel() }()
	if !create {
		c, e := w.service.pluginFlower.Conversation(call, owner, binding, id)
		if errors.Is(e, pluginflower.ErrUnavailable) || e == nil && c.Lifecycle == "deleted" {
			if source.TargetMethod == "agent.conversation.close" {
				return pluginEmpty{}, nil
			}
			return nil, ErrPluginConversationClosed
		}
		if e != nil {
			return nil, e
		}
		if strings.HasPrefix(source.TargetMethod, "agent.conversation.client.") || source.TargetMethod == "agent.conversation.events.read" {
			call = context.WithValue(call, pluginConversationScopeKey{}, pluginConversationScope{Owner: owner, BindingID: binding, ConversationID: c.ID})
		}
	}
	result, err := w.service.InvokePluginFlower(call, meta, inv)
	// A close can race a delayed read. Do not release a result after the
	// original scope has ended; never infer closure from a transport error.
	if source.Effect == capability.EffectRead {
		if life.Err() != nil {
			return nil, ErrPluginConversationClosed
		}
		if c, e := w.service.pluginFlower.Conversation(ctx, owner, binding, id); e == nil && (c.Lifecycle == "deleted" || c.Lifecycle == "deleting") {
			return nil, ErrPluginConversationClosed
		} else if e != nil {
			return nil, e
		}
	}
	return result, err
}

// Trusted host dialogs have no plugin bridge. Restrict them to the original
// authenticated user, environment, session channel and exact conversation.
func (s *Service) temporaryDialog(ctx context.Context, meta *session.Meta, scope PluginFlowerConfigurationScope) (*Service, func(), error) {
	if meta == nil || !meta.CanRead {
		return nil, nil, pluginflower.ErrUnavailable
	}
	s.temporaryMu.Lock()
	defer s.temporaryMu.Unlock()
	for _, w := range s.temporaryWindows {
		if w.key.owner != (pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: scope.Installation}) || w.key.binding != scope.BindingID || w.life.Err() != nil || w.key.sessionChannel != meta.ChannelID {
			continue
		}
		c, err := w.service.pluginFlower.Conversation(ctx, w.key.owner, scope.BindingID, scope.ConversationID)
		if err != nil && !errors.Is(err, pluginflower.ErrUnavailable) {
			return nil, nil, err
		}
		if err == nil && c.Lifecycle != "deleted" && c.Lifecycle != "deleting" {
			w.uses.Add(1)
			return w.service, w.uses.Done, nil
		}
	}
	return nil, nil, ErrPluginConversationClosed
}

// Keep the ordinary semantic projection between bounded reads. Abandoned
// cursors release their observer; resuming an expired cursor gets a reset.
type temporaryEventCursor struct {
	cursor string
	reader *PluginFlowerEventSubscription
	idle   *time.Timer
}

func (s *Service) readTemporaryEvents(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, c pluginflower.Conversation, source capability.ExecutionBinding, after string) (any, error) {
	result := struct {
		Events []PluginFlowerEvent `json:"events"`
	}{[]PluginFlowerEvent{}}
	var reader *PluginFlowerEventSubscription
	if after != "" {
		s.mu.Lock()
		for _, sub := range s.flowerLiveSubscribers {
			p := sub.parkedEvents
			if p != nil && p.cursor == after && samePluginScope(ctx, sub.observerContext) && p.idle.Stop() {
				reader, sub.parkedEvents = p.reader, nil
				break
			}
		}
		s.mu.Unlock()
	}
	if reader == nil {
		live, end := context.WithCancel(context.WithoutCancel(ctx))
		stop := context.AfterFunc(s.lifecycleCtx, end)
		opening := context.AfterFunc(ctx, end)
		var err error
		reader, err = s.ObservePluginFlowerEvents(live, meta, owner, c.BindingID, c.ID, after, source)
		opening()
		if err != nil {
			stop()
			end()
			return nil, err
		}
		context.AfterFunc(reader.stream.stream.subscriber.observerContext, func() { stop(); end() })
	}
	bounded, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	event, err := reader.Next(bounded)
	if err == nil {
		result.Events = append(result.Events, *event)
		after = event.Cursor
	} else if errors.Is(err, ErrFlowerLiveSync) || errors.Is(err, io.EOF) {
		reader.Close()
		// The next read will receive a fresh baseline, even when an unrelated
		// conversation triggered a runtime-wide observation reset.
		return result, s.validatePluginFlowerResult(ctx, meta, owner, c.BindingID, source)
	} else if !errors.Is(err, context.DeadlineExceeded) || ctx.Err() != nil || after == "" {
		reader.Close()
		return nil, err
	}
	if err := s.validatePluginFlowerResult(ctx, meta, owner, c.BindingID, source); err != nil {
		reader.Close()
		return nil, err
	}
	s.mu.Lock()
	sub := reader.stream.stream.subscriber
	if !sub.closed {
		sub.parkedEvents = &temporaryEventCursor{after, reader, time.AfterFunc(30*time.Second, reader.Close)}
	}
	s.mu.Unlock()
	return result, nil
}
