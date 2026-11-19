package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
)

// RevalidatePluginFlowerExecutions is a host lifecycle wake-up, not an authority
// grant. It reads current platform and canonical state before cancelling any
// work, so a delayed audit notification cannot cancel newly authorized work.
func (s *Service) RevalidatePluginFlowerExecutions(ctx context.Context, installation string) error {
	if s == nil || s.pluginFlower == nil || s.threadRuntime == nil {
		return nil
	}
	s.revalidatePluginUploads(ctx, installation)
	s.mu.Lock()
	shared := make(map[string]*pluginExecutionWatch)
	for thread, w := range s.pluginExecutionWatches {
		if w.validate != nil && (installation == "" || w.sharedInstallation == installation) {
			shared[thread] = w
		}
	}
	s.mu.Unlock()
	for thread, watch := range shared {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if watch.validate(ctx) != nil {
			s.expirePluginExecution(ctx, thread, watch)
		}
	}
	var failures []error
	s.temporaryMu.Lock()
	var windows []*temporaryWindow
	for _, w := range s.temporaryWindows {
		if installation == "" || w.key.owner.Installation == installation {
			w.uses.Add(1)
			windows = append(windows, w)
		}
	}
	s.temporaryMu.Unlock()
	for _, w := range windows {
		failures = append(failures, w.service.RevalidatePluginFlowerExecutions(ctx, installation))
		w.uses.Done()
	}
	// Idle observers are just as authority-bound as active turns. A revocation
	// must wake a blocked read rather than wait for the next model event.
	type observer struct {
		binding  string
		validate func(context.Context) error
	}
	observers := []observer{}
	s.mu.Lock()
	for _, sub := range s.flowerLiveSubscribers {
		if scope, ok := pluginScope(sub.observerContext); ok && sub.pluginValidate != nil && (installation == "" || scope.Owner.Installation == installation) {
			observers = append(observers, observer{scope.BindingID, sub.pluginValidate})
		}
	}
	s.mu.Unlock()
	for _, sub := range observers {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if sub.validate(ctx) != nil {
			s.closePluginConversationObservers(sub.binding)
			s.closePluginUploads(sub.binding)
		}
	}
	roots, err := s.threadRuntime.List(ctx, flruntime.ThreadScope{})
	if err != nil {
		return err
	}
	for _, root := range roots {
		binding, _, err := s.pluginThreadOwner(ctx, root.ID.String())
		if errors.Is(err, pluginflower.ErrUnavailable) {
			continue
		}
		if err != nil {
			failures = append(failures, err)
			continue
		}
		if installation != "" && binding.Owner.Installation != installation {
			continue
		}
		if err := s.revalidatePluginConversationTree(ctx, binding, root.ID); err != nil {
			failures = append(failures, err)
		}
	}
	return errors.Join(failures...)
}
func (s *Service) revalidatePluginConversationTree(ctx context.Context, binding pluginflower.Binding, id identity.ThreadID) error {
	current, err := s.threadRuntime.View(ctx, id)
	if err != nil {
		return err
	}
	if current.TurnID != "" && (current.Activity != flruntime.ThreadActivityIdle || current.Attention.ApprovalCount > 0 || current.Attention.InputCount > 0) {
		authority, err := s.threadsDB.GetExecutionAuthorityByTurn(ctx, id.String(), current.TurnID.String())
		if err != nil {
			return err
		}
		valid := false
		if authority != nil {
			var frozen frozenExecutionConfig
			if err := json.Unmarshal([]byte(authority.ExecutionConfigJSON), &frozen); err != nil {
				return err
			}
			if frozen.Plugin != nil && frozen.Plugin.BindingID == binding.ID {
				meta := sessionMetaFromExecutionAuthority(authority)
				_, err := s.preparePluginFlowerRun(ctx, &meta, id.String(), authority.RequestKey)
				valid = err == nil
			}
		}
		if !valid {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			_, err := s.threadRuntime.Cancel(ctx, flruntime.CancelInput{ThreadID: id, ExpectedTurnID: current.TurnID, ExpectedRunID: current.RunID, RequestKey: flruntime.RequestKey(fmt.Sprintf("plugin-revoke:%s:%s:%d", current.TurnID, current.RunID, binding.Revision)), Mode: flruntime.CancelModeImmediate, IncludeDescendants: true})
			s.closePluginConversationObservers(binding.ID)
			s.closePluginUploads(binding.ID)
			return err
		}
	}
	children, err := s.threadRuntime.List(ctx, flruntime.ThreadScope{ParentID: &id})
	if err != nil {
		return err
	}
	var failures []error
	for _, child := range children {
		if err := s.revalidatePluginConversationTree(ctx, binding, child.ID); err != nil {
			failures = append(failures, err)
		}
	}
	return errors.Join(failures...)
}
