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

func (s *Service) openFlowerReading(ctx, lifetime context.Context, meta *session.Meta, scope threadquery.Scope, id identity.ThreadID, parent string) (flruntime.ThreadView, *FlowerHistoryWindow, *flruntime.ThreadUpdateSubscription, error) {
	var empty flruntime.ThreadView
	reader, ok := s.threadRuntime.(flruntime.ThreadReadingObserver)
	if !ok {
		return empty, nil, nil, flruntime.ErrUnsupportedStoreCapability
	}
	scope, err := flowerReadingScope(ctx, scope, id.String())
	if err != nil {
		return empty, nil, nil, err
	}
	observation, sub, err := reader.ObserveReading(lifetime, scope, id, 40)
	if err != nil {
		return empty, nil, nil, err
	}
	accepted := false
	defer func() {
		if !accepted {
			sub.Close()
		}
	}()
	head := observation.Committed
	if head.Page.ThreadID != id || parent != "" && head.ParentThreadID.String() != parent {
		return empty, nil, nil, sql.ErrNoRows
	}
	page, err := boundedFlowerNodePage(head.Page)
	if err != nil {
		return empty, nil, nil, err
	}
	summary := flruntime.ThreadSummary{ID: id, ParentThreadID: head.ParentThreadID, ParentTurnID: head.ParentTurnID, TaskName: head.TaskName, TaskDescription: head.TaskDescription, HostProfileRef: head.HostProfileRef, ForkMode: head.ForkMode,
		Title: head.Title, TitleStatus: head.TitleStatus, TitleGeneration: head.TitleGeneration, CreatedAt: head.CreatedAt, UpdatedAt: head.UpdatedAt, LastItemPreview: head.Preview, LastItemAt: head.PreviewAt,
		Activity: head.Activity, LastOutcome: head.LastOutcome, TurnID: head.TurnID, RunID: head.RunID, TurnKind: head.TurnKind, QueueCount: head.Queued}
	view := flruntime.ThreadView{ThreadID: id, ViewVersion: observation.ViewVersion, Activity: head.Activity, LastOutcome: head.LastOutcome, TurnID: head.TurnID, RunID: head.RunID, TurnKind: head.TurnKind,
		Items: observation.Drafts, Attention: head.Attention, Context: &flruntime.ThreadContextSnapshot{Policy: head.Policy, UsageTotals: head.UsageTotals}}
	window := &FlowerHistoryWindow{LeafID: page.LeafID, Summary: &summary, ReadingPage: &page, ReadingGeneration: page.Generation, PublicationRevision: head.Revision}
	window.ChildCount, window.hasStopCandidate = &head.ChildCount, head.HasStopCandidate
	window.QueuedCount = &head.Queued
	if facts := observation.Execution; facts != nil {
		view.Attention, view.Cancellation, view.Failure, view.RunProgress = facts.Attention, facts.Cancellation, facts.Failure, facts.RunProgress
	} else if head.Activity == flruntime.ThreadActivityActive || head.Cancelling || head.FailureCode != "" {
		reader, ok := s.threadRuntime.(flruntime.ThreadSummaryReader)
		if !ok {
			return empty, nil, nil, flruntime.ErrUnsupportedStoreCapability
		}
		value, err := reader.Summary(ctx, id)
		if err != nil {
			return empty, nil, nil, err
		}
		if value.TurnID != head.TurnID || value.RunID != head.RunID || value.Activity != head.Activity || !value.UpdatedAt.Equal(head.UpdatedAt) {
			return empty, nil, nil, threadquery.ErrCursorInvalid
		}
		view.Attention, view.Cancellation, view.Failure, view.RunProgress = value.Attention, value.Cancellation, value.Failure, value.RunProgress
	}
	if head.Goal != nil {
		reader, ok := s.threadRuntime.(flruntime.ThreadReadingControlReader)
		if !ok {
			return empty, nil, nil, flruntime.ErrUnsupportedStoreCapability
		}
		view.Goal, err = reader.ReadPublishedGoal(ctx, scope, id, page.Generation, *head.Goal)
		if err != nil {
			return empty, nil, nil, err
		}
	}
	if head.Confirmed != nil || head.Estimate != nil {
		reader, ok := s.threadRuntime.(flruntime.ThreadReadingUsageReader)
		if !ok {
			return empty, nil, nil, flruntime.ErrUnsupportedStoreCapability
		}
		usage, err := reader.ReadPublishedUsage(ctx, scope, id, page.Generation, head.Revision)
		if err != nil {
			return empty, nil, nil, err
		}
		view.Context = &usage
	}
	for _, selection := range []struct {
		set   flruntime.ThreadReadingControlSet
		count int
	}{{flruntime.ThreadReadingPending, head.Pending}, {flruntime.ThreadReadingQueued, head.Queued}, {flruntime.ThreadReadingRestored, head.Restored}} {
		if selection.count == 0 {
			continue
		}
		reader, ok := s.threadRuntime.(flruntime.ThreadReadingControlPageReader)
		if !ok {
			return empty, nil, nil, flruntime.ErrUnsupportedStoreCapability
		}
		input := flruntime.ThreadReadingControlPageInput{ThreadReadingControlVersion: flruntime.ThreadReadingControlVersion{ThreadID: id, Generation: page.Generation, Revision: head.Revision, Set: selection.set}, Limit: 4}
		controls, err := reader.ReadPublishedControlPage(ctx, scope, input)
		if err != nil {
			return empty, nil, nil, err
		}
		if controls.Next != nil {
			if window.ControlContinuations == nil {
				window.ControlContinuations = make(map[flruntime.ThreadReadingControlSet]*flruntime.ThreadReadingControlCursor)
			}
			window.ControlContinuations[selection.set] = controls.Next
		}
		switch selection.set {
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
	window.computerEvidence, err = s.flowerHistoryComputerEvidence(ctx, scope, view, window)
	if err != nil {
		return empty, nil, nil, err
	}
	summary.Attention, summary.Cancellation, summary.Failure, summary.RunProgress = view.Attention, view.Cancellation, view.Failure, view.RunProgress
	_, settings, err := s.flowerHistoryAccess(ctx, meta, id.String())
	if err != nil {
		return empty, nil, nil, err
	}
	if parent != "" && settings.ParentThreadID != parent {
		return empty, nil, nil, sql.ErrNoRows
	}
	accepted = true
	return view, window, sub, nil
}

func (s *Service) installFlowerReading(ctx context.Context, meta *session.Meta, scope threadquery.Scope, request FlowerHistoryRequest, id identity.ThreadID, subscriber *flowerLiveSubscriber, interest *flowerHistoryInterest) (flruntime.ThreadView, *FlowerHistoryWindow, error) {
	observerCtx, cancel := context.WithCancel(subscriber.observerContext)
	stop := context.AfterFunc(ctx, cancel)
	current, window, sub, err := s.openFlowerReading(ctx, observerCtx, meta, scope, id, request.ParentThreadID)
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
	s.mu.Lock()
	if subscriber.closed || s.serviceClosing || request.ReadingRevision <= max(interest.revision, interest.requested) || batch.err != nil {
		s.mu.Unlock()
		cancel()
		sub.Close()
		return flruntime.ThreadView{}, nil, errors.Join(context.Canceled, batch.err)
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
