package ai

import (
	"strings"

	flruntime "github.com/floegence/floret/v7/runtime"
)

type flowerFactsDispatch struct {
	service *Service
	pending []flruntime.ThreadUpdate
	refresh bool
	wake    chan struct{}
	done    chan struct{}
}

func newFlowerFactsDispatch(service *Service) *flowerFactsDispatch {
	dispatch := &flowerFactsDispatch{service: service, wake: make(chan struct{}, 1), done: make(chan struct{})}
	go dispatch.run()
	return dispatch
}

func (dispatch *flowerFactsDispatch) close() { close(dispatch.wake); <-dispatch.done }

func (dispatch *flowerFactsDispatch) signalLocked() {
	select {
	case dispatch.wake <- struct{}{}:
	default:
	}
}

func (dispatch *flowerFactsDispatch) resetLocked() {
	dispatch.pending = nil
	dispatch.refresh = true
	dispatch.signalLocked()
}

func (dispatch *flowerFactsDispatch) submit(update flruntime.ThreadUpdate) {
	service := dispatch.service
	service.mu.Lock()
	defer service.mu.Unlock()
	if service.serviceClosing || len(service.flowerLiveSubscribers) == 0 {
		return
	}
	if status, streaming := flowerStreamingWorkspaceStatus(update); streaming {
		for index := len(dispatch.pending) - 1; index >= 0; index-- {
			previous := dispatch.pending[index]
			if previous.ThreadID != update.ThreadID {
				continue
			}
			if prior, ok := flowerStreamingWorkspaceStatus(previous); ok && prior == status && previous.ViewVersion == update.BaseVersion {
				update.BaseVersion = previous.BaseVersion
				dispatch.pending[index] = update
				return
			}
			break
		}
	}
	if len(dispatch.pending) >= 64 {
		dispatch.resetLocked()
	}
	dispatch.pending = append(dispatch.pending, update)
	dispatch.signalLocked()
}

func (dispatch *flowerFactsDispatch) run() {
	defer close(dispatch.done)
	service := dispatch.service
	for range dispatch.wake {
		for {
			service.mu.Lock()
			if service.serviceClosing {
				service.mu.Unlock()
				return
			}
			if dispatch.refresh {
				dispatch.refresh = false
				clear(service.flowerSubagentBoundaryByThread)
				service.refreshFlowerFactsLocked("")
			}
			if len(dispatch.pending) == 0 {
				service.mu.Unlock()
				break
			}
			update := dispatch.pending[0]
			dispatch.pending[0] = flruntime.ThreadUpdate{}
			dispatch.pending = dispatch.pending[1:]
			service.mu.Unlock()
			service.handleFlowerRuntimeUpdate(update)
		}
	}
}

func (subscriber *flowerLiveSubscriber) requestFactsRefreshLocked(service *Service) {
	if subscriber.closed {
		return
	}
	clear(subscriber.workspaceFacts)
	kept := subscriber.queue[:0]
	for _, batch := range subscriber.queue {
		if strings.HasPrefix(batch.mailbox, "facts:") || strings.HasPrefix(batch.mailbox, "summary:") {
			releaseFlowerLiveBatchLocked(service, subscriber, batch)
			continue
		}
		kept = append(kept, batch)
	}
	clear(subscriber.queue[len(kept):])
	subscriber.queue = kept
	subscriber.factsRefreshPending = true
	wakeFlowerLiveSubscriberLocked(subscriber)
}
