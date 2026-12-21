package ai

import (
	"context"
	"database/sql"
	"errors"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/session"
)

func (s *Service) openFlowerReading(ctx, lifetime context.Context, meta *session.Meta, scope threadquery.Scope, id identity.ThreadID, request FlowerHistoryRequest) (flruntime.ThreadView, *FlowerHistoryWindow, *flruntime.ThreadUpdateSubscription, error) {
	var empty flruntime.ThreadView
	parent := request.ParentThreadID
	scope, err := flowerReadingScope(ctx, scope, id.String())
	if err != nil {
		return empty, nil, nil, err
	}
	var observation flruntime.ThreadReadingObservation
	var sub *flruntime.ThreadUpdateSubscription
	if request.CommittedOnly {
		reader, ok := s.threadRuntime.(flruntime.ThreadReadingOpener)
		if !ok {
			return empty, nil, nil, flruntime.ErrUnsupportedStoreCapability
		}
		observation.Committed, err = reader.OpenThread(ctx, scope, id, 40)
	} else {
		reader, ok := s.threadRuntime.(flruntime.ThreadReadingObserver)
		if !ok {
			return empty, nil, nil, flruntime.ErrUnsupportedStoreCapability
		}
		observation, sub, err = reader.ObserveReading(lifetime, scope, id, 40)
	}
	if err != nil {
		return empty, nil, nil, err
	}
	accepted := false
	defer func() {
		if !accepted && sub != nil {
			sub.Close()
		}
	}()
	head := observation.Committed
	if head.Page.ThreadID != id || parent != "" && head.ParentThreadID.String() != parent {
		return empty, nil, nil, sql.ErrNoRows
	}
	page, err := s.projectReadingPage(ctx, meta, head.Page, nil)
	if err != nil {
		return empty, nil, nil, err
	}
	summary := flruntime.ThreadSummary{ID: id, ParentThreadID: head.ParentThreadID, ParentTurnID: head.ParentTurnID, TaskName: head.TaskName, TaskDescription: head.TaskDescription, HostProfileRef: head.HostProfileRef, ForkMode: head.ForkMode,
		Title: head.Title, TitleStatus: head.TitleStatus, TitleGeneration: head.TitleGeneration, CreatedAt: head.CreatedAt, UpdatedAt: head.UpdatedAt, LastItemPreview: head.Preview, LastItemAt: head.PreviewAt,
		Activity: head.Activity, LastOutcome: head.LastOutcome, TurnID: head.TurnID, RunID: head.RunID, TurnKind: head.TurnKind, QueueCount: head.Queued}
	view := flruntime.ThreadView{ThreadID: id, ViewVersion: observation.ViewVersion, Activity: head.Activity, LastOutcome: head.LastOutcome, TurnID: head.TurnID, RunID: head.RunID, TurnKind: head.TurnKind,
		PauseCount: head.PauseCount, Pausing: head.Pausing, Items: observation.Drafts, Attention: head.Attention, Failure: head.Failure, Cancellation: head.Cancellation, RunProgress: head.RunProgress, Context: &flruntime.ThreadContextSnapshot{Policy: head.Policy, UsageTotals: head.UsageTotals}}
	window := &FlowerHistoryWindow{LeafID: page.LeafID, Summary: &summary, ReadingPage: &page, ReadingGeneration: page.Generation, PublicationRevision: head.Revision, TurnContent: head.TurnContent}
	window.ChildCount, window.hasStopCandidate = &head.ChildCount, head.HasStopCandidate
	window.QueuedCount = &head.Queued
	if facts := observation.Execution; facts != nil {
		view.PauseCount, view.Pausing = facts.PauseCount, facts.Pausing
		view.Attention, view.Cancellation, view.Failure, view.RunProgress = facts.Attention, facts.Cancellation, facts.Failure, facts.RunProgress
	}
	view.Goal = head.CurrentGoal
	if head.CurrentUsage != nil {
		view.Context = head.CurrentUsage
	}
	for set, controls := range head.ControlPages {
		if controls.Next != nil {
			if window.ControlContinuations == nil {
				window.ControlContinuations = make(map[flruntime.ThreadReadingControlSet]*flruntime.ThreadReadingControlCursor)
			}
			window.ControlContinuations[set] = controls.Next
		}
		switch set {
		case flruntime.ThreadReadingPending:
			view.Interactions = controls.Interactions
			if latest := head.LatestInput; latest != nil {
				filtered := view.Interactions[:0]
				for _, item := range view.Interactions {
					if item.Kind != flruntime.ThreadInteractionInput {
						filtered = append(filtered, item)
					}
				}
				view.Interactions = append(filtered, *latest)
			}
		case flruntime.ThreadReadingQueued:
			view.Queue = controls.Queued
		case flruntime.ThreadReadingRestored:
			view.RestoredInputs = controls.Restored
		}
	}
	summary.PauseCount, summary.Pausing = view.PauseCount, view.Pausing
	summary.Attention, summary.Cancellation, summary.Failure, summary.RunProgress = view.Attention, view.Cancellation, view.Failure, view.RunProgress
	_, settings, err := s.flowerHistoryAccess(ctx, meta, id.String())
	if err != nil {
		return empty, nil, nil, err
	}
	if parent != "" && settings.ParentThreadID != parent {
		return empty, nil, nil, sql.ErrNoRows
	}
	if settings.EndpointID != meta.EndpointID {
		s.limitSharedHistoryView(ctx, meta, &view)
		window.ChildCount, window.QueuedCount, window.ControlContinuations = nil, nil, nil
		window.hasStopCandidate, summary.QueueCount = false, 0
	} else {
		window.computerEvidence, err = s.flowerHistoryComputerEvidence(ctx, scope, view, window)
		if parent == "" && !request.CommittedOnly {
			window.computerEvidence = s.withComputerView(window.computerEvidence, view)
		}
		if err != nil {
			return empty, nil, nil, err
		}
	}
	window.canRetry = s.flowerViewRetry(ctx, meta, view)
	accepted = true
	return view, window, sub, nil
}

func (s *Service) installFlowerReading(ctx context.Context, meta *session.Meta, scope threadquery.Scope, request FlowerHistoryRequest, id identity.ThreadID, subscriber *flowerLiveSubscriber, interest *flowerHistoryInterest) (flruntime.ThreadView, *FlowerHistoryWindow, error) {
	observerCtx, cancel := context.WithCancel(subscriber.observerContext)
	stop := context.AfterFunc(ctx, cancel)
	current, window, sub, err := s.openFlowerReading(ctx, observerCtx, meta, scope, id, request)
	stopped := stop()
	if err != nil || !stopped {
		cancel()
		if sub != nil {
			sub.Close()
		}
		return flruntime.ThreadView{}, nil, errors.Join(err, ctx.Err())
	}
	liveWindow := *window
	liveWindow.ReadingPage = nil
	envelope := FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, ThreadID: id.String(), Current: &current, Window: &liveWindow, ReadingRevision: request.ReadingRevision}
	envelope.updateEvidence = window.computerEvidence
	if request.ParentThreadID != "" {
		envelope.ThreadID, envelope.SubagentCurrent, envelope.Current = request.ParentThreadID, &current, nil
	}
	batch := newFlowerLiveEncodedBatch(envelope)
	if batch.err != nil {
		cancel()
		sub.Close()
		return flruntime.ThreadView{}, nil, errors.Join(flruntime.ErrThreadUpdateInvalidated, batch.err)
	}
	s.mu.Lock()
	if subscriber.closed || s.serviceClosing || request.ReadingRevision <= max(interest.revision, interest.requested) {
		s.mu.Unlock()
		cancel()
		sub.Close()
		return flruntime.ThreadView{}, nil, context.Canceled
	}
	clearFlowerHistoryInterestLocked(s, subscriber, interest, request.ParentThreadID != "")
	interest.subscription, interest.cancel, interest.threadID, interest.reading = sub, cancel, id.String(), true
	interest.revision, interest.requested = request.ReadingRevision, request.ReadingRevision
	if !enqueueFlowerLiveSubscriberLocked(s, subscriber, batch) {
		clearFlowerHistoryInterestLocked(s, subscriber, interest, request.ParentThreadID != "")
		s.mu.Unlock()
		cancel()
		sub.Close()
		return flruntime.ThreadView{}, nil, ErrFlowerLiveSync
	}
	s.serviceWorkers.Add(1)
	s.mu.Unlock()
	s.observeFlowerHistoryInterest(observerCtx, meta, subscriber, interest, sub, id.String(), request.ParentThreadID)
	return current, window, nil
}
