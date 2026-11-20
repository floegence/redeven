package ai

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
)

type executionAuthorityViewResult struct {
	state flruntime.ThreadSchedulingState
	err   error
}

type executionAuthorityTestViewer struct {
	results map[string]executionAuthorityViewResult
	calls   map[string]int
}

func (viewer *executionAuthorityTestViewer) SchedulingState(_ context.Context, threadID identity.ThreadID) (flruntime.ThreadSchedulingState, error) {
	if viewer.calls == nil {
		viewer.calls = make(map[string]int)
	}
	viewer.calls[threadID.String()]++
	result, ok := viewer.results[threadID.String()]
	if !ok {
		return flruntime.ThreadSchedulingState{}, flruntime.ErrThreadNotFound
	}
	return result.state, result.err
}

func TestExecutionAuthorityMaintenanceWithPublishedRuntime(t *testing.T) {
	service := newSendTurnTestService(t)
	thread, err := service.CreateThread(t.Context(), testSendTurnMeta(), "scheduling", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	reader, ok := service.threadRuntime.(flruntime.ThreadSchedulingReader)
	if !ok {
		t.Fatalf("published runtime %T does not expose scheduling state", service.threadRuntime)
	}
	state, err := reader.SchedulingState(t.Context(), identity.ThreadID(thread.ThreadID))
	if err != nil || state.Activity != flruntime.ThreadActivityIdle || state.TurnID != "" || state.LastOutcome != nil || len(state.QueuedRequestKeys) != 0 {
		t.Fatalf("empty thread scheduling state: %+v, %v", state, err)
	}
	if removed, err := service.pruneExecutionAuthorities(t.Context(), time.Now()); err != nil || removed != 0 {
		t.Fatalf("maintenance on fresh service: removed=%d err=%v", removed, err)
	}
}

func TestExecutionAuthorityPruningUsesCanonicalSchedulingState(t *testing.T) {
	store, err := threadstore.Open(filepath.Join(t.TempDir(), "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	const cutoff = int64(1000)
	failed := flruntime.TurnOutcomeFailed
	completed := flruntime.TurnOutcomeCompleted
	viewer := &executionAuthorityTestViewer{results: map[string]executionAuthorityViewResult{
		"thread_active":   {state: flruntime.ThreadSchedulingState{TurnID: "turn_active", Activity: flruntime.ThreadActivityActive}},
		"thread_waiting":  {state: flruntime.ThreadSchedulingState{TurnID: "turn_waiting", Activity: flruntime.ThreadActivityActive}},
		"thread_queued":   {state: flruntime.ThreadSchedulingState{Activity: flruntime.ThreadActivityIdle, QueuedRequestKeys: []string{"request_queued"}}},
		"thread_failed":   {state: flruntime.ThreadSchedulingState{TurnID: "turn_failed", Activity: flruntime.ThreadActivityIdle, LastOutcome: &failed}},
		"thread_complete": {state: flruntime.ThreadSchedulingState{TurnID: "turn_complete", Activity: flruntime.ThreadActivityIdle, LastOutcome: &completed}},
		"thread_recent":   {state: flruntime.ThreadSchedulingState{TurnID: "turn_recent", Activity: flruntime.ThreadActivityIdle, LastOutcome: &completed}},
		"thread_error":    {err: errors.New("canonical store unavailable")},
		"thread_deleted":  {err: flruntime.ErrThreadDeleted},
	}}
	authorities := []threadstore.ExecutionAuthority{
		{RequestKey: "request_promoting", ThreadID: "thread_active", CreatedAtUnixMs: 1},
		{RequestKey: "request_active", ThreadID: "thread_active", TurnID: "turn_active", CreatedAtUnixMs: 1},
		{RequestKey: "request_waiting", ThreadID: "thread_waiting", TurnID: "turn_waiting", CreatedAtUnixMs: 1},
		{RequestKey: "request_queued", ThreadID: "thread_queued", CreatedAtUnixMs: 1},
		{RequestKey: "request_failed", ThreadID: "thread_failed", TurnID: "turn_failed", CreatedAtUnixMs: 1},
		{RequestKey: "request_complete", ThreadID: "thread_complete", TurnID: "turn_complete", CreatedAtUnixMs: cutoff},
		{RequestKey: "request_recent", ThreadID: "thread_recent", TurnID: "turn_recent", CreatedAtUnixMs: cutoff + 1},
		{RequestKey: "request_error", ThreadID: "thread_error", TurnID: "turn_error", CreatedAtUnixMs: 1},
		{RequestKey: "request_missing", ThreadID: "thread_missing", CreatedAtUnixMs: cutoff + 1},
		{RequestKey: "request_deleted", ThreadID: "thread_deleted", CreatedAtUnixMs: cutoff + 1},
	}
	for index := range authorities {
		authorities[index].PermissionType = "approval_required"
		authorities[index].EndpointID = "endpoint"
		authorities[index].UserPublicID = "user"
		if err := store.PutExecutionAuthority(t.Context(), authorities[index]); err != nil {
			t.Fatal(err)
		}
	}
	var cursor threadstore.ExecutionAuthorityCursor
	var removed int64
	for page := 0; page < 10; page++ {
		next, count, err := pruneExecutionAuthorityPage(t.Context(), store, viewer, cursor, cutoff, 2)
		if err != nil {
			t.Fatal(err)
		}
		removed += count
		cursor = next
		if cursor == (threadstore.ExecutionAuthorityCursor{}) {
			break
		}
	}
	if removed != 3 || cursor != (threadstore.ExecutionAuthorityCursor{}) {
		t.Fatalf("removed=%d cursor=%#v, want 3 and reset cursor", removed, cursor)
	}
	for _, requestKey := range []string{"request_complete", "request_missing", "request_deleted"} {
		if authority, err := store.GetExecutionAuthority(t.Context(), requestKey); err != nil || authority != nil {
			t.Fatalf("deleted authority %q=%#v err=%v", requestKey, authority, err)
		}
	}
	for _, requestKey := range []string{"request_promoting", "request_active", "request_waiting", "request_queued", "request_failed", "request_recent", "request_error"} {
		if authority, err := store.GetExecutionAuthority(t.Context(), requestKey); err != nil || authority == nil {
			t.Fatalf("preserved authority %q=%#v err=%v", requestKey, authority, err)
		}
	}
	for threadID, calls := range viewer.calls {
		if calls != 1 {
			t.Fatalf("SchedulingState(%q) calls=%d, want one per page-local thread", threadID, calls)
		}
	}
}
