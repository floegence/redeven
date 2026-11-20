package session

import (
	"context"
	"sync"
)

type LocalActivation struct {
	done      chan struct{}
	once      sync.Once
	activated bool
}

func NewLocalActivation() *LocalActivation {
	return &LocalActivation{done: make(chan struct{})}
}

func (activation *LocalActivation) Settle(activated bool) {
	if activation != nil {
		activation.once.Do(func() {
			activation.activated = activated
			close(activation.done)
		})
	}
}

func (activation *LocalActivation) Done() <-chan struct{} { return activation.done }

func (activation *LocalActivation) Wait(ctx context.Context) bool {
	select {
	case <-activation.done:
		return activation.activated && ctx.Err() == nil
	case <-ctx.Done():
		return false
	}
}
