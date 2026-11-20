package ai

import (
	"context"
	"errors"
)

var errComputerUseDisabled = errors.New("computer use is disabled")

func (s *Service) publishComputerSettingChanged() {
	s.publishWorkspaceInvalidation(FlowerLiveStreamSettingsChanged)
	s.temporaryMu.Lock()
	defer s.temporaryMu.Unlock()
	for _, window := range s.temporaryWindows {
		if window.service != nil {
			window.service.publishWorkspaceInvalidation(FlowerLiveStreamSettingsChanged)
		}
	}
}

func (s *Service) cancelDisabledComputerOperationsLocked() []chan struct{} {
	var draining []chan struct{}
	if !s.cfg.IsComputerUseEnabled() {
		for done, cancel := range s.computerOperations {
			cancel()
			draining = append(draining, done)
		}
	}
	return draining
}

func (s *Service) computerUseEnabled() bool {
	if s.temporaryParent != nil {
		return s.temporaryParent.computerUseEnabled()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.cfg.IsComputerUseEnabled()
}

func (s *Service) beginComputerOperation(ctx context.Context) (context.Context, func(), error) {
	if s.temporaryParent != nil {
		return s.temporaryParent.beginComputerOperation(ctx)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.cfg.IsComputerUseEnabled() {
		return nil, nil, errComputerUseDisabled
	}
	if err := ctx.Err(); err != nil {
		return nil, nil, err
	}
	if s.computerOperations == nil {
		s.computerOperations = make(map[chan struct{}]context.CancelFunc)
	}
	done := make(chan struct{})
	ctx, cancel := context.WithCancel(ctx)
	s.computerOperations[done] = cancel
	return ctx, func() {
		cancel()
		s.mu.Lock()
		delete(s.computerOperations, done)
		close(done)
		s.mu.Unlock()
	}, nil
}
