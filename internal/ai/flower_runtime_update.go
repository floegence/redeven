package ai

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/observation"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/logsafe"
	"github.com/floegence/redeven/internal/session"
)

// The actor owns cadence and mutations. This pump routes facts and changes;
// it never constructs a second current view or compares historical content.
func (s *Service) startFlowerRuntimeViewPump() error {
	if s == nil || s.threadRuntime == nil || s.lifecycleCtx == nil {
		return errors.New("Redi runtime update pump is unavailable")
	}
	source, ok := s.threadRuntime.(flruntime.ThreadFactsSource)
	if !ok {
		return errors.New("published Floret ThreadFactsSource contract is unavailable")
	}
	s.mu.Lock()
	if s.serviceClosing {
		s.mu.Unlock()
		return errors.New("Redi service is closing")
	}
	if s.flowerRuntimePumpRunning {
		s.mu.Unlock()
		return errors.New("Redi runtime update pump is already running")
	}
	subscription, err := source.SubscribeFacts(s.lifecycleCtx)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	s.flowerRuntimePumpRunning = true
	s.flowerSubagentRefreshPending = make(map[string]string)
	s.flowerSubagentRefreshWake = make(chan struct{}, 1)
	s.serviceWorkers.Add(1)
	go s.runFlowerSubagentRefreshes()
	s.serviceWorkers.Add(1)
	s.mu.Unlock()
	go func() {
		defer s.serviceWorkers.Done()
		dispatch := newFlowerFactsDispatch(s)
		defer dispatch.close()
		recoveries := make(chan context.Context, 1)
		recoveryDone := make(chan struct{})
		go func() {
			defer close(recoveryDone)
			for ctx := range recoveries {
				if ctx.Err() == nil {
					s.reconcileFlowerRuntimeRecovery(ctx)
				}
			}
		}()
		var stopRecovery context.CancelFunc
		defer func() {
			if stopRecovery != nil {
				stopRecovery()
			}
			close(recoveries)
			<-recoveryDone
		}()
		defer func() { s.mu.Lock(); s.flowerRuntimePumpRunning = false; s.mu.Unlock() }()
		defer func() {
			if subscription != nil {
				subscription.Close()
			}
		}()
		for {
			update, nextErr := subscription.Next(s.lifecycleCtx)
			if nextErr == nil {
				s.reconcileFlowerRuntimeFacts(update)
				dispatch.submit(update)
				continue
			}
			subscription.Close()
			if s.lifecycleCtx.Err() != nil {
				return
			}
			if stopRecovery != nil {
				stopRecovery()
				stopRecovery = nil
				select {
				case <-recoveries:
				default:
				}
			}
			if s.log != nil {
				s.log.Warn("ai: re-establish Floret thread updates", "overflow", errors.Is(nextErr, flruntime.ErrThreadUpdateOverflow), "invalidated", errors.Is(nextErr, flruntime.ErrThreadUpdateInvalidated))
			}
			for delay := 100 * time.Millisecond; ; delay = min(2*delay, 10*time.Second) {
				subscription, err = source.SubscribeFacts(s.lifecycleCtx)
				if err == nil {
					s.mu.Lock()
					dispatch.resetLocked()
					s.mu.Unlock()
					if s.log != nil {
						s.log.Info("ai: rebound Floret thread updates")
					}
					ctx, cancel := context.WithCancel(s.lifecycleCtx)
					stopRecovery = cancel
					recoveries <- ctx
					break
				}
				if errors.Is(err, flruntime.ErrHostClosed) {
					return
				}
				if s.log != nil && delay == 100*time.Millisecond {
					s.log.Warn("ai: Floret facts registration unavailable")
				}
				timer := time.NewTimer(delay)
				select {
				case <-s.lifecycleCtx.Done():
					timer.Stop()
					return
				case <-timer.C:
				}
			}
		}
	}()
	return nil
}

// Rebind first, then read authoritative cleanup facts. This is a recovery
// boundary, never part of text publication or a second lifecycle state.
func (s *Service) reconcileFlowerRuntimeRecovery(ctx context.Context) {
	reader, ok := s.threadRuntime.(flruntime.ThreadSummaryReader)
	if !ok {
		if s.log != nil {
			s.log.Error("ai: Floret summary recovery capability unavailable")
		}
		return
	}
	ids := map[string]struct{}{}
	pluginWatches := make(map[string]*pluginExecutionWatch)
	if b := s.sharing; b != nil {
		b.mu.Lock()
		for id := range b.tasks {
			ids[id] = struct{}{}
		}
		b.mu.Unlock()
	}
	accountTurns := make(map[string]identity.TurnID)
	leases := make(map[string]map[string]*aiWorkloadLease)
	s.mu.Lock()
	interactive := make(map[string]*interactiveTurn)
	for id, t := range s.interactiveTurns {
		ids[id] = struct{}{}
		interactive[id] = t
	}
	for id, watch := range s.pluginExecutionWatches {
		pluginWatches[id] = watch
		ids[id] = struct{}{}
	}
	s.mu.Unlock()
	s.pluginApprovalsMu.Lock()
	for key := range s.pluginApprovals {
		ids[key.Thread] = struct{}{}
	}
	s.pluginApprovalsMu.Unlock()
	s.accountMu.Lock()
	for id, watch := range s.accountTasks {
		accountTurns[id] = watch.turnID
		ids[id] = struct{}{}
	}
	s.accountMu.Unlock()
	s.workloadMu.Lock()
	for key, lease := range s.workloadLeases {
		if lease.accepted && lease.threadID != "" {
			ids[lease.threadID] = struct{}{}
			if leases[lease.threadID] == nil {
				leases[lease.threadID] = make(map[string]*aiWorkloadLease)
			}
			leases[lease.threadID][key] = lease
		}
	}
	s.workloadMu.Unlock()
	computer, _ := s.targetToolExecutor.(*ComputerUseRuntime)
	controls := map[string][]string{}
	if computer != nil {
		computer.mu.RLock()
		for _, control := range computer.controls {
			control.mu.Lock()
			if control.threadID != "" {
				ids[control.threadID] = struct{}{}
				controls[control.threadID] = append(controls[control.threadID], control.runID)
			}
			control.mu.Unlock()
		}
		computer.mu.RUnlock()
	}
	for delay := time.Second; len(ids) > 0; delay = min(2*delay, 30*time.Second) {
		for id := range ids {
			if ctx.Err() != nil {
				return
			}
			readCtx, cancel := context.WithTimeout(ctx, s.persistTimeout())
			summary, err := reader.Summary(readCtx, identity.ThreadID(id))
			cancel()
			if ctx.Err() != nil {
				return
			}
			if errors.Is(err, flruntime.ErrThreadNotFound) {
				summary = flruntime.ThreadSummary{ID: identity.ThreadID(id), Activity: flruntime.ThreadActivityIdle}
			} else if err != nil || summary.ID.String() != id {
				if delay == time.Second && s.log != nil {
					s.log.Warn("ai: Redi recovery summary pending", "thread_id", logsafe.Text(id, 256))
				}
				continue
			}
			delete(ids, id)
			if delay > time.Second && s.log != nil {
				s.log.Info("ai: Redi recovery summary resolved", "thread_id", logsafe.Text(id, 256))
			}
			idle := summary.Activity == flruntime.ThreadActivityIdle
			if t := interactive[id]; t != nil && (idle || summary.TurnID.String() != t.turn || summary.Cancellation != nil) {
				s.releaseInteractiveTurn(id, t.turn, t)
			}
			if b := s.sharing; b != nil {
				b.mu.Lock()
				if t, exists := b.tasks[id]; exists {
					if idle || t.turn != summary.TurnID.String() || summary.Cancellation != nil {
						b.endLocked(t)
					}
				}
				b.mu.Unlock()
			}
			if idle && summary.QueueCount == 0 {
				var released []*aiWorkloadLease
				s.workloadMu.Lock()
				for key, lease := range leases[id] {
					if s.workloadLeases[key] == lease {
						delete(s.workloadLeases, key)
						released = append(released, lease)
					}
				}
				s.resumeMediaSweepLocked()
				s.workloadMu.Unlock()
				for _, lease := range released {
					lease.Release()
				}
			}
			s.reconcilePluginApprovalEvidence(flruntime.ThreadUpdate{ThreadID: summary.ID, TurnID: summary.TurnID,
				Facts: flruntime.ThreadRuntimeFacts{Activity: summary.Activity, Attention: summary.Attention, LastOutcome: summary.LastOutcome}})
			s.mu.Lock()
			if watch := s.pluginExecutionWatches[id]; watch != nil && watch == pluginWatches[id] && (watch.turn != summary.TurnID || idle && summary.Attention.ApprovalCount == 0 && summary.Attention.InputCount == 0) {
				watch.stop()
				delete(s.pluginExecutionWatches, id)
			}
			s.mu.Unlock()
			s.accountMu.Lock()
			if watch, exists := s.accountTasks[id]; exists && watch.turnID == accountTurns[id] && (watch.turnID != summary.TurnID || idle) {
				watch.stop()
				delete(s.accountTasks, id)
			}
			s.accountMu.Unlock()
			for _, run := range controls[id] {
				if summary.Activity == flruntime.ThreadActivityIdle || run != summary.RunID.String() {
					computer.releaseComputerControl(id, run)
				}
			}
		}
		if len(ids) == 0 {
			return
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

func (s *Service) reconcileFlowerRuntimeFacts(update flruntime.ThreadUpdate) {
	if update.Facts.Activity == flruntime.ThreadActivityIdle || update.Facts.Cancellation != nil {
		s.releaseInteractiveTurn(update.ThreadID.String(), update.TurnID.String(), nil)
		s.sharing.release(update.ThreadID.String(), update.TurnID.String())
	}
	threadID := update.ThreadID.String()
	if update.Facts.Activity == flruntime.ThreadActivityIdle {
		if computer, ok := s.targetToolExecutor.(*ComputerUseRuntime); ok {
			computer.releaseComputerControl(threadID, update.RunID.String())
		}
	}
	s.reconcileAccountWatches(threadID, update.TurnID, update.Facts.Activity)
	s.reconcilePluginExecutionExpiry(update)
	s.reconcilePluginApprovalEvidence(update)
	if update.Facts.Activity == flruntime.ThreadActivityActive {
		s.workloadMu.Lock()
		s.yieldMediaSweepLocked()
		s.workloadMu.Unlock()
	}
	s.reconcileAIWorkloadLeases(threadID, update.Facts.Activity, update.Facts.QueueCount)
}

func (s *Service) handleFlowerRuntimeUpdate(update flruntime.ThreadUpdate) {
	threadID := strings.TrimSpace(update.ThreadID.String())
	if threadID == "" {
		return
	}
	if s.threadsDB == nil {
		return
	}
	lookupCtx, cancel := context.WithTimeout(s.lifecycleCtx, s.persistTimeout())
	endpointID, parentID, err := s.resolveFlowerRuntimeRoute(lookupCtx, threadID)
	cancel()
	if err != nil {
		if s.log != nil && !errors.Is(err, context.Canceled) {
			s.log.Warn("ai: resolve Redi runtime update owner", "thread_id", logsafe.Text(threadID, 256), "error", err)
		}
		s.refreshFlowerFacts("")
		return
	}
	s.broadcastFlowerRuntimeUpdate(endpointID, parentID, update)
	if s.flowerLiveSubscriberCount(endpointID) != 0 {
		boundary := update.RunID.String() + "\x1f" + flowerSubagentFactsBoundary(update.TurnID.String(), update.Facts)
		s.mu.Lock()
		if s.flowerSubagentBoundaryByThread == nil {
			s.flowerSubagentBoundaryByThread = make(map[string]string)
		}
		changed := s.flowerSubagentBoundaryByThread[threadID] != boundary
		s.flowerSubagentBoundaryByThread[threadID] = boundary
		s.mu.Unlock()
		if changed {
			s.scheduleFlowerSubagentsPatch(endpointID, threadID)
		}
	}
}

type flowerWorkspaceStreamStatus struct {
	observed     bool
	turn         identity.TurnID
	run          identity.RunID
	kind         flruntime.TurnKind
	attention    flruntime.AttentionSummary
	queued       int
	phase        flruntime.ThreadRunPhase
	request      identity.LogicalRequestID
	attempt      string
	epoch        int
	requestStart time.Time
	firstOutput  time.Time
	transport    observation.ProviderTransportProgress
	hasTransport bool
}

func flowerStreamingWorkspaceStatus(update flruntime.ThreadUpdate) (flowerWorkspaceStreamStatus, bool) {
	facts := update.Facts
	if facts.Activity != flruntime.ThreadActivityActive || facts.Cancellation != nil || facts.Failure != nil || facts.LastOutcome != nil {
		return flowerWorkspaceStreamStatus{}, false
	}
	status := flowerWorkspaceStreamStatus{turn: update.TurnID, run: update.RunID, kind: facts.TurnKind, attention: facts.Attention, queued: facts.QueueCount}
	progress := facts.RunProgress
	if progress == nil || progress.Phase != flruntime.ThreadRunPhaseStreaming || progress.Retry != nil || progress.Compaction != nil || progress.Request == nil || update.TurnID == "" || update.RunID == "" {
		return flowerWorkspaceStreamStatus{}, false
	}
	status.phase = progress.Phase
	if progress.Transport != nil {
		status.hasTransport = true
		status.transport = *progress.Transport
	}
	request := progress.Request
	status.request, status.attempt, status.epoch = request.LogicalRequestID, request.AttemptID, request.AttemptEpoch
	status.requestStart = request.StartedAt
	if request.FirstOutputAt != nil {
		status.firstOutput = *request.FirstOutputAt
	}
	return status, true
}

func (subscriber *flowerLiveSubscriber) workspaceStatus(threadID identity.ThreadID, status flowerWorkspaceStreamStatus) flowerWorkspaceStreamStatus {
	status.observed = subscriber.history.threadID == threadID.String() && subscriber.history.subscription != nil && subscriber.history.revision != 0 && subscriber.history.pending == nil
	return status
}

func (s *Service) needsFlowerWorkspaceFacts(endpointID, parentID string, threadID identity.ThreadID, status flowerWorkspaceStreamStatus, streaming bool) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	visibility := s.flowerRuntimeVisibilityByThread[threadID.String()]
	for _, subscriber := range s.flowerLiveSubscribers {
		if subscriber.closed {
			continue
		}
		if side, scoped := sideSessionFromContext(subscriber.observerContext); scoped {
			if side.child != threadID.String() || side.storageEndpoint != endpointID {
				continue
			}
		} else if visibility.sideParent != "" || subscriber.endpointID != endpointID && !(endpointID == session.LocalEnvironmentEndpoint && parentID == "" && subscriber.sharedHistoryMeta != nil) {
			continue
		}
		if previous, ok := subscriber.workspaceFacts[threadID]; !streaming || !ok || previous != subscriber.workspaceStatus(threadID, status) {
			return true
		}
	}
	return false
}

func (s *Service) broadcastFlowerRuntimeUpdate(endpointID, parentID string, update flruntime.ThreadUpdate) {
	status, streaming := flowerStreamingWorkspaceStatus(update)
	if !s.needsFlowerWorkspaceFacts(endpointID, parentID, update.ThreadID, status, streaming) {
		return
	}
	audience, ok := s.pluginEventAudience(update.ThreadID.String())
	if !ok {
		s.refreshFlowerFacts(endpointID)
		return
	}
	sharedRoot := parentID == "" && s.sharedHistoryEvent(endpointID, update.ThreadID.String(), audience)
	// Global observation carries facts only. Reading subscriptions own all
	// presentation and pending controls, including the open child panel.
	facts := update
	facts.Window, facts.Items, facts.ItemOrder = nil, nil, nil
	facts.Context, facts.Goal, facts.ParentEvents = nil, nil, nil
	facts.Turns, facts.Queue, facts.Interactions = nil, nil, nil
	facts.RestoredInputs, facts.ToolCallPreviews = nil, nil
	batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, ThreadID: update.ThreadID.String(), Update: &facts, FactsOnly: true})
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, subscriber := range s.flowerLiveSubscribers {
		if subscriber.receivesThreadEvent(endpointID, audience, sharedRoot) {
			if streaming {
				status := subscriber.workspaceStatus(update.ThreadID, status)
				if previous, ok := subscriber.workspaceFacts[update.ThreadID]; ok && previous == status {
					continue
				}
				if subscriber.workspaceFacts == nil {
					subscriber.workspaceFacts = make(map[identity.ThreadID]flowerWorkspaceStreamStatus)
				}
				if len(subscriber.workspaceFacts) >= 256 {
					clear(subscriber.workspaceFacts)
				}
				subscriber.workspaceFacts[update.ThreadID] = status
			} else {
				delete(subscriber.workspaceFacts, update.ThreadID)
			}
			enqueueFlowerLiveSubscriberLocked(s, subscriber, batch)
		}
	}
}

// One worker owns inventory reads. Only dirty thread identities are retained;
// repeated boundaries coalesce without spawning goroutines or retaining views.
func (s *Service) scheduleFlowerSubagentsPatch(endpointID, parentID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.serviceClosing || s.flowerSubagentRefreshWake == nil || s.flowerLiveSubscribersByEndpoint[endpointID] == 0 {
		return
	}
	if _, exists := s.flowerSubagentRefreshPending[parentID]; !exists && len(s.flowerSubagentRefreshPending) >= 64 {
		s.refreshFlowerFactsLocked(endpointID)
		return
	}
	s.flowerSubagentRefreshPending[parentID] = endpointID
	select {
	case s.flowerSubagentRefreshWake <- struct{}{}:
	default:
	}
}

func (s *Service) runFlowerSubagentRefreshes() {
	defer s.serviceWorkers.Done()
	for {
		select {
		case <-s.lifecycleCtx.Done():
			return
		case <-s.flowerSubagentRefreshWake:
		}
		for {
			s.mu.Lock()
			var parentID, endpointID string
			for parent, endpoint := range s.flowerSubagentRefreshPending {
				parentID, endpointID = parent, endpoint
				delete(s.flowerSubagentRefreshPending, parent)
				break
			}
			s.mu.Unlock()
			if parentID == "" {
				break
			}
			if s.flowerLiveSubscriberCount(endpointID) == 0 {
				continue
			}
			ctx, cancel := context.WithTimeout(s.lifecycleCtx, s.persistTimeout())
			s.refreshFlowerTreeBoundary(ctx, endpointID, parentID)
			cancel()
		}
	}
}

// The direct parent receives its child list. Only readers with an active
// interest in an ancestor receive its independently authorized Stop scope.
func (s *Service) refreshFlowerTreeBoundary(ctx context.Context, endpoint, changed string) {
	seen := map[string]bool{}
	for id := changed; id != "" && !seen[id]; {
		seen[id] = true
		owner, parent, err := s.resolveFlowerRuntimeRoute(ctx, id)
		if err != nil || owner != endpoint {
			return
		}
		if id == changed && parent != "" {
			if err := s.publishFlowerChildChange(ctx, endpoint, parent, changed); err != nil {
				s.handleCanonicalThreadSummaryFailure(endpoint, parent, err)
				return
			}
		}
		s.publishFlowerStopScope(ctx, endpoint, id)
		id = parent
	}
}

func (s *Service) publishFlowerStopScope(ctx context.Context, endpoint, id string) {
	s.mu.Lock()
	var readers []*flowerLiveSubscriber
	for _, r := range s.flowerLiveSubscribers {
		if !r.closed && r.canStop && r.endpointID == endpoint && r.history.threadID == id {
			readers = append(readers, r)
		}
	}
	s.mu.Unlock()
	for _, r := range readers {
		readCtx := ctx
		if scope, ok := pluginScope(r.observerContext); ok {
			readCtx = context.WithValue(ctx, pluginConversationScopeKey{}, scope)
		}
		meta := session.Meta{UserPublicID: r.userPublicID, EndpointID: endpoint, NamespacePublicID: r.namespacePublicID, CanRead: true, CanWrite: true, CanExecute: true}
		scope, err := s.flowerStopScope(readCtx, &meta, identity.ThreadID(id))
		if err != nil {
			s.handleCanonicalThreadSummaryFailure(endpoint, id, err)
			return
		}
		batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, ThreadID: id, StopScope: scope})
		s.mu.Lock()
		if !r.closed && r.history.threadID == id {
			enqueueFlowerLiveSubscriberLocked(s, r, batch)
		}
		s.mu.Unlock()
	}
}
