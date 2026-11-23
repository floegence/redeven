package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

type countingListThreadRuntime struct {
	flruntime.ThreadService
	lists          atomic.Int64
	rootLists      atomic.Int64
	summaries      atomic.Int64
	views          atomic.Int64
	summaryErrors  map[identity.ThreadID]error
	foregroundOnly bool
}

type pointReadCounterContextKey struct{}

type pointReadPreviewRuntime struct {
	*countingListThreadRuntime
	preview string
	queued  int
	pending int
}

func (reader pointReadPreviewRuntime) Summary(ctx context.Context, threadID identity.ThreadID) (flruntime.ThreadSummary, error) {
	summary, err := reader.countingListThreadRuntime.Summary(ctx, threadID)
	summary.LastItemPreview, summary.QueueCount, summary.Attention.InputCount = reader.preview, reader.queued, reader.pending
	return summary, err
}

func TestGetThreadWithCompleteSummarySkipsFullConversation(t *testing.T) {
	svc := newSendTurnTestServiceWithActivation(t, true)
	meta := testSendTurnMeta()
	created, err := svc.CreateThread(t.Context(), meta, "point preview", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	counter := &countingListThreadRuntime{ThreadService: svc.threadRuntime, foregroundOnly: true}
	svc.threadRuntime = pointReadPreviewRuntime{countingListThreadRuntime: counter, preview: "retained preview"}
	ctx := context.WithValue(t.Context(), pointReadCounterContextKey{}, true)
	view, err := svc.GetThread(ctx, meta, created.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if view.LastMessagePreview != "retained preview" || view.QueuedTurns == nil || view.Subagents == nil || view.WaitingPrompt != nil {
		t.Fatalf("incomplete point response: %+v", view)
	}
	if counter.views.Load() != 0 || counter.summaries.Load() != 1 || counter.lists.Load() != 1 {
		t.Fatalf("full views=%d summaries=%d child inventories=%d", counter.views.Load(), counter.summaries.Load(), counter.lists.Load())
	}
	for _, incomplete := range []pointReadPreviewRuntime{
		{countingListThreadRuntime: counter},
		{countingListThreadRuntime: counter, preview: "retained preview", queued: 1},
		{countingListThreadRuntime: counter, preview: "retained preview", pending: 1},
	} {
		before := counter.views.Load()
		svc.threadRuntime = incomplete
		if _, err := svc.GetThread(ctx, meta, created.ThreadID); err != nil || counter.views.Load() != before+1 {
			t.Fatalf("detail-bearing read skipped current state: %+v %v", incomplete, err)
		}
	}
}

func TestMarkFlowerReadUsesSummaryAndOnlyAcknowledgesPresentedRevision(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	created, err := svc.CreateThread(t.Context(), meta, "read revision", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	counter := &countingListThreadRuntime{ThreadService: svc.threadRuntime, foregroundOnly: true}
	svc.threadRuntime = counter
	ctx := context.WithValue(t.Context(), pointReadCounterContextKey{}, true)
	current := created.FlowerActivity.ActivityRevision
	ack := func(revision int64) (FlowerThreadReadView, error) {
		out, err := svc.MarkFlowerRead(ctx, meta, created.ThreadID, FlowerMarkReadRequest{Snapshot: &FlowerReadRequestSnapshot{ActivityRevision: &revision}})
		return out.ReadStatus, err
	}
	for _, step := range []struct{ revision, seen int64 }{{current - 1, current - 1}, {current, current}, {current - 1, current}} {
		out, err := ack(step.revision)
		if err != nil || out.Snapshot.ActivityRevision != current || out.ReadState.LastSeenActivityRevision != step.seen || out.IsUnread != (current > step.seen) {
			t.Fatalf("ack=%+v err=%v", out, err)
		}
	}
	if _, err := ack(current + 1); !errors.Is(err, ErrFlowerReadSnapshotAhead) {
		t.Fatal(err)
	}
	if counter.views.Load() != 0 || counter.summaries.Load() != 4 {
		t.Fatalf("views=%d summaries=%d", counter.views.Load(), counter.summaries.Load())
	}
}

func (runtime *countingListThreadRuntime) counts(ctx context.Context) bool {
	return !runtime.foregroundOnly || ctx.Value(pointReadCounterContextKey{}) == true
}

func TestThreadReadsDoNotRequireDesktopModelSourceAvailability(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	created, err := svc.CreateThread(t.Context(), meta, "persistent Flower history", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	desktopModelID := desktopModelSourceModelIDPrefix + "persisted-model"
	reasoningJSON, err := marshalReasoningSelection(config.AIReasoningSelection{Level: config.AIReasoningLevelHigh})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.threadsDB.UpdateThreadModelAndReasoningSelection(
		t.Context(),
		meta.EndpointID,
		created.ThreadID,
		desktopModelID,
		reasoningJSON,
	); err != nil {
		t.Fatal(err)
	}
	svc.desktopModelSource.Disconnect()

	page, err := svc.ListThreads(t.Context(), meta, 25, "")
	if err != nil {
		t.Fatalf("ListThreads with disconnected model source: %v", err)
	}
	if len(page.Threads) != 1 || page.Threads[0].ModelID != desktopModelID {
		t.Fatalf("thread list = %#v, want persisted model %q", page.Threads, desktopModelID)
	}
	if page.Threads[0].ReasoningSelection.Level != config.AIReasoningLevelHigh || !page.Threads[0].ReasoningCapability.IsZero() {
		t.Fatalf("thread list reasoning = (%#v, %#v), want persisted selection and no live capability", page.Threads[0].ReasoningSelection, page.Threads[0].ReasoningCapability)
	}

	thread, err := svc.GetThread(t.Context(), meta, created.ThreadID)
	if err != nil {
		t.Fatalf("GetThread with disconnected model source: %v", err)
	}
	if thread == nil || thread.ModelID != desktopModelID || thread.ReasoningSelection.Level != config.AIReasoningLevelHigh {
		t.Fatalf("thread detail = %#v, want persisted settings", thread)
	}
	flowerDetail, err := svc.GetFlowerThreadDetail(t.Context(), meta, created.ThreadID)
	if err != nil {
		t.Fatalf("GetFlowerThreadDetail with disconnected model source: %v", err)
	}
	if flowerDetail == nil || flowerDetail.Thread.ModelID != desktopModelID {
		t.Fatalf("Flower detail = %#v, want persisted model", flowerDetail)
	}

	if _, err := svc.CreateThread(t.Context(), meta, "must fail", desktopModelSourceModelIDPrefix+"new-model", "", ""); err == nil {
		t.Fatal("thread creation succeeded without a live Desktop model source")
	}
	if err := svc.SetThreadModel(t.Context(), meta, created.ThreadID, desktopModelSourceModelIDPrefix+"other-model"); err == nil {
		t.Fatal("model mutation succeeded without a live Desktop model source")
	}
	if err := svc.SetThreadReasoningSelection(
		t.Context(),
		meta,
		created.ThreadID,
		config.AIReasoningSelection{Level: config.AIReasoningLevelLow},
	); err == nil {
		t.Fatal("reasoning mutation succeeded without a live Desktop model source")
	}
	if _, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{
		ClientRequestID: "send_disconnected_model_source",
		ThreadID:        created.ThreadID,
		Input:           RunInput{Text: "must fail closed"},
	}); err == nil {
		t.Fatal("send succeeded without a live Desktop model source")
	}
}

func (runtime *countingListThreadRuntime) List(ctx context.Context, scope flruntime.ThreadScope) ([]flruntime.ThreadSummary, error) {
	if runtime.counts(ctx) {
		runtime.lists.Add(1)
		if scope.ParentID == nil {
			runtime.rootLists.Add(1)
		}
	}
	return runtime.ThreadService.List(ctx, scope)
}

func (runtime *countingListThreadRuntime) View(ctx context.Context, threadID identity.ThreadID) (flruntime.ThreadView, error) {
	if runtime.counts(ctx) {
		runtime.views.Add(1)
	}
	return runtime.ThreadService.View(ctx, threadID)
}

func TestFlowerThreadListRequiresNamespaceBeforePagination(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	foreign := *meta
	foreign.NamespacePublicID += "-other"
	own, err := svc.CreateThread(t.Context(), meta, "visible", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if _, err := svc.CreateThread(t.Context(), &foreign, "private", "", "", ""); err != nil {
			t.Fatal(err)
		}
	}
	foreignPage, err := svc.ListThreads(t.Context(), &foreign, 1, "")
	if err != nil || foreignPage.NextCursor == "" {
		t.Fatalf("missing second foreign page: %v", err)
	}
	page, err := svc.ListThreads(t.Context(), meta, 1, "")
	if err != nil || len(page.Threads) != 1 || page.Threads[0].ThreadID != own.ThreadID || page.NextCursor != "" {
		t.Fatalf("namespace boundary lost: %+v %v", page, err)
	}
	if _, err := svc.ListThreads(t.Context(), meta, 1, foreignPage.NextCursor); err == nil {
		t.Fatal("accepted a different namespace's position")
	}
}

func TestListThreadsUsesSummaryWithoutLoadingThreadViews(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	wantIDs := make(map[string]struct{}, 25)
	for index := range 25 {
		created, err := svc.CreateThread(t.Context(), meta, fmt.Sprintf("summary-only list %02d", index), "", "", "")
		if err != nil {
			t.Fatal(err)
		}
		wantIDs[created.ThreadID] = struct{}{}
	}
	counter := &countingListThreadRuntime{ThreadService: svc.threadRuntime}
	svc.threadRuntime = counter

	page, err := svc.ListThreads(t.Context(), meta, 25, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Threads) != len(wantIDs) {
		t.Fatalf("thread list count = %d, want %d", len(page.Threads), len(wantIDs))
	}
	for _, thread := range page.Threads {
		if _, ok := wantIDs[thread.ThreadID]; !ok {
			t.Fatalf("thread list contains unexpected summary %#v", thread)
		}
		if thread.Title == "" {
			t.Fatalf("thread %q has no summary title", thread.ThreadID)
		}
	}
	if got := counter.lists.Load(); got != 0 {
		t.Fatalf("List calls = %d, want no full canonical inventory scan", got)
	}
	if got := counter.summaries.Load(); got != int64(len(wantIDs)) {
		t.Fatalf("Summary calls = %d, want one per visible thread (%d)", got, len(wantIDs))
	}
	if got := counter.views.Load(); got != 0 {
		t.Fatalf("View calls = %d, want 0", got)
	}
}

func (runtime *countingListThreadRuntime) Summary(ctx context.Context, threadID identity.ThreadID) (flruntime.ThreadSummary, error) {
	if runtime.counts(ctx) {
		runtime.summaries.Add(1)
	}
	if err := runtime.summaryErrors[threadID]; err != nil {
		return flruntime.ThreadSummary{}, err
	}
	return runtime.ThreadService.(flruntime.ThreadSummaryReader).Summary(ctx, threadID)
}

func TestListThreadsIsolatesCorruptCanonicalThread(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	var createdIDs []string
	for _, title := range []string{"first healthy thread", "damaged thread", "last healthy thread"} {
		created, err := svc.CreateThread(t.Context(), meta, title, "", "", "")
		if err != nil {
			t.Fatal(err)
		}
		createdIDs = append(createdIDs, created.ThreadID)
	}
	damagedID := identity.ThreadID(createdIDs[1])
	counter := &countingListThreadRuntime{
		ThreadService: svc.threadRuntime,
		summaryErrors: map[identity.ThreadID]error{
			damagedID: errors.Join(flruntime.ErrAuthorityCorrupt, errors.New("synthetic damaged history")),
		},
	}
	svc.threadRuntime = counter

	page, err := svc.ListThreads(t.Context(), meta, 25, "")
	if err != nil {
		t.Fatalf("one damaged canonical thread failed the full page: %v", err)
	}
	if len(page.Threads) != len(createdIDs) {
		t.Fatalf("listed %d threads, want all %d product-visible threads", len(page.Threads), len(createdIDs))
	}
	seen := make(map[string]ThreadView, len(page.Threads))
	for _, thread := range page.Threads {
		seen[thread.ThreadID] = thread
	}
	unavailable := seen[damagedID.String()]
	if unavailable.SummaryUnavailable == nil || unavailable.SummaryUnavailable.Code != "authority_corrupt" || unavailable.CreatedAtUnixMs != 0 || unavailable.UpdatedAtUnixMs != 0 {
		t.Fatal("missing explicit unavailable contract")
	}
	// Export the real product writer's envelope for the actual TS decoder and
	// browser test; normalize identities/settings only, never fill missing facts.
	unavailable.ThreadID, unavailable.WorkingDir, unavailable.SettingsRevision = "unavailable-history", "/fixture", 1
	healthy := seen[createdIDs[0]]
	healthy.ThreadID, healthy.WorkingDir, healthy.SettingsRevision = "healthy-history", "/fixture", 1
	healthy.Title, healthy.CreatedAtUnixMs, healthy.UpdatedAtUnixMs, healthy.LastMessageAtUnixMs = "Healthy history", 1793894400000, 1793894400000, 0
	healthy.RunUpdatedAtUnixMs = 0
	baselineComplete := true
	envelope := FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamReady, BaselineComplete: &baselineComplete, ObserverID: "fixture-observer", Summaries: []ThreadView{unavailable, healthy}}
	raw, marshalErr := json.MarshalIndent(envelope, "", "  ")
	if marshalErr != nil {
		t.Fatal(marshalErr)
	}
	raw = append(raw, '\n')
	path := filepath.Join("..", "flower_ui", "src", "testdata", "unavailableThreadBaseline.json")
	if os.Getenv("UPDATE_FLOWER_UNAVAILABLE_FIXTURE") == "1" {
		if err := os.WriteFile(path, raw, 0644); err != nil {
			t.Fatal(err)
		}
	}
	expected, readErr := os.ReadFile(path)
	if readErr != nil {
		t.Fatal(readErr)
	}
	if string(raw) != string(expected) {
		t.Fatal("unavailable summary wire fixture changed; review with UPDATE_FLOWER_UNAVAILABLE_FIXTURE=1")
	}
	if got := seen[damagedID.String()].RunStatus; got != "read_only" {
		t.Fatalf("damaged thread status = %q, want read_only", got)
	}
	for _, id := range createdIDs {
		if id == damagedID.String() {
			continue
		}
		if got := seen[id].RunStatus; got == "read_only" || got == "" {
			t.Fatalf("healthy thread %q status = %q", id, got)
		}
	}
}

func TestPointThreadReadsUsePublishedSummaryReader(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	created, err := svc.CreateThread(t.Context(), meta, "point summary", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	// Creation can publish a summary asynchronously. Count only the four
	// explicit reads under test, preserving exact per-operation assertions.
	ctx := context.WithValue(t.Context(), pointReadCounterContextKey{}, true)
	counter := &countingListThreadRuntime{ThreadService: svc.threadRuntime, foregroundOnly: true}
	svc.threadRuntime = counter
	if _, err := svc.GetThread(ctx, meta, created.ThreadID); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.GetFlowerThreadDetail(ctx, meta, created.ThreadID); err != nil {
		t.Fatal(err)
	}
	viewsBeforePublication := counter.views.Load()
	view, err := svc.GetThreadSummary(ctx, meta, created.ThreadID)
	if err != nil || view == nil || view.ThreadID != created.ThreadID || view.RunStatus != "idle" {
		t.Fatalf("point summary: %+v %v", view, err)
	}
	if err := svc.publishCanonicalThreadSummary(ctx, meta.EndpointID, created.ThreadID); err != nil {
		t.Fatal(err)
	}
	if got := counter.rootLists.Load(); got != 0 {
		t.Fatalf("point reads enumerated root histories %d times", got)
	}
	if got := counter.summaries.Load(); got != 4 {
		t.Fatalf("Summary calls = %d, want 4", got)
	}
	if got := counter.views.Load(); got != viewsBeforePublication {
		t.Fatalf("summary publication loaded %d full views; use one authoritative summary instead of combining independent lifecycle reads", got-viewsBeforePublication)
	}
	foreign := *meta
	foreign.EndpointID = "foreign"
	if view, _ := svc.GetThreadSummary(ctx, &foreign, created.ThreadID); view != nil {
		t.Fatal("foreign endpoint read a summary")
	}
	foreign = *meta
	foreign.NamespacePublicID = "foreign"
	if view, _ := svc.GetThreadSummary(ctx, &foreign, created.ThreadID); view != nil {
		t.Fatal("foreign namespace read a summary")
	}
	foreign = *meta
	foreign.CanRead = false
	if view, _ := svc.GetThreadSummary(ctx, &foreign, created.ThreadID); view != nil {
		t.Fatal("summary read did not require read permission")
	}
	if counter.summaries.Load() != 4 {
		t.Fatal("unauthorized reads reached canonical summary storage")
	}
}

type summaryUnavailableRuntime struct{ flruntime.ThreadService }
type failingSummaryRuntime struct {
	flruntime.ThreadService
	err error
}

func (runtime failingSummaryRuntime) Summary(context.Context, identity.ThreadID) (flruntime.ThreadSummary, error) {
	return flruntime.ThreadSummary{}, runtime.err
}

func TestPointSummaryRequiresPublishedCapabilityAndPreservesErrors(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	created, err := svc.CreateThread(t.Context(), meta, "summary errors", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	id := identity.ThreadID(created.ThreadID)
	if _, err := threadSummaryFromRuntime(t.Context(), summaryUnavailableRuntime{svc.threadRuntime}, id); err == nil {
		t.Fatal("missing Summary capability was accepted")
	}
	for _, want := range []error{context.Canceled, context.DeadlineExceeded, flruntime.ErrThreadNotFound} {
		if _, got := threadSummaryFromRuntime(t.Context(), failingSummaryRuntime{svc.threadRuntime, want}, id); !errors.Is(got, want) {
			t.Fatalf("error = %v, want %v", got, want)
		}
	}
}

func TestUnavailableThreadSummaryPublicationKeepsObserverHealthy(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	created, err := svc.CreateThread(t.Context(), meta, "local corruption", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	sub, err := svc.SubscribeFlowerLiveStream(t.Context(), meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()
	if ready := nextFlowerLiveStreamFrame(t, sub); ready.Kind != FlowerLiveStreamReady {
		t.Fatal(ready.Kind)
	}
	svc.threadRuntime = &countingListThreadRuntime{ThreadService: svc.threadRuntime, summaryErrors: map[identity.ThreadID]error{identity.ThreadID(created.ThreadID): flruntime.ErrAuthorityCorrupt}}
	if err := svc.publishCanonicalThreadSummary(t.Context(), meta.EndpointID, created.ThreadID); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	for {
		frame, err := readFlowerLiveStreamEnvelope(ctx, sub)
		if err != nil {
			t.Fatal(err)
		}
		var envelope FlowerLiveStreamEnvelope
		if err := json.Unmarshal(frame.Data, &envelope); err != nil {
			t.Fatal(err)
		}
		for _, summary := range envelope.Summaries {
			if summary.ThreadID == created.ThreadID && summary.SummaryUnavailable != nil {
				return
			}
		}
	}
}
