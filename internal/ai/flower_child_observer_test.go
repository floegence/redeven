package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
	"github.com/floegence/floret/v7/threadquery"
)

type flowerChildDirectoryRuntime struct {
	*authorityContinuityRuntime
	count uint64
}

type flowerChildPageReadFunc func(context.Context, threadquery.Scope, identity.ThreadID, *flruntime.ThreadReadingChildCursor, int) (flruntime.ThreadReadingChildrenPage, error)

func (read flowerChildPageReadFunc) ReadPublishedChildren(ctx context.Context, scope threadquery.Scope, parent identity.ThreadID, cursor *flruntime.ThreadReadingChildCursor, limit int) (flruntime.ThreadReadingChildrenPage, error) {
	return read(ctx, scope, parent, cursor, limit)
}

func TestFlowerChildHighlightsAcrossThousandChildren(t *testing.T) {
	const parent identity.ThreadID = "parent"
	taskID := func(index int) identity.ThreadID { return identity.ThreadID(fmt.Sprintf("child-%04d", index)) }
	scope := threadquery.Scope{Authority: "owner", ThreadIDs: []identity.ThreadID{parent}}
	position := 24
	start := &flruntime.ThreadReadingChildCursor{After: taskID(position - 1), Parent: parent, Scope: "scope"}
	read := flowerChildPageReadFunc(func(_ context.Context, got threadquery.Scope, target identity.ThreadID, cursor *flruntime.ThreadReadingChildCursor, limit int) (flruntime.ThreadReadingChildrenPage, error) {
		if target != parent || got.Authority != scope.Authority || !slices.Equal(got.ThreadIDs, scope.ThreadIDs) || cursor.After != taskID(position-1) || limit != 40 {
			t.Fatalf("unexpected child read at %d: %v, %v, %d", position, got, cursor, limit)
		}
		var page flruntime.ThreadReadingChildrenPage
		for end := min(1000, position+limit); position < end; position++ {
			outcome := flruntime.TurnOutcomeCompleted
			child := flruntime.ThreadSummary{ID: taskID(position), ParentThreadID: parent, TaskName: "Task", UpdatedAt: time.UnixMilli(int64(position)), LastOutcome: &outcome}
			switch position {
			case 72, 800:
				child.Activity, child.UpdatedAt = flruntime.ThreadActivityActive, time.UnixMilli(12)
			case 998:
				outcome = flruntime.TurnOutcomeFailed
			case 999:
				outcome = flruntime.TurnOutcomeCancelled
			}
			page.Children = append(page.Children, child)
		}
		if position < 1000 {
			page.Next = &flruntime.ThreadReadingChildCursor{Parent: parent, Scope: cursor.Scope, After: taskID(position - 1)}
		}
		return page, nil
	})
	items, err := flowerChildHighlights(t.Context(), read, scope, parent, start)
	if err != nil || len(items) != 4 || position != 1000 {
		t.Fatalf("highlights: %v %v", items, err)
	}
	for index, want := range []int{72, 800, 999, 998} {
		if items[index].ThreadID != taskID(want).String() {
			t.Fatalf("unexpected highlight order: %v", items)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if partial, err := flowerChildHighlights(ctx, read, scope, parent, start); !errors.Is(err, context.Canceled) || len(partial) != 0 {
		t.Fatalf("cancelled child read returned %v, %v", partial, err)
	}
}

func BenchmarkFlowerSingleChildChangeInThousandMemberDirectory(b *testing.B) {
	ctx := b.Context()
	host, err := flruntime.Open(ctx, flruntime.Options{Storage: storage.ThreadSQLite(filepath.Join(b.TempDir(), "catalog.sqlite"))})
	if err != nil {
		b.Fatal(err)
	}
	defer host.Shutdown(context.Background())
	threads, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) {
		return nil, errors.New("unexpected agent execution")
	}))
	if err != nil {
		b.Fatal(err)
	}
	parent, err := threads.Create(ctx, flruntime.CreateThreadInput{RequestKey: "directory"})
	if err != nil {
		b.Fatal(err)
	}
	var childID identity.ThreadID
	for index := range 1000 {
		name := fmt.Sprintf("child-%04d", index)
		child, err := threads.Create(ctx, flruntime.CreateThreadInput{ParentThreadID: parent.ThreadID, RequestKey: flruntime.RequestKey(name), TaskName: name, HostProfileRef: "default"})
		if err != nil {
			b.Fatal(err)
		}
		childID = child.ThreadID
	}
	service := newFlowerLiveMemoryTestService()
	service.threadRuntime = threads
	meta := flowerLiveMemoryTestMeta("env-child-directory")
	observer, err := service.SubscribeFlowerLiveStream(ctx, &meta, FlowerLiveStreamRequest{})
	if err != nil {
		b.Fatal(err)
	}
	defer observer.Close()
	if _, err := observer.Next(ctx); err != nil {
		b.Fatal(err)
	}
	observer.subscriber.history.threadID = parent.ThreadID.String()
	scope, err := flowerQueryScope(&meta, parent.ThreadID.String())
	if err != nil {
		b.Fatal(err)
	}
	page, err := threads.(flruntime.ThreadReadingChildrenReader).ReadPublishedChildren(ctx, scope, parent.ThreadID, nil, 24)
	if err != nil || len(page.Children) != 24 || page.Next == nil {
		b.Fatalf("first child page returned %d rows, next=%v error=%v", len(page.Children), page.Next, err)
	}
	for b.Loop() {
		if err := service.publishFlowerChildChange(ctx, meta.EndpointID, parent.ThreadID.String(), childID.String()); err != nil {
			b.Fatal(err)
		}
		readCtx, cancel := context.WithTimeout(ctx, time.Second)
		frame, err := observer.Next(readCtx)
		cancel()
		if err != nil {
			b.Fatal(err)
		}
		var envelope FlowerLiveStreamEnvelope
		if err := json.Unmarshal(frame.Data, &envelope); err != nil || envelope.ChildChange == nil || envelope.ChildChange.Summary == nil || envelope.ChildChange.Summary.ThreadID != childID.String() || envelope.ChildChange.Count != 1000 || len(frame.Data) > 1024 {
			b.Fatalf("unexpected change bytes=%d error=%v", len(frame.Data), err)
		}
		b.ReportMetric(float64(len(frame.Data)), "wire-B/op")
	}
}

func (runtime *flowerChildDirectoryRuntime) ReadPublishedChildCount(_ context.Context, scope threadquery.Scope, parent identity.ThreadID) (uint64, error) {
	if len(scope.ThreadIDs) != 1 || scope.ThreadIDs[0] != parent || scope.Authority == "" {
		return 0, threadquery.ErrRecordUnavailable
	}
	return runtime.count, nil
}

func TestUnopenedParentDoesNotReadOrBroadcastChildInventory(t *testing.T) {
	service := newFlowerLiveMemoryTestService()
	meta := flowerLiveMemoryTestMeta("env-child-directory")
	reads := 0
	service.threadRuntime = &authorityContinuityRuntime{list: func(context.Context, flruntime.ThreadScope) ([]flruntime.ThreadSummary, error) {
		reads++
		return make([]flruntime.ThreadSummary, 1000), nil
	}}
	observer, err := service.SubscribeFlowerLiveStream(t.Context(), &meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer observer.Close()
	nextFlowerLiveStreamFrame(t, observer)
	if err := service.publishFlowerChildChange(t.Context(), meta.EndpointID, "unopened-parent", "child"); err != nil {
		t.Fatal(err)
	}
	if reads != 0 || len(observer.subscriber.queue) != 0 {
		t.Fatalf("unopened parent triggered %d inventory reads and %d queued messages", reads, len(observer.subscriber.queue))
	}
}
