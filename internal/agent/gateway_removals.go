package agent

import (
	"context"
	"time"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/gatewaymembership"
)

type gatewayRemovalWorker struct {
	wake   chan struct{}
	cancel context.CancelFunc
	done   chan struct{}
}

// RetryGatewayRemovals wakes only the outbox. It never restarts a live attachment.
func (a *Agent) RetryGatewayRemovals() {
	a.gatewayMember.mu.Lock()
	defer a.gatewayMember.mu.Unlock()
	if cfg := a.remoteConfigSnapshot(); cfg != nil && len(cfg.GatewayRemovalOutbox) > 0 && a.gatewayMember.ctx != nil {
		a.startGatewayRemovalsLocked()
	}
}

func (a *Agent) startGatewayRemovalsLocked() {
	worker := a.gatewayMember.removals
	if worker != nil {
		select {
		case <-worker.done:
		default:
			select {
			case worker.wake <- struct{}{}:
			default:
			}
			return
		}
	}
	ctx, cancel := context.WithCancel(a.gatewayMember.ctx)
	worker = &gatewayRemovalWorker{wake: make(chan struct{}, 1), cancel: cancel, done: make(chan struct{})}
	a.gatewayMember.removals = worker
	go func() {
		defer close(worker.done)
		delay := time.Second
		for ctx.Err() == nil {
			cfg := a.remoteConfigSnapshot()
			if cfg == nil {
				return
			}
			pending := false
			for _, item := range cfg.GatewayRemovalOutbox {
				if ctx.Err() != nil {
					return
				}
				attempt, finish := context.WithTimeout(ctx, 20*time.Second)
				err := item.Deliver(attempt)
				finish()
				if err != nil || a.acknowledgeGatewayRemoval(item) != nil {
					pending = true
				}
			}
			var retry <-chan time.Time
			if pending {
				retry = time.After(delay)
			}
			select {
			case <-ctx.Done():
				return
			case <-worker.wake:
				delay = time.Second
			case <-retry:
				delay = min(delay*2, 5*time.Minute)
			}
		}
	}()
}

func (a *Agent) acknowledgeGatewayRemoval(item gatewaymembership.RemovalDelivery) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.cfg == nil {
		return gatewaymembership.ErrState
	}
	next := a.cfg.AcknowledgeGatewayRemoval(item)
	if next == nil {
		return nil
	}
	if err := config.SaveConnection(a.configPath, next); err != nil {
		return err
	}
	a.setRemoteConfigLocked(next)
	return nil
}
