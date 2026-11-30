package ai

import (
	"context"
	"errors"
	"fmt"
	"io"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

func collectRootBaseline(t *testing.T, service *Service, meta *session.Meta) []ThreadView {
	t.Helper()
	stream, err := service.SubscribeFlowerLiveStream(t.Context(), meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	var roots []ThreadView
	for {
		frame := flowerBackpressureEnvelope(t, stream)
		roots = append(roots, frame.Summaries...)
		if frame.BaselineComplete != nil && *frame.BaselineComplete {
			return roots
		}
	}
}

func TestFlowerLiveNamespaceFiltersBaselineAndLaterSummaries(t *testing.T) {
	svc := newSendTurnTestServiceWithActivation(t, true)
	first := testSendTurnMeta()
	second := *first
	second.NamespacePublicID += "-second"
	metas := []*session.Meta{first, &second}
	var ids [2]string
	var subscriptions [2]*FlowerLiveStreamSubscription
	for i, meta := range metas {
		thread, err := svc.CreateThread(t.Context(), meta, fmt.Sprintf("namespace %d", i), "", "", "")
		if err != nil {
			t.Fatal(err)
		}
		ids[i] = thread.ThreadID
	}
	for i, meta := range metas {
		sub, err := svc.SubscribeFlowerLiveStream(t.Context(), meta, FlowerLiveStreamRequest{})
		if err != nil {
			t.Fatal(err)
		}
		subscriptions[i] = sub
		defer sub.Close()
		found := false
		for !found {
			frame := flowerBackpressureEnvelope(t, sub)
			for _, summary := range frame.Summaries {
				if summary.ThreadID != ids[i] {
					t.Fatalf("namespace %d received a foreign baseline", i)
				}
				found = true
			}
		}
	}
	for i, id := range ids {
		svc.publishFlowerLiveSummary(first.EndpointID, ThreadView{ThreadID: id, Title: fmt.Sprintf("renamed %d", i)})
	}
	for i, sub := range subscriptions {
		for {
			frame := flowerBackpressureEnvelope(t, sub)
			if len(frame.Summaries) == 0 {
				continue
			}
			if len(frame.Summaries) != 1 || frame.Summaries[0].ThreadID != ids[i] {
				t.Fatalf("namespace %d received a foreign update", i)
			}
			if frame.Summaries[0].Title == fmt.Sprintf("renamed %d", i) {
				break
			}
		}
	}
}

func TestFlowerLiveBaselineFreezesMembershipAndQueuesConcurrentChanges(t *testing.T) {
	// Drive this queue explicitly; startup facts are a separate asynchronous owner.
	svc := newSendTurnTestServiceWithActivation(t, true)
	meta := testSendTurnMeta()
	for i := range flowerLiveBaselinePageLimit + 5 {
		if _, err := svc.CreateThread(t.Context(), meta, fmt.Sprintf("baseline %d", i), "", "", ""); err != nil {
			t.Fatal(err)
		}
	}
	keys, _, err := svc.threadsDB.RootWindow(t.Context(), []threadstore.RootScope{{Endpoint: meta.EndpointID, Namespace: meta.NamespacePublicID}}, threadstore.RootClock{}, threadstore.RootPosition{}, flowerLiveBaselinePageLimit+6)
	if err != nil {
		t.Fatal(err)
	}
	ids := make([]string, len(keys))
	for index, key := range keys {
		ids[index] = key.ThreadID
	}
	counter := &countingListThreadRuntime{ThreadService: svc.threadRuntime}
	svc.threadRuntime = counter
	sub, err := svc.SubscribeFlowerLiveStream(t.Context(), meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()
	if got := counter.summaries.Load(); got != 0 {
		t.Fatalf("handshake read %d summaries before ready", got)
	}
	// Consuming a prefix releases string contents, but the backing array stays
	// live until the complete inventory has drained. Keep its capacity budgeted.
	initialBytes := 0
	for _, batch := range sub.subscriber.initial {
		initialBytes += batch.bytes()
	}
	remainingIDBytes := 0
	if len(sub.subscriber.baselineThreadIDs) != flowerLiveBaselinePageLimit || sub.subscriber.baselineNext == nil {
		t.Fatal("observer must retain only its first page and a continuation")
	}
	for _, id := range sub.subscriber.baselineThreadIDs {
		remainingIDBytes += len(id)
	}
	if retained := sub.subscriber.queuedBytes - initialBytes; retained != remainingIDBytes+16*flowerLiveBaselinePageLimit {
		t.Fatalf("inventory retains its backing array but accounts for only %d bytes", retained)
	}
	first := flowerBackpressureEnvelope(t, sub)
	if first.Kind != FlowerLiveStreamReady || first.BaselineComplete == nil || *first.BaselineComplete || first.ViewerBaselineComplete {
		t.Fatal("missing partial ready")
	}
	// Moving an unseen root ahead of the old cursor must not skip it.
	if _, err := svc.threadsDB.SetThreadPinned(t.Context(), meta.EndpointID, ids[len(ids)-1], true); err != nil {
		t.Fatal(err)
	}
	svc.broadcastFlowerRuntimeUpdate(meta.EndpointID, "", flruntime.ThreadUpdate{ThreadID: identity.ThreadID(ids[0]), BaseVersion: 1, ViewVersion: 2, Facts: flruntime.ThreadRuntimeFacts{Activity: flruntime.ThreadActivityIdle}})
	if err := svc.threadsDB.CreateThreadSettings(t.Context(), threadstore.ThreadSettings{ThreadID: "concurrent-root", EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, PermissionType: "readonly"}); err != nil {
		t.Fatal(err)
	}
	svc.publishFlowerLiveSummary(meta.EndpointID, ThreadView{ThreadID: "concurrent-root", Title: "concurrent"})
	seen := map[string]bool{}
	for _, summary := range first.Summaries {
		seen[summary.ThreadID] = true
	}
	complete := false
	privateSeen := make(map[string]bool)
	viewerComplete := false
	factsSeen := false
	for {
		envelope := flowerBackpressureEnvelope(t, sub)
		if envelope.Kind == FlowerLiveStreamViewerReadState {
			if !seen[envelope.ThreadID] || privateSeen[envelope.ThreadID] || envelope.ReadStatus == nil {
				t.Fatal("unmatched personal baseline record")
			}
			privateSeen[envelope.ThreadID] = true
			if envelope.ViewerBaselineComplete != (complete && len(privateSeen) == len(ids)) {
				t.Fatal("viewer boundary must accompany the final personal record")
			}
			viewerComplete = envelope.ViewerBaselineComplete
			continue
		}
		if envelope.ViewerBaselineComplete || envelope.BaselineComplete == nil && !viewerComplete {
			t.Fatal("shared data cannot finish or overtake the viewer baseline")
		}
		if envelope.BaselineComplete == nil {
			// Creation facts may still be in the runtime pump. Both facts and
			// summary changes must follow the complete sidebar baseline.
			if envelope.FactsOnly {
				if !complete {
					t.Fatal("runtime facts overtook baseline")
				}
				factsSeen = true
				continue
			}
			if !complete || len(envelope.Summaries) != 1 || envelope.Summaries[0].ThreadID != "concurrent-root" {
				t.Fatalf("live change overtook baseline: complete=%v envelope=%+v", complete, envelope)
			}
			break
		}
		for _, summary := range envelope.Summaries {
			if seen[summary.ThreadID] {
				t.Fatal("duplicate frozen root")
			}
			seen[summary.ThreadID] = true
		}
		complete = *envelope.BaselineComplete
		if complete && sub.subscriber.baselineThreadIDs != nil {
			t.Fatal("completed baseline retains its identity array")
		}
	}
	if !factsSeen {
		t.Fatal("concurrent facts were lost")
	}
	if len(seen) != len(ids) {
		t.Fatalf("retained %d/%d roots", len(seen), len(ids))
	}
	for _, id := range ids {
		if !seen[id] {
			t.Fatal("pin change skipped root")
		}
	}
	sub.Close()
	if svc.flowerLiveQueuedBytes != 0 || sub.subscriber.baselineThreadIDs != nil {
		t.Fatal("closed observer retained baseline")
	}
}

func TestFlowerLiveEmptyViewerBaselineCompletesAtReady(t *testing.T) {
	svc := newSendTurnTestServiceWithActivation(t, true)
	sub, err := svc.SubscribeFlowerLiveStream(t.Context(), testSendTurnMeta(), FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()
	ready := flowerBackpressureEnvelope(t, sub)
	if ready.Kind != FlowerLiveStreamReady || !ready.ViewerBaselineComplete || ready.BaselineComplete == nil || !*ready.BaselineComplete {
		t.Fatalf("empty observer is not immediately complete: %+v", ready)
	}
}

type cancellingBaselineRuntime struct {
	flruntime.ThreadService
	entered chan struct{}
}

func (runtime *cancellingBaselineRuntime) Summary(ctx context.Context, _ identity.ThreadID) (flruntime.ThreadSummary, error) {
	close(runtime.entered)
	<-ctx.Done()
	return flruntime.ThreadSummary{}, ctx.Err()
}

func TestFlowerLiveBaselineCloseCancelsInFlightPage(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	for i := range flowerLiveBaselinePageLimit + 1 {
		if _, err := svc.CreateThread(t.Context(), meta, fmt.Sprintf("cancel %d", i), "", "", ""); err != nil {
			t.Fatal(err)
		}
	}
	sub, err := svc.SubscribeFlowerLiveStream(t.Context(), meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()
	for len(sub.subscriber.initial) > 0 {
		_ = nextFlowerLiveStreamFrame(t, sub)
	}
	runtime := &cancellingBaselineRuntime{ThreadService: svc.threadRuntime, entered: make(chan struct{})}
	svc.threadRuntime = runtime
	done := make(chan error, 1)
	go func() { _, err := sub.Next(t.Context()); done <- err }()
	<-runtime.entered
	sub.Close()
	if err := <-done; !errors.Is(err, io.EOF) {
		t.Fatalf("page cancellation=%v", err)
	}
	if svc.flowerLiveQueuedBytes != 0 || sub.subscriber.baselineThreadIDs != nil {
		t.Fatal("cancelled observer retained baseline")
	}
}

func TestFlowerLiveReadingUpdatesBypassSlowSidebarPage(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "slow sidebar", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	runtime := &cancellingBaselineRuntime{ThreadService: svc.threadRuntime, entered: make(chan struct{})}
	svc.threadRuntime = runtime
	sub, err := svc.SubscribeFlowerLiveStream(t.Context(), meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()
	if frame := nextFlowerLiveStreamFrame(t, sub); frame.Kind != FlowerLiveStreamReady {
		t.Fatal("handshake missing")
	}
	done := make(chan *FlowerLiveStreamFrame, 1)
	go func() {
		frame, err := sub.Next(t.Context())
		if err != nil {
			t.Errorf("stream read: %v", err)
		}
		done <- frame
	}()
	<-runtime.entered
	svc.mu.Lock()
	enqueueFlowerLiveSubscriberLocked(svc, sub.subscriber, newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamThreadBatch, ThreadID: thread.ThreadID, ReadingRevision: 1, Update: &flruntime.ThreadUpdate{ThreadID: identity.ThreadID(thread.ThreadID), BaseVersion: 1, ViewVersion: 2, Facts: flruntime.ThreadRuntimeFacts{Activity: flruntime.ThreadActivityIdle}}}))
	svc.mu.Unlock()
	select {
	case frame := <-done:
		if frame == nil || frame.Kind != FlowerLiveStreamThreadBatch {
			t.Fatalf("reading update blocked: %+v", frame)
		}
	case <-time.After(time.Second):
		t.Fatal("reading update waited for sidebar")
	}
}
