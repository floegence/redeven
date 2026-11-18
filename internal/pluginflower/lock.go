package pluginflower

import (
	"context"
	"sync"
)

type bindingLock struct {
	token chan struct{}
	refs  int
}

// Lock orders canonical admission against profile changes and deletion. It
// covers only admission; it is never held during model or tool execution.
func (s *Store) Lock(ctx context.Context, owner Owner, id string) (func(), error) {
	if s.bindings != nil {
		return s.bindings.Lock(ctx, owner, id)
	}
	if _, err := s.Get(ctx, owner, id); err != nil {
		return nil, err
	}
	s.mu.Lock()
	lock := s.operations[id]
	if lock == nil {
		lock = &bindingLock{token: make(chan struct{}, 1)}
		lock.token <- struct{}{}
		s.operations[id] = lock
	}
	lock.refs++
	s.mu.Unlock()
	release := func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		lock.refs--
		if lock.refs == 0 {
			delete(s.operations, id)
		}
	}
	select {
	case <-ctx.Done():
		release()
		return nil, ctx.Err()
	case <-lock.token:
		return sync.OnceFunc(func() { lock.token <- struct{}{}; release() }), nil
	}
}
