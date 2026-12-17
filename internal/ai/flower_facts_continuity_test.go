package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/projects"
)

type delayedProjectDirectory struct {
	projectThreadDirectoryTestAdapter
	delay atomic.Bool
	reads atomic.Int64
}

func (directory *delayedProjectDirectory) ThreadAssignments(ctx context.Context, ids []string) (map[string]ProjectThreadBinding, error) {
	if directory.delay.Load() {
		directory.reads.Add(1)
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(4 * time.Millisecond):
		}
	}
	return directory.projectThreadDirectoryTestAdapter.ThreadAssignments(ctx, ids)
}

func TestFlowerFactsParentAndSideShareSlowProjectDirectory(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	meta := testSendTurnMeta()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	directory := &delayedProjectDirectory{projectThreadDirectoryTestAdapter: projectThreadDirectoryTestAdapter{store: store}}
	workflows, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer workflows.Close()
	var calls atomic.Int64
	started := make(chan int64, 4)
	release, finish := make(chan struct{}), make(chan struct{})
	prefix := strings.Repeat("a", 384)
	sideParts := []string{strings.Repeat("中文🌸", 416), strings.Repeat("索引🌸", 6400)}
	consumed := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		var payload struct {
			Instructions string
			Tools        []json.RawMessage
			Input        json.RawMessage
		}
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			t.Error(err)
			return
		}
		isTitle := len(payload.Tools) == 0 && strings.HasPrefix(payload.Instructions, "You generate concise thread titles")
		var ordinal int64
		if !isTitle {
			ordinal = calls.Add(1)
			if ordinal > 2 || !strings.Contains(string(payload.Input), map[int64]string{1: "Parent question", 2: "Side question"}[ordinal]) {
				t.Errorf("unexpected turn request %d", ordinal)
			}
		}
		writer.Header().Set("Content-Type", "text/event-stream")
		flusher := writer.(http.Flusher)
		responseID := fmt.Sprintf("resp_%d", ordinal)
		writeTestRealtimeSSE(writer, flusher, map[string]any{"type": "response.created", "response": map[string]any{"id": responseID, "model": "gpt-5-mini"}})
		if isTitle {
			writeTestRealtimeSSE(writer, flusher, map[string]any{"type": "response.output_text.delta", "delta": "Side discussion"})
			writeAskUserIntegrationCompletedResponse(writer, flusher, responseID)
			return
		}
		select {
		case started <- ordinal:
		case <-ctx.Done():
			return
		}
		select {
		case <-release:
		case <-ctx.Done():
			return
		}
		for index := range len(prefix) {
			writeTestRealtimeSSE(writer, flusher, map[string]any{"type": "response.output_text.delta", "delta": "a"})
			if index%64 == 63 {
				time.Sleep(2 * time.Millisecond)
			}
		}
		answer := prefix
		if ordinal == 1 {
			select {
			case <-finish:
			case <-ctx.Done():
				return
			}
		} else {
			for _, part := range sideParts {
				answer += part
				writeTestRealtimeSSE(writer, flusher, map[string]any{"type": "response.output_text.delta", "delta": part})
				select {
				case <-consumed:
				case <-ctx.Done():
					return
				}
			}
		}
		writeTestRealtimeSSE(writer, flusher, map[string]any{"type": "response.output_item.done", "output_index": 0, "item": map[string]any{"type": "message", "id": responseID + "-message", "role": "assistant", "status": "completed", "content": []any{map[string]any{"type": "output_text", "text": answer, "annotations": []any{}}}}})
		writeAskUserIntegrationCompletedResponse(writer, flusher, responseID)
	}))
	defer server.Close()
	service := openRealtimeTestServiceWithActivation(t, t.TempDir(), server.URL, true)
	service.projectThreads = directory
	service.automation = workflows
	service.cfg.SideThreadCreationEnabled = new(true)
	defer service.Close()
	defer cancel()
	if err = service.Activate(ctx); err != nil {
		t.Fatal(err)
	}
	parent, err := service.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = service.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: parent.ThreadID, ClientRequestID: "parent-query", Input: RunInput{Text: "Parent question"}}); err != nil {
		t.Fatal(err)
	}
	awaitStart := func(want int64) {
		t.Helper()
		select {
		case got := <-started:
			if got != want {
				t.Fatalf("unexpected request %d", got)
			}
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	awaitStart(1)
	var group sync.WaitGroup
	feed, stop := context.WithCancel(ctx)
	defer func() { stop(); group.Wait() }()
	terminals := make(chan string, 8)
	refreshed := make(chan string, 8)
	locators := make(chan FlowerHistoryBodyRequest, 2)
	observe := func(scope context.Context, id string) *FlowerLiveStreamSubscription {
		t.Helper()
		sub, err := service.SubscribeFlowerLiveStream(scope, meta, FlowerLiveStreamRequest{})
		if err != nil {
			t.Fatal(err)
		}
		if frame := nextFlowerLiveStreamFrame(t, sub); frame.Kind != FlowerLiveStreamReady {
			t.Fatal("missing ready")
		}
		if id != "" {
			if _, err = service.GetFlowerThreadHistory(scope, meta, id, FlowerHistoryRequest{ReadingTail: true, ObserverID: sub.subscriber.observerID, ReadingRevision: 1}); err != nil {
				t.Fatal(err)
			}
		}
		group.Add(1)
		go func() {
			defer group.Done()
			defer sub.Close()
			for {
				frame, err := readFlowerLiveStreamEnvelope(feed, sub)
				if err != nil {
					if feed.Err() == nil {
						t.Errorf("stream %q closed: %v", id, err)
					}
					return
				}
				if frame.Kind == FlowerLiveStreamSummaryBatch {
					var summary FlowerLiveStreamEnvelope
					if err := json.Unmarshal(frame.Data, &summary); err != nil {
						t.Error(err)
						return
					}
					if summary.ObserverID != "" && summary.BaselineComplete == nil {
						want := id
						if want == "" {
							want = parent.ThreadID
						}
						if summary.ObserverID != sub.subscriber.observerID || len(summary.Summaries) != 1 || summary.Summaries[0].ThreadID != want || summary.ViewerBaselineComplete {
							t.Errorf("unexpected scoped refresh for %q: %s", id, frame.Data)
							return
						}
						select {
						case refreshed <- id:
						case <-feed.Done():
							return
						}
					}
				}
				var event struct {
					ThreadID    string                     `json:"thread_id"`
					Invalidated *FlowerHistoryInvalidation `json:"history_invalidated"`
					Revision    uint64                     `json:"reading_revision"`
					Update      *flruntime.ThreadUpdate    `json:"update"`
				}
				if err = json.Unmarshal(frame.Data, &event); err != nil || frame.Kind == FlowerLiveStreamReady || event.Invalidated != nil {
					t.Errorf("unexpected boundary on %q: %s %v", id, frame.Data, err)
					return
				}
				if id != "" && id != parent.ThreadID && event.ThreadID == id && event.Revision == 1 && event.Update != nil {
					for _, change := range event.Update.Items {
						body := change.Body
						if change.Item != nil {
							body = change.Item.Body
						}
						if body != nil && body.Field == flruntime.ThreadBodyContent && body.RunID != "" {
							select {
							case locators <- FlowerHistoryBodyRequest{ItemID: change.ItemID, RunID: body.RunID, SourceID: body.SourceID, Field: body.Field, ThroughBytes: body.Bytes, OffsetBytes: body.PreviewBytes}:
							case <-feed.Done():
								return
							}
						}
					}
				}
				if event.Revision > 0 && event.Update != nil && event.Update.Facts.Activity == flruntime.ThreadActivityIdle && event.Update.Facts.LastOutcome != nil {
					if event.ThreadID != id || event.Revision != 1 || *event.Update.Facts.LastOutcome != flruntime.TurnOutcomeCompleted {
						t.Errorf("wrong terminal publication: %s", frame.Data)
						return
					}
					select {
					case terminals <- id:
					case <-feed.Done():
						return
					}
				}
			}
		}()
		return sub
	}
	root := observe(ctx, parent.ThreadID)
	observe(ctx, "")
	req := StartSideTurnRequest{Nonce: "during-parent", Question: "Side question", StorageGeneration: service.storageGeneration}
	req.ClientRequestID = req.boundRequestID(parent.ThreadID)
	ack, err := service.StartSideTurn(ctx, meta, parent.ThreadID, req)
	if err != nil {
		t.Fatal(err)
	}
	awaitStart(2)
	scope, err := service.OpenSideThread(ctx, meta, parent.ThreadID, ack.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	side := observe(scope, ack.ThreadID)
	directory.delay.Store(true)
	close(release)
	service.refreshFlowerFacts("")
	pending := map[string]bool{parent.ThreadID: true, "": true, ack.ThreadID: true}
	for len(pending) > 0 {
		select {
		case id := <-refreshed:
			delete(pending, id)
		case <-ctx.Done():
			t.Fatalf("missing observer refresh: %v", pending)
		}
	}
	sideAnswer := prefix
	offset := 0
	for _, part := range sideParts {
		sideAnswer += part
		var request FlowerHistoryBodyRequest
		select {
		case request = <-locators:
		case <-ctx.Done():
			t.Fatalf("no live body at %d bytes", len(sideAnswer))
		}
		if offset == 0 {
			offset = request.OffsetBytes
			if offset < len(prefix) || offset > 512 {
				t.Fatalf("unexpected preview extent %d", offset)
			}
		}
		request.OffsetBytes = offset
		if request.ThroughBytes != len(sideAnswer) {
			t.Fatalf("live extent %d, want %d", request.ThroughBytes, len(sideAnswer))
		}
		if _, err := service.GetFlowerHistoryBody(ctx, meta, ack.ThreadID, request); !errors.Is(err, flruntime.ErrThreadNotFound) {
			t.Fatalf("side body without side scope: %v", err)
		}
		for offset < len(sideAnswer) {
			request.OffsetBytes = offset
			chunk, err := service.GetFlowerHistoryBody(scope, meta, ack.ThreadID, request)
			if err != nil || chunk.SourceChanged || chunk.OffsetBytes != offset || chunk.RunID != request.RunID || chunk.SourceID != request.SourceID || chunk.Text == "" || len(chunk.Text) > flowerHistoryBodyChunkBytes || !strings.HasPrefix(sideAnswer[offset:], chunk.Text) {
				t.Fatalf("invalid live body at %d: %v", offset, err)
			}
			offset += len(chunk.Text)
		}
		select {
		case consumed <- struct{}{}:
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	for _, id := range []string{ack.ThreadID, parent.ThreadID} {
		for {
			select {
			case got := <-terminals:
				if got != id {
					continue
				}
			case <-ctx.Done():
				t.Fatalf("no terminal on %s", id)
			}
			break
		}
		view, err := service.threadRuntime.View(ctx, identity.ThreadID(id))
		if err != nil {
			t.Fatal(err)
		}
		want := prefix
		if id == ack.ThreadID {
			want = sideAnswer
		}
		if view.Activity != flruntime.ThreadActivityIdle || len(view.Items) != 2 || view.Items[1].Text != want {
			t.Fatalf("incomplete answer for %s: %d items, activity %s", id, len(view.Items), view.Activity)
		}
		if id == ack.ThreadID {
			close(finish)
		}
	}
	service.mu.Lock()
	defer service.mu.Unlock()
	if len(service.flowerLiveSubscribers) != 3 || root.subscriber.history.subscription == nil || side.subscriber.history.subscription == nil || calls.Load() != 2 || directory.reads.Load() == 0 {
		t.Fatalf("subscribers=%d provider calls=%d delayed queries=%d", len(service.flowerLiveSubscribers), calls.Load(), directory.reads.Load())
	}
}

type queuedFactsRuntime struct {
	*flowerRecoveryRuntime
	overflows []*flruntime.ThreadUpdateSubscription
}

func (source *queuedFactsRuntime) SubscribeFacts(ctx context.Context) (*flruntime.ThreadUpdateSubscription, error) {
	source.mu.Lock()
	if len(source.subscriptions) > 0 && len(source.overflows) > 0 {
		sub := source.overflows[0]
		source.overflows = source.overflows[1:]
		source.subscriptions = append(source.subscriptions, sub)
		source.mu.Unlock()
		return sub, nil
	}
	source.mu.Unlock()
	return source.flowerRecoveryRuntime.SubscribeFacts(ctx)
}

func TestFlowerFactsRepeatedOverflowKeepsObservers(t *testing.T) {
	service := newSendTurnTestServiceWithActivation(t, true)
	meta := testSendTurnMeta()
	thread, err := service.CreateThread(t.Context(), meta, "Continuity", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	source := &queuedFactsRuntime{flowerRecoveryRuntime: &flowerRecoveryRuntime{ThreadService: service.threadRuntime}}
	service.threadRuntime = source
	if err := service.Activate(t.Context()); err != nil {
		t.Fatal(err)
	}
	var readers []*FlowerLiveStreamSubscription
	for range 2 {
		sub, err := service.SubscribeFlowerLiveStream(t.Context(), meta, FlowerLiveStreamRequest{})
		if err != nil {
			t.Fatal(err)
		}
		defer sub.Close()
		nextFlowerLiveStreamFrame(t, sub)
		assertFlowerViewerReadBaseline(t, sub, thread.ThreadID)
		readers = append(readers, sub)
	}
	const overflows = 6
	var saturated []*flruntime.ThreadUpdateSubscription
	for range overflows {
		sub, err := source.ThreadService.(flruntime.ThreadFactsSource).SubscribeFacts(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer sub.Close()
		saturated = append(saturated, sub)
	}
	controller := source.ThreadService.(flruntime.ThreadGoalController)
	for index := range 70 {
		text := fmt.Sprintf("objective-%d", index)
		result, err := controller.SetGoal(t.Context(), flruntime.SetGoalInput{ThreadID: identity.ThreadID(thread.ThreadID), RequestKey: flruntime.RequestKey(text), Text: text, ExpectedVersion: int64(index)})
		if err != nil || result.Conflict {
			t.Fatal(index, err, result.Conflict)
		}
	}
	for _, sub := range saturated {
		ctx, cancel := context.WithTimeout(t.Context(), time.Second)
		_, err := sub.Next(ctx)
		cancel()
		if !errors.Is(err, flruntime.ErrThreadUpdateOverflow) {
			t.Fatalf("missing real overflow: %v", err)
		}
	}
	source.mu.Lock()
	source.overflows = saturated
	first := source.subscriptions[0]
	source.mu.Unlock()
	first.Close()
	deadline := time.Now().Add(5 * time.Second)
	for {
		source.mu.Lock()
		count := len(source.subscriptions)
		source.mu.Unlock()
		if count == overflows+2 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("facts subscription did not recover", count)
		}
		time.Sleep(time.Millisecond)
	}
	for _, sub := range readers {
		ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
		defer cancel()
		for {
			frame, err := readFlowerLiveStreamEnvelope(ctx, sub)
			if err != nil {
				t.Fatal(err)
			}
			if frame.Kind == FlowerLiveStreamReady {
				t.Fatal("duplicate handshake")
			}
			if frame.Kind != FlowerLiveStreamSummaryBatch {
				continue
			}
			var refreshed FlowerLiveStreamEnvelope
			if err = json.Unmarshal(frame.Data, &refreshed); err != nil {
				t.Fatal(err)
			}
			if refreshed.ObserverID == "" {
				continue
			}
			if refreshed.ObserverID != sub.subscriber.observerID || len(refreshed.Summaries) != 1 || refreshed.Summaries[0].ThreadID != thread.ThreadID || refreshed.BaselineComplete != nil {
				t.Fatalf("invalid refreshed inventory: %s", frame.Data)
			}
			break
		}
	}
}
