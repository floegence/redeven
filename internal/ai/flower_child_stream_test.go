package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
)

func childStreamSubscriber() *flowerLiveSubscriber {
	return &flowerLiveSubscriber{endpointID: "endpoint", observerContext: context.Background(), wake: make(chan struct{}, 1)}
}

func childStreamFixture() (*Service, *flowerLiveSubscriber) {
	subscriber := childStreamSubscriber()
	return &Service{flowerLiveSubscribers: map[uint64]*flowerLiveSubscriber{1: subscriber}, flowerLiveSubscribersByEndpoint: map[string]int{"endpoint": 1}}, subscriber
}

func childStreamUpdate(thread int, version uint64) flruntime.ThreadUpdate {
	return flruntime.ThreadUpdate{ThreadID: identity.ThreadID(fmt.Sprintf("child-%d", thread)), RunID: "run", TurnID: "turn", BaseVersion: version - 1, ViewVersion: version,
		Facts: flruntime.ThreadRuntimeFacts{Activity: flruntime.ThreadActivityActive, RunProgress: &flruntime.ThreadRunProgress{Phase: flruntime.ThreadRunPhaseStreaming,
			Request: &flruntime.ProviderRequestProgress{LogicalRequestID: "request", AttemptID: "attempt", AttemptEpoch: 1, StartedAt: time.Unix(1, 0).UTC(), EstimatedOutputTokens: int64(version)}}}}
}

func TestFlowerChildStreamsOnlyDeliverChangedWorkspaceStatus(t *testing.T) {
	service, subscriber := childStreamFixture()
	for version := uint64(1); version <= 40; version++ {
		for thread := range 8 {
			parent := "five"
			if thread >= 5 {
				parent = "three"
			}
			service.broadcastFlowerRuntimeUpdate("endpoint", parent, childStreamUpdate(thread, version))
		}
	}
	if len(subscriber.queue) != 8 {
		update := childStreamUpdate(0, 1)
		batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, ThreadID: update.ThreadID.String(), Update: &update, FactsOnly: true})
		t.Fatalf("workspace batches = %d, closed=%v, error=%v, encoding=%v", len(subscriber.queue), subscriber.closed, subscriber.closeErr, batch.err)
	}
	for _, batch := range subscriber.queue {
		var envelope FlowerLiveStreamEnvelope
		if err := json.Unmarshal(batch.data, &envelope); err != nil || !envelope.FactsOnly || envelope.Update.ViewVersion != 1 {
			t.Fatalf("replaced initial status: %s", batch.data)
		}
	}
	late := childStreamSubscriber()
	service.flowerLiveSubscribers[2] = late
	service.flowerLiveSubscribersByEndpoint["endpoint"]++
	update := childStreamUpdate(0, 41)
	service.broadcastFlowerRuntimeUpdate("endpoint", "five", update)
	if len(late.queue) != 1 {
		t.Fatal("late subscriber missed current status")
	}
	for _, change := range []func(){
		func() { update.Facts.RunProgress.Request.AttemptEpoch++ },
		func() { update.Facts.Attention.InputCount++ },
		func() { update.Facts.Attention.ApprovalCount++ },
		func() { update.Facts.QueueCount++ },
		func() {
			update.Facts.Cancellation = &flruntime.ThreadCancellation{ThreadID: update.ThreadID, TurnID: update.TurnID, RunID: update.RunID, Mode: flruntime.CancelModeGraceful, Source: "user_stop", RequestedAt: time.Unix(2, 0).UTC()}
		},
		func() {
			update.Facts.Activity = flruntime.ThreadActivityIdle
			update.Facts.RunProgress = nil
			update.Facts.Cancellation = nil
			update.Facts.Failure = &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEffectOutcomeUnknown, Message: "failed"}
		},
	} {
		change()
		update.BaseVersion, update.ViewVersion = update.ViewVersion, update.ViewVersion+1
		service.broadcastFlowerRuntimeUpdate("endpoint", "five", update)
		if len(late.queue) == 0 {
			t.Fatalf("missing frame at %d, closed=%v: %v", update.ViewVersion, late.closed, late.closeErr)
		}
		var envelope FlowerLiveStreamEnvelope
		if err := json.Unmarshal(late.queue[len(late.queue)-1].data, &envelope); err != nil || envelope.Update.ViewVersion != update.ViewVersion {
			t.Fatalf("lost boundary at %d", update.ViewVersion)
		}
	}
	if len(late.workspaceFacts) != 0 {
		t.Fatal("retained settled child")
	}
}

func BenchmarkFlowerWorkspaceChildGrowth(b *testing.B) {
	service, _ := childStreamFixture()
	update := childStreamUpdate(0, 1)
	b.ReportAllocs()
	for b.Loop() {
		update.BaseVersion, update.ViewVersion = update.ViewVersion, update.ViewVersion+1
		update.Facts.RunProgress.Request.EstimatedOutputTokens++
		service.broadcastFlowerRuntimeUpdate("endpoint", "parent", update)
	}
}

func TestFlowerObservedRootDeliversChangedWorkspaceStatus(t *testing.T) {
	service, reader := childStreamFixture()
	background := childStreamSubscriber()
	service.flowerLiveSubscribers[2] = background
	service.flowerLiveSubscribersByEndpoint["endpoint"]++
	root := childStreamUpdate(0, 1)
	reader.history = flowerHistoryInterest{threadID: root.ThreadID.String(), subscription: &flruntime.ThreadUpdateSubscription{}, revision: 1}
	drain := func(subscriber *flowerLiveSubscriber) int {
		count := len(subscriber.queue)
		for _, batch := range subscriber.queue {
			releaseFlowerLiveBatchLocked(service, subscriber, batch)
		}
		subscriber.queue = nil
		return count
	}
	check := func(version uint64, expected int) {
		t.Helper()
		root.BaseVersion, root.ViewVersion = version-1, version
		root.Facts.RunProgress.Request.EstimatedOutputTokens = int64(version)
		service.broadcastFlowerRuntimeUpdate("endpoint", "", root)
		if got := drain(reader); got != expected {
			t.Fatalf("observed root version %d: got %d workspace notifications, want %d", version, got, expected)
		}
		wantBackground := 0
		if version == 1 || version >= 3 && version <= 5 {
			wantBackground = 1
		}
		if got := drain(background); got != wantBackground {
			t.Fatalf("background root version %d: got %d workspace notifications, want %d", version, got, wantBackground)
		}
	}
	check(1, 1)
	check(2, 0)
	root.Facts.Attention.ApprovalCount++
	check(3, 1)
	root.Facts.RunProgress.Request.AttemptEpoch++
	check(4, 1)
	firstOutput := time.Unix(2, 0).UTC()
	root.Facts.RunProgress.Request.FirstOutputAt = &firstOutput
	check(5, 1)
	check(6, 0)
	reader.history.pending = &flowerHistoryPending{revision: 2}
	check(7, 1)
	reader.history.pending = nil
	reader.history.revision = 2
	check(8, 1)
	check(9, 0)
	clearFlowerHistoryInterestLocked(service, reader, &reader.history, false)
	check(10, 1)
	reader.history = flowerHistoryInterest{threadID: root.ThreadID.String(), subscription: &flruntime.ThreadUpdateSubscription{}, revision: 3}
	check(11, 1)
	check(12, 0)
}
