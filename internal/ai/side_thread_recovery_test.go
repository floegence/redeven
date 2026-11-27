package ai

import (
	"errors"
	"sync"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
)

func TestUnpublishedSideForkIsNotAnOrdinaryOrphan(t *testing.T) {
	dir := t.TempDir()
	open := func() *Service {
		return newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.StateDir = dir })
	}
	s := open()
	ctx, meta := t.Context(), testSendTurnMeta()
	parent, err := s.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	input := flruntime.ForkThreadInput{SourceThreadID: identity.ThreadID(parent.ThreadID), RequestKey: "ordinary-orphan"}
	ordinary, err := s.threadRuntime.Fork(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	input.ReferenceHistory, input.RequestKey = true, "side-orphan"
	side, err := s.threadRuntime.Fork(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s = open()
	_, err = s.AdoptOrphanCanonicalRoot(ctx, AdoptOrphanCanonicalRootRequest{ThreadID: side.ThreadID.String(), EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: "full_access", WorkingDir: dir, OperatorPublicID: meta.UserPublicID})
	if !errors.Is(err, ErrCanonicalRootNotOrphaned) {
		t.Fatalf("maintenance adoption: %v", err)
	}
	list, err := s.ReviewOrphanCanonicalRoots(ctx)
	if err != nil || len(list.Items) != 1 || list.Items[0].ThreadID != ordinary.ThreadID.String() {
		t.Fatalf("unexpected maintenance inventory %+v, %v", list, err)
	}
	_, err = s.DeleteOrphanCanonicalRoot(ctx, DeleteOrphanCanonicalRootRequest{ThreadID: side.ThreadID.String(), OperatorPublicID: meta.UserPublicID})
	if !errors.Is(err, ErrCanonicalRootNotOrphaned) {
		t.Fatalf("maintenance delete: %v", err)
	}
	if err := s.DeleteThread(ctx, meta, parent.ThreadID, true); !errors.Is(err, ErrSideThreadsRequireConfirmation) {
		t.Fatalf("unconfirmed parent deletion: %v", err)
	}
	if _, err := s.threadRuntime.View(ctx, input.SourceThreadID); err != nil {
		t.Fatal("parent was deleted", err)
	}
	id, found, err := s.threadRuntime.(flruntime.ThreadForkReader).LookupFork(ctx, input)
	if err != nil || !found || id != side.ThreadID {
		t.Fatalf("original side fork no longer recoverable: %s %v %v", id, found, err)
	}
}

func TestSideFirstTurnReplayAcrossRestart(t *testing.T) {
	dir := t.TempDir()
	server := newRealtimeTestServer(t, 0)
	open := func() *Service {
		svc := openRealtimeTestService(t, dir, server.URL)
		t.Cleanup(func() { _ = svc.Close() })
		return svc
	}
	s := open()
	ctx, meta := t.Context(), testSendTurnMeta()
	parent, err := s.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.CreateThread(ctx, meta, "Other", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	req := StartSideTurnRequest{Nonce: "test-attempt-1", Question: "Keep the quote.", Passages: []SideTurnPassage{{ItemID: "source-item", Label: "Quoted passage", Text: "  original text\n"}}}
	req.ClientRequestID = req.boundRequestID(parent.ThreadID)
	fork := flruntime.ForkThreadInput{SourceThreadID: identity.ThreadID(parent.ThreadID), ReferenceHistory: true, RequestKey: flruntime.RequestKey(sideRequestKey("fork", req.ClientRequestID))}
	original, err := s.threadRuntime.Fork(ctx, fork)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s = open()
	wrong := req
	wrong.Question += " changed"
	if _, err := s.StartSideTurn(ctx, meta, parent.ThreadID, wrong); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("changed question after fork: %v", err)
	}
	wrong = req
	wrong.Passages = []SideTurnPassage{{ItemID: "source-item", Label: "Quoted passage", Text: "different"}}
	if _, err := s.StartSideTurn(ctx, meta, parent.ThreadID, wrong); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("changed passage: %v", err)
	}
	if _, err := s.StartSideTurn(ctx, meta, other.ThreadID, req); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("changed parent: %v", err)
	}
	if _, err := s.ForkThreadWithOptions(ctx, meta, parent.ThreadID, ForkThreadRequest{sideThread: true, ClientRequestID: string(fork.RequestKey)}); err != nil {
		t.Fatal(err)
	}
	if page, err := s.ListSideThreads(ctx, meta, parent.ThreadID, 1, ""); err != nil || len(page.Threads) != 0 || page.NextCursor != "" {
		t.Fatalf("published before admission: %+v %v", page, err)
	}
	if _, err := s.OpenSideThread(ctx, meta, parent.ThreadID, original.ThreadID.String()); err == nil {
		t.Fatal("opened before admission")
	}
	var wg sync.WaitGroup
	var replies [2]SendUserTurnResponse
	var errs [2]error
	for i := range replies {
		wg.Add(1)
		go func() { defer wg.Done(); replies[i], errs[i] = s.StartSideTurn(ctx, meta, parent.ThreadID, req) }()
	}
	wg.Wait()
	for i, ack := range replies {
		if errs[i] != nil || ack.ThreadID != original.ThreadID.String() || ack.TurnID == "" || ack.ClientRequestID != req.ClientRequestID || ack.TurnID != replies[0].TurnID {
			t.Fatalf("reply %d: thread=%s turn=%s err=%v", i, ack.ThreadID, ack.TurnID, errs[i])
		}
	}
	waitForFloretThreadIdle(t, s.threadRuntime, original.ThreadID)
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s = open()
	ack, err := s.StartSideTurn(ctx, meta, parent.ThreadID, req)
	if err != nil || ack.TurnID != replies[0].TurnID || ack.ThreadID != original.ThreadID.String() {
		t.Fatalf("lost receipt replay: %+v %v", ack, err)
	}
	view, err := s.threadRuntime.View(ctx, original.ThreadID)
	if err != nil || len(view.Turns) != 1 || len(view.Queue) != 0 {
		t.Fatalf("duplicate submission: turns=%d queue=%d err=%v", len(view.Turns), len(view.Queue), err)
	}
	answered := false
	for _, item := range view.Items {
		if item.Text == "working" {
			answered = true
		}
	}
	if !answered {
		t.Fatalf("missing local provider answer; failure=%+v", view.Failure)
	}
	if page, err := s.ListSideThreads(ctx, meta, parent.ThreadID, 1, ""); err != nil || len(page.Threads) != 1 || page.Threads[0].ThreadID != ack.ThreadID || page.NextCursor != "" {
		t.Fatalf("saved side missing: %+v %v", page, err)
	}
	if _, err := s.ListSideThreads(ctx, meta, other.ThreadID, 1, ack.ThreadID); err == nil {
		t.Fatal("accepted cross-parent cursor")
	}
	if _, err := s.ListThreadMessages(ctx, meta, ack.ThreadID, 10, 0); err == nil {
		t.Fatal("bare history exposed side")
	}
	if _, err := s.sideThreadAccess(ctx, meta, other.ThreadID, ack.ThreadID); err == nil {
		t.Fatal("wrong parent bound side")
	}
	bound, err := s.sideThreadAccess(ctx, meta, parent.ThreadID, ack.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	scope, err := s.threadQueryScope(bound, meta)
	if err != nil || len(scope.ThreadIDs) != 1 || scope.ThreadIDs[0] != original.ThreadID {
		t.Fatalf("side model scope: %+v %v", scope, err)
	}
	stream, err := s.SubscribeFlowerLiveStream(bound, meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	var baseline []ThreadView
	for {
		frame := flowerBackpressureEnvelope(t, stream)
		baseline = append(baseline, frame.Summaries...)
		if frame.BaselineComplete != nil && *frame.BaselineComplete {
			break
		}
	}
	if len(baseline) != 1 || baseline[0].ThreadID != ack.ThreadID {
		t.Fatalf("side baseline: %+v", baseline)
	}
	audience, ok := s.pluginEventAudience(ack.ThreadID)
	if !ok {
		t.Fatal("no audience for admitted side")
	}
	sub := flowerLiveSubscriber{endpointID: meta.EndpointID, userPublicID: meta.UserPublicID, namespacePublicID: meta.NamespacePublicID, observerContext: ctx}
	if sub.acceptsPluginAudience(audience) {
		t.Fatal("side event reached global subscriber")
	}
	sub.observerContext = bound
	if !sub.acceptsPluginAudience(audience) {
		t.Fatal("authorized subscriber lost side event")
	}
	ordinary, ok := s.pluginEventAudience(parent.ThreadID)
	if !ok || sub.acceptsPluginAudience(ordinary) {
		t.Fatal("parent event reached side subscriber")
	}
	if err := s.DeleteThread(ctx, meta, parent.ThreadID, true); !errors.Is(err, ErrSideThreadsRequireConfirmation) {
		t.Fatalf("registered side did not guard parent: %v", err)
	}
}
