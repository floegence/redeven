package ai

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/redeven/internal/config"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
)

func TestFlowerUpdatePreservesDraftDisposition(t *testing.T) {
	changes := []flruntime.ThreadItemChange{
		{Kind: flruntime.ThreadItemRemoved, ItemID: "answer", DraftDisposition: flruntime.ThreadDraftPublished},
		{Kind: flruntime.ThreadItemRemoved, ItemID: "discarded", DraftDisposition: flruntime.ThreadDraftWithdrawn},
		{Kind: flruntime.ThreadItemRemoved, ItemID: "other"},
	}
	data, err := flowerUpdateJSONAt(flruntime.ThreadUpdate{ThreadID: "thread", BaseVersion: 1, ViewVersion: 2, Items: changes}, time.Time{}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	var delta struct {
		Items []map[string]string `json:"items"`
	}
	if err := json.Unmarshal(data, &delta); err != nil {
		t.Fatal(err)
	}
	if len(delta.Items) != 3 || delta.Items[0]["draft_disposition"] != "published" || delta.Items[1]["draft_disposition"] != "withdrawn" {
		t.Fatalf("draft disposition lost in %s", data)
	}
	if _, exists := delta.Items[2]["draft_disposition"]; exists {
		t.Fatal("ordinary removal classified as draft")
	}
}

func TestFlowerUpdateUsesSnapshotPublicItemProjection(t *testing.T) {
	item := flruntime.ThreadItem{ID: "user", TurnID: "turn", RunID: "run", Kind: flruntime.ThreadItemUser, Attachments: []flruntime.MessageAttachment{{ResourceRef: "private-resource", Name: "file"}}, References: []flruntime.MessageReference{{Kind: flruntime.MessageReferenceFile, Text: "private-file-body", ResourceRef: "private-authority"}}}
	current := flruntime.ThreadView{ThreadID: "thread", ViewVersion: 2, Items: []flruntime.ThreadItem{item}}
	snapshot, err := flowerCurrentJSONAt(current, time.Time{})
	if err != nil {
		t.Fatal(err)
	}
	update, err := flowerUpdateJSONAt(flruntime.ThreadUpdate{ThreadID: current.ThreadID, BaseVersion: 1, ViewVersion: 2, Items: []flruntime.ThreadItemChange{{Kind: flruntime.ThreadItemAdded, ItemID: item.ID, Item: &item}}}, time.Time{}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	var full struct {
		Items []json.RawMessage `json:"items"`
	}
	var delta struct {
		Items []struct {
			Item json.RawMessage `json:"item"`
		} `json:"items"`
	}
	if err := json.Unmarshal(snapshot, &full); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(update, &delta); err != nil {
		t.Fatal(err)
	}
	if len(delta.Items) != 1 || string(full.Items[0]) != string(delta.Items[0].Item) {
		t.Fatalf("snapshot and update item projections differ: %s / %s", snapshot, update)
	}
	for _, private := range []string{"private-resource", "private-file-body", "private-authority"} {
		if strings.Contains(string(update), private) {
			t.Fatalf("update leaks %s", private)
		}
	}
}

func TestFlowerAppendProjectionHasNoHistoricalDependency(t *testing.T) {
	update := flruntime.ThreadUpdate{ThreadID: "thread", BaseVersion: 1, ViewVersion: 2, Items: []flruntime.ThreadItemChange{{Kind: flruntime.ThreadItemAppended, ItemID: "answer", Append: &flruntime.ThreadTextAppend{OffsetBytes: 6, Text: "新增"}}}}
	data, err := flowerUpdateJSONAt(update, time.Time{}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), `"offset_bytes":6`) || !strings.Contains(string(data), "新增") || strings.Contains(string(data), `"current"`) {
		t.Fatalf("append must contain only its explicit mutation: %s", data)
	}
}

func TestFlowerUpdateEvidenceUsesCurrentSameThreadFacts(t *testing.T) {
	view, interaction := computerEvidenceFixture()
	view.ViewVersion = 4
	update := flruntime.ThreadUpdate{ThreadID: view.ThreadID, BaseVersion: 1, ViewVersion: 2,
		Interactions: &flruntime.ThreadComponent[[]flruntime.ThreadInteraction]{Value: []flruntime.ThreadInteraction{interaction}}}
	for _, variant := range []string{"newer", "superseded", "wrong-thread", "older"} {
		t.Run(variant, func(t *testing.T) {
			evidence := view
			switch variant {
			case "wrong-thread":
				evidence.ThreadID = "other-thread"
			case "older":
				evidence.ViewVersion = 1
			case "superseded":
				next := evidence.Items[0]
				next.ID = "later-observation"
				evidence.Items = append(append([]flruntime.ThreadItem(nil), evidence.Items...), next)
			}
			raw, err := flowerUpdateJSONAt(update, time.Time{}, &FlowerComputerEvidence{ThreadView: evidence}, nil)
			if variant == "wrong-thread" || variant == "older" {
				if err == nil {
					t.Fatal("invalid evidence admitted")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			hasAssistance := strings.Contains(string(raw), `"computer_assistance"`)
			if hasAssistance != (variant == "newer") {
				t.Fatalf("assistance=%v: %s", hasAssistance, raw)
			}
		})
	}
}

type flowerRecoveryRuntime struct {
	flruntime.ThreadService
	mu            sync.Mutex
	subscriptions []*flruntime.ThreadUpdateSubscription
	views         int
}

func (r *flowerRecoveryRuntime) SubscribeFacts(ctx context.Context) (*flruntime.ThreadUpdateSubscription, error) {
	sub, err := r.ThreadService.(flruntime.ThreadFactsSource).SubscribeFacts(ctx)
	if err == nil {
		r.mu.Lock()
		r.subscriptions = append(r.subscriptions, sub)
		r.mu.Unlock()
	}
	return sub, err
}
func (r *flowerRecoveryRuntime) Summary(ctx context.Context, id identity.ThreadID) (flruntime.ThreadSummary, error) {
	return r.ThreadService.(flruntime.ThreadSummaryReader).Summary(ctx, id)
}
func (r *flowerRecoveryRuntime) View(ctx context.Context, id identity.ThreadID) (flruntime.ThreadView, error) {
	r.mu.Lock()
	r.views++
	r.mu.Unlock()
	return r.ThreadService.View(ctx, id)
}

type pendingRecoveryRuntime struct {
	*flowerRecoveryRuntime
	flruntime.ThreadWindowSource
	thread    identity.ThreadID
	reject    atomic.Bool
	failed    chan struct{}
	blockOnce atomic.Bool
	blocked   chan struct{}
	resume    chan struct{}
}

func (r *pendingRecoveryRuntime) Summary(ctx context.Context, id identity.ThreadID) (flruntime.ThreadSummary, error) {
	if id == r.thread && r.reject.Load() {
		if r.blockOnce.CompareAndSwap(true, false) {
			close(r.blocked)
			<-r.resume
		}
		select {
		case r.failed <- struct{}{}:
		default:
		}
		return flruntime.ThreadSummary{}, errors.New("synthetic per-thread read failure")
	}
	return r.flowerRecoveryRuntime.Summary(ctx, id)
}

func TestFlowerFactsRebindAdmitsHealthyReadersWhileSummaryRecoveryIsPending(t *testing.T) {
	service := newSendTurnTestServiceWithActivation(t, true)
	meta := testSendTurnMeta()
	bad, err := service.CreateThread(t.Context(), meta, "A", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	healthy, err := service.CreateThread(t.Context(), meta, "B", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	source := &pendingRecoveryRuntime{flowerRecoveryRuntime: &flowerRecoveryRuntime{ThreadService: service.threadRuntime}, ThreadWindowSource: service.threadRuntime.(flruntime.ThreadWindowSource), thread: identity.ThreadID(bad.ThreadID), failed: make(chan struct{}, 1)}
	service.threadRuntime = source
	if err := service.Activate(t.Context()); err != nil {
		t.Fatal(err)
	}
	released := make(chan struct{})
	service.workloadMu.Lock()
	service.workloadLeases["accepted"] = &aiWorkloadLease{accepted: true, threadID: bad.ThreadID, release: func() { close(released) }}
	service.workloadMu.Unlock()
	source.reject.Store(true)
	source.mu.Lock()
	first := source.subscriptions[0]
	source.mu.Unlock()
	first.Close()
	select {
	case <-source.failed:
	case <-time.After(2 * time.Second):
		t.Fatal("missing failed recovery read")
	}
	deadline := time.Now().Add(time.Second)
	var sub *FlowerLiveStreamSubscription
	for time.Now().Before(deadline) {
		sub, err = service.SubscribeFlowerLiveStream(t.Context(), meta, FlowerLiveStreamRequest{})
		if err == nil {
			break
		}
		if !errors.Is(err, ErrFlowerLiveSync) {
			t.Fatal(err)
		}
		time.Sleep(time.Millisecond)
	}
	if err != nil {
		t.Fatalf("one unavailable summary blocked workspace rebind: %v", err)
	}
	defer sub.Close()
	if frame := nextFlowerLiveStreamFrame(t, sub); frame.Kind != FlowerLiveStreamReady {
		t.Fatal("missing ready")
	}
	page, err := service.ListThreads(t.Context(), meta, 25, "")
	if err != nil || len(page.Threads) != 2 {
		t.Fatalf("isolated summary page: %v %v", page, err)
	}
	for _, item := range page.Threads {
		if item.ThreadID == bad.ThreadID && (item.SummaryUnavailable == nil || item.SummaryUnavailable.Code != "summary_read_failed") || item.ThreadID == healthy.ThreadID && item.SummaryUnavailable != nil {
			t.Fatalf("incorrect per-thread availability: %v", item.SummaryUnavailable)
		}
	}
	if detail, err := service.GetFlowerThreadHistory(t.Context(), meta, healthy.ThreadID, FlowerHistoryRequest{}); err != nil || detail.Current.ThreadID.String() != healthy.ThreadID {
		t.Fatalf("healthy history: %v", err)
	}
	select {
	case <-released:
		t.Fatal("unconfirmed lease released")
	default:
	}
	source.reject.Store(false)
	select {
	case <-released:
	case <-time.After(4 * time.Second):
		t.Fatal("failed summary was never reconciled")
	}
	source.mu.Lock()
	defer source.mu.Unlock()
	if count := len(source.subscriptions); count != 2 {
		t.Fatalf("unexpected facts registrations: %d", count)
	}
}

func TestFlowerFactsRebindDoesNotWaitForObsoleteRecoveryRead(t *testing.T) {
	service := newSendTurnTestServiceWithActivation(t, true)
	const recoveryOnlyID = "held-recovery-thread"
	source := &pendingRecoveryRuntime{flowerRecoveryRuntime: &flowerRecoveryRuntime{ThreadService: service.threadRuntime}, thread: recoveryOnlyID, blocked: make(chan struct{}), resume: make(chan struct{})}
	defer close(source.resume)
	service.threadRuntime = source
	if err := service.Activate(t.Context()); err != nil {
		t.Fatal(err)
	}
	service.workloadMu.Lock()
	service.workloadLeases["held"] = &aiWorkloadLease{accepted: true, threadID: recoveryOnlyID, release: func() {}}
	service.workloadMu.Unlock()
	source.reject.Store(true)
	source.blockOnce.Store(true)
	source.mu.Lock()
	first := source.subscriptions[0]
	source.mu.Unlock()
	first.Close()
	select {
	case <-source.blocked:
	case <-time.After(2 * time.Second):
		t.Fatal("recovery did not start")
	}
	source.mu.Lock()
	if len(source.subscriptions) != 2 {
		source.mu.Unlock()
		t.Fatal("cleanup began without a replacement facts subscription")
	}
	second := source.subscriptions[1]
	source.mu.Unlock()
	second.Close()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		source.mu.Lock()
		count := len(source.subscriptions)
		source.mu.Unlock()
		if count == 3 {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("obsolete cleanup read stalled the next facts registration")
}

func TestFlowerRuntimePumpRebindsAndReconcilesMissedCleanupWithoutViews(t *testing.T) {
	service, err := NewServiceContext(t.Context(), Options{StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", DeferExecution: true, Config: &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{ID: "openai", Type: "openai", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}}}}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = service.Close() })
	source := &flowerRecoveryRuntime{ThreadService: service.threadRuntime}
	service.threadRuntime = source
	thread, err := service.CreateThread(t.Context(), testSendTurnMeta(), "Recovery", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if err = service.Activate(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err = service.startFlowerRuntimeViewPump(); err == nil {
		t.Fatal("duplicate runtime pump admitted")
	}
	sub, err := service.SubscribeFlowerLiveStream(t.Context(), testSendTurnMeta(), FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()
	nextFlowerLiveStreamFrame(t, sub)
	assertFlowerViewerReadBaseline(t, sub, thread.ThreadID)
	stopped := make(chan struct{})
	released := make(chan struct{})
	service.accountMu.Lock()
	if service.accountTasks == nil {
		service.accountTasks = map[string]accountTaskWatch{}
	}
	service.accountTasks[thread.ThreadID] = accountTaskWatch{turnID: "retired-turn", stop: sync.OnceFunc(func() { close(stopped) })}
	service.accountMu.Unlock()
	service.workloadMu.Lock()
	service.workloadLeases["missed-terminal"] = &aiWorkloadLease{threadID: thread.ThreadID, accepted: true, release: sync.OnceFunc(func() { close(released) })}
	service.workloadMu.Unlock()
	source.mu.Lock()
	source.views = 0
	first := source.subscriptions[0]
	source.mu.Unlock()
	first.Close()
	select {
	case <-stopped:
	case <-time.After(time.Second):
		t.Fatal("rebound pump retained account watch")
	}
	select {
	case <-released:
	case <-time.After(time.Second):
		t.Fatal("rebound pump retained workload lease")
	}
	deadline := time.Now().Add(time.Second)
	for {
		source.mu.Lock()
		count, views := len(source.subscriptions), source.views
		source.mu.Unlock()
		if count >= 2 {
			if views != 0 {
				t.Fatalf("cleanup recovery requested %d full views", views)
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("service subscription did not recover")
		}
		time.Sleep(time.Millisecond)
	}
	frame := nextFlowerLiveStreamFrame(t, sub)
	var refreshed FlowerLiveStreamEnvelope
	if err := json.Unmarshal(frame.Data, &refreshed); err != nil || refreshed.Kind != FlowerLiveStreamSummaryBatch || refreshed.ObserverID != sub.subscriber.observerID || len(refreshed.Summaries) != 1 || refreshed.Summaries[0].ThreadID != thread.ThreadID {
		t.Fatalf("no authoritative refresh on original observer: %v %s", err, frame.Data)
	}
	reconnected, err := service.SubscribeFlowerLiveStream(t.Context(), testSendTurnMeta(), FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer reconnected.Close()
	nextFlowerLiveStreamFrame(t, reconnected)
}

func TestFlowerRuntimeWithoutObserversDoesNotRequestPresentationEvidence(t *testing.T) {
	service := newSendTurnTestServiceWithActivation(t, true)
	source := &flowerRecoveryRuntime{ThreadService: service.threadRuntime}
	service.threadRuntime = source
	service.broadcastFlowerRuntimeUpdate("endpoint", "", flruntime.ThreadUpdate{ThreadID: "thread", BaseVersion: 1, ViewVersion: 2,
		Interactions: &flruntime.ThreadComponent[[]flruntime.ThreadInteraction]{Value: []flruntime.ThreadInteraction{{Kind: flruntime.ThreadInteractionInput}}}})
	source.mu.Lock()
	defer source.mu.Unlock()
	if source.views != 0 {
		t.Fatal("unobserved update requested full evidence")
	}
}
