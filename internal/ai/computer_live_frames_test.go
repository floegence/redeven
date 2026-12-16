package ai

import (
	"context"
	"sync/atomic"
	"testing"
	"time"
)

type liveFrameExecutor struct {
	calls      atomic.Int32
	body       []byte
	attachment TargetToolAttachment
}

type drainingLiveFrameExecutor struct {
	*liveFrameExecutor
	entered chan struct{}
	finish  chan struct{}
}

func (e *drainingLiveFrameExecutor) ExecuteTargetTool(ctx context.Context, call TargetToolCall) (TargetToolResult, error) {
	close(e.entered)
	select {
	case <-ctx.Done():
		return TargetToolResult{}, ctx.Err()
	case <-e.finish:
		return e.liveFrameExecutor.ExecuteTargetTool(ctx, call)
	}
}

func TestComputerViewerCloseDrainsCaptureWithoutCancelingTargetSession(t *testing.T) {
	executor := &drainingLiveFrameExecutor{liveFrameExecutor: newLiveFrameExecutor(t), entered: make(chan struct{}), finish: make(chan struct{})}
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	t.Cleanup(func() { _ = runtime.Close() })
	acquireLiveFrameTestTarget(t, runtime, "thread")
	var published atomic.Int32
	stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", ObserverID: "viewer", TargetID: "target", Revision: 1}}, func(FlowerComputerFrame) { published.Add(1) })
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		close(executor.finish)
		stop()
		if published.Load() != 0 {
			t.Error("a closed viewer published a late frame")
		}
	}()
	<-executor.entered
	stopped := make(chan struct{})
	go func() { stop(); close(stopped) }()
	select {
	case <-stopped:
		t.Fatal("closing the viewer canceled the helper's in-flight capture")
	case <-time.After(50 * time.Millisecond):
	}
}

func newLiveFrameExecutor(t *testing.T) *liveFrameExecutor {
	body, attachment := computerFrameFixture(t)
	return &liveFrameExecutor{body: body, attachment: attachment}
}

func (e *liveFrameExecutor) ExecuteTargetTool(_ context.Context, call TargetToolCall) (TargetToolResult, error) {
	n := e.calls.Add(1)
	return TargetToolResult{TargetID: call.TargetID, frameBytes: e.body, Attachments: []TargetToolAttachment{e.attachment}, Result: n}, nil
}

func TestComputerLiveFramesPublishesAndStops(t *testing.T) {
	registry := NewTargetRegistry()
	if err := registry.Register(TargetDescriptor{ID: "target", Kind: "browser.managed", Ready: true, State: "ready"}); err != nil {
		t.Fatal(err)
	}
	executor := newLiveFrameExecutor(t)
	runtime := NewComputerUseRuntime(registry, map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	acquireLiveFrameTestTarget(t, runtime, "thread")
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var frames atomic.Int32
	stop, err := runtime.startComputerLiveFrames(ctx, computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", ObserverID: "session", TargetID: "target", Revision: 1}}, func(FlowerComputerFrame) { frames.Add(1) })
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(380 * time.Millisecond)
	stop()
	count := frames.Load()
	if count < 1 {
		t.Fatalf("frames=%d, want at least one", count)
	}
	before := executor.calls.Load()
	time.Sleep(400 * time.Millisecond)
	if executor.calls.Load() != before {
		t.Fatal("sampler continued after stop")
	}
}

func TestComputerLiveFramesOldStopCannotCancelReplacement(t *testing.T) {
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": newLiveFrameExecutor(t)}, t.TempDir())
	t.Cleanup(func() { _ = runtime.Close() })
	acquireLiveFrameTestTarget(t, runtime, "thread")
	stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", ObserverID: "session", TargetID: "target", Revision: 1}}, func(FlowerComputerFrame) {})
	if err != nil {
		t.Fatal(err)
	}
	stop()
	var frames atomic.Int32
	replacement, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", ObserverID: "session", TargetID: "target", Revision: 1}}, func(frame FlowerComputerFrame) {
		frames.Add(1)
		_, _ = runtime.ResolveComputerLiveFrame(t.Context(), "thread", "target", frame.ResourceRef)
	})
	if err != nil {
		t.Fatal(err)
	}
	defer replacement()
	stop()
	time.Sleep(2 * computerLiveFrameInterval)
	if frames.Load() < 2 {
		t.Fatal("stale stop cancelled replacement sampler")
	}
}

func TestComputerLiveFramesRejectClosedRuntime(t *testing.T) {
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": newLiveFrameExecutor(t)}, t.TempDir())
	if err := runtime.Close(); err != nil {
		t.Fatal(err)
	}
	stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", ObserverID: "session", TargetID: "target", Revision: 1}}, func(FlowerComputerFrame) {})
	if stop != nil {
		stop()
	}
	if err == nil {
		t.Fatal("closed runtime accepted a sampler")
	}
}

func TestComputerRunCompletionRetiresSamplerWithoutFailure(t *testing.T) {
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": newLiveFrameExecutor(t)}, t.TempDir())
	t.Cleanup(func() { _ = runtime.Close() })
	acquireLiveFrameTestTarget(t, runtime, "thread")
	frames := make(chan FlowerComputerFrame, 8)
	start := func() func() {
		stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{
			ThreadID: "thread", ObserverID: "viewer", TargetID: "target", Revision: 1, FPS: 30,
		}}, func(frame FlowerComputerFrame) { frames <- frame })
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(stop)
		return stop
	}
	read := func() {
		t.Helper()
		select {
		case frame := <-frames:
			if frame.ErrorCode != "" {
				t.Fatalf("unexpected viewer failure: %s", frame.ErrorCode)
			}
			if frame.Width != 8 || frame.Height != 8 || frame.ResourceRef != "computer://target/"+frame.SHA256 {
				t.Fatalf("missing validated screenshot dimensions: %+v", frame)
			}
			if _, err := runtime.ResolveComputerLiveFrame(t.Context(), "thread", "target", frame.ResourceRef); err != nil {
				t.Fatal(err)
			}
		case <-time.After(time.Second):
			t.Fatal("live frame missing")
		}
	}
	start()
	read()
	runtime.mu.RLock()
	done := runtime.liveFrames["viewer"].done
	runtime.mu.RUnlock()
	runtime.releaseComputerControl("thread", "run")
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("completed run retained its sampler")
	}
	for len(frames) != 0 {
		if frame := <-frames; frame.ErrorCode != "" {
			t.Fatalf("normal completion was reported as %s", frame.ErrorCode)
		}
	}
	_, release, err := runtime.acquireComputerControl(t.Context(), TargetToolCall{ThreadID: "thread", RunID: "next-run", TargetID: "target", ToolName: "computer_capture_screenshot"})
	if err != nil {
		t.Fatal(err)
	}
	release()
	start()
	runtime.releaseComputerControl("thread", "run")
	read()
	read()
}

func TestComputerSamplerStartupRejectsReleasedOwner(t *testing.T) {
	executor := newLiveFrameExecutor(t)
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	t.Cleanup(func() { _ = runtime.Close() })
	acquireLiveFrameTestTarget(t, runtime, "thread")
	stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{
		ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", ObserverID: "viewer", TargetID: "target", Revision: 1},
		validate: func(context.Context) error {
			runtime.releaseComputerControl("thread", "run")
			return nil
		},
	}, func(FlowerComputerFrame) { t.Error("released owner published a frame") })
	if stop != nil {
		stop()
	}
	if err == nil || executor.calls.Load() != 0 {
		t.Fatal("sampler started after its owner completed")
	}
	runtime.mu.RLock()
	defer runtime.mu.RUnlock()
	if len(runtime.liveFrames) != 0 {
		t.Fatal("released owner retained a sampler")
	}
}

func TestComputerLiveFrameRequiresMatchingThreadAndStaysEphemeral(t *testing.T) {
	executor := newLiveFrameExecutor(t)
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	defer runtime.Close()
	acquireLiveFrameTestTarget(t, runtime, "owner")
	published := make(chan FlowerComputerFrame, 1)
	stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "owner", ObserverID: "session", TargetID: "target", Revision: 1}}, func(frame FlowerComputerFrame) {
		select {
		case published <- frame:
		default:
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	var frame FlowerComputerFrame
	select {
	case frame = <-published:
	case <-time.After(2 * time.Second):
		t.Fatal("no frame")
	}
	if _, err := runtime.ResolveComputerLiveFrame(t.Context(), "owner", "target", frame.ResourceRef); err != nil {
		t.Fatal(err)
	}
	for _, ids := range [][2]string{{"other", "target"}, {"owner", "other"}} {
		if _, err := runtime.ResolveComputerLiveFrame(t.Context(), ids[0], ids[1], frame.ResourceRef); err == nil {
			t.Fatal("cross-session frame accepted")
		}
	}
	if _, err := runtime.ResolveTargetToolAttachment(t.Context(), frame.ResourceRef); err == nil {
		t.Fatal("live frame was persisted as an action keyframe")
	}
	stop()
	if _, err := runtime.ResolveComputerLiveFrame(t.Context(), "owner", "target", frame.ResourceRef); err == nil {
		t.Fatal("stopped session retained media authority")
	}
}

// Establish the same target lease as an admitted action without storing a
// keyframe, so ephemeral-storage assertions cannot pass against durable bytes.
func acquireLiveFrameTestTarget(t *testing.T, runtime *ComputerUseRuntime, threadID string) {
	t.Helper()
	_, release, err := runtime.acquireComputerControl(t.Context(), TargetToolCall{ThreadID: threadID, RunID: "run", TargetID: "target", ToolName: "computer_capture_screenshot"})
	if err != nil {
		t.Fatal(err)
	}
	release()
}

func TestComputerFrameRateBounds(t *testing.T) {
	for _, fps := range []int{0, 3, 5, 10, 15, 30} {
		interval, err := computerFrameInterval(fps)
		if err != nil || interval <= 0 {
			t.Fatalf("fps=%d: %v", fps, err)
		}
		if fps != 0 && interval != time.Second/time.Duration(fps) {
			t.Fatal("frame rate changed")
		}
	}
	for _, fps := range []int{-1, 1, 4, 31, 1000} {
		if _, err := computerFrameInterval(fps); err == nil {
			t.Fatalf("accepted unsupported fps %d", fps)
		}
	}
}

func TestPrivateComputerFramesContinueWithoutInputAndRemainObserverScoped(t *testing.T) {
	body, attachment := computerFrameFixture(t)
	executor := &takeoverObservationExecutor{body: body, attachment: attachment}
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	t.Cleanup(func() { _ = runtime.Close() })
	call := TargetToolCall{ThreadID: "thread", TurnID: "turn", RunID: "run", TargetID: "target", ToolName: "browser_navigate"}
	if _, err := runtime.ExecuteTargetTool(t.Context(), call); err != nil {
		t.Fatal(err)
	}
	frames := make(chan FlowerComputerFrame, 32)
	var valid atomic.Bool
	valid.Store(true)
	request := computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ObserverID: "observer", Revision: 2, ThreadID: "thread", TargetID: "target", InteractionID: "interaction", FPS: 10}, privateCall: call, validate: func(context.Context) error {
		if !valid.Load() {
			return ErrWaitingPromptChanged
		}
		return nil
	}}
	stop, err := runtime.startComputerLiveFrames(t.Context(), request, func(frame FlowerComputerFrame) { frames <- frame })
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	for i := 0; i < 3; i++ {
		var frame FlowerComputerFrame
		select {
		case frame = <-frames:
		case <-time.After(time.Second):
			t.Fatal("private viewing stopped without another input")
		}
		if frame.ResourceRef != "" || frame.SHA256 != "" || frame.FrameID == "" || frame.InteractionID != "interaction" {
			t.Fatalf("private frame became a public capability: %+v", frame)
		}
		if i == 0 {
			time.Sleep(250 * time.Millisecond)
			select {
			case <-frames:
				t.Fatal("slow reader caused unsent private frames to accumulate")
			default:
			}
		}
		if i == 1 {
			_, err := runtime.resolvePrivateComputerFrame(ComputerPrivateFrameRequest{ObserverID: "observer", ViewerRevision: 2, ThreadID: "thread", InteractionID: "interaction", FrameID: "1"})
			if err != nil {
				t.Fatal(err)
			}
			time.Sleep(150 * time.Millisecond)
			select {
			case <-frames:
				t.Fatal("reading an old frame released the current frame")
			default:
			}
		}
		read := ComputerPrivateFrameRequest{ObserverID: "observer", ViewerRevision: 2, ThreadID: "thread", InteractionID: "interaction", FrameID: frame.FrameID}
		if pixels, err := runtime.resolvePrivateComputerFrame(read); err != nil || len(pixels) == 0 {
			t.Fatalf("private frame: %v", err)
		}
		for _, bad := range []ComputerPrivateFrameRequest{
			{ObserverID: "other", ViewerRevision: 2, ThreadID: "thread", InteractionID: "interaction", FrameID: frame.FrameID},
			{ObserverID: "observer", ViewerRevision: 1, ThreadID: "thread", InteractionID: "interaction", FrameID: frame.FrameID},
			{ObserverID: "observer", ViewerRevision: 2, ThreadID: "other", InteractionID: "interaction", FrameID: frame.FrameID},
			{ObserverID: "observer", ViewerRevision: 2, ThreadID: "thread", InteractionID: "other", FrameID: frame.FrameID},
		} {
			if _, err := runtime.resolvePrivateComputerFrame(bad); err == nil {
				t.Fatal("private frame accepted stale or unrelated authority")
			}
		}
		if _, err := runtime.ResolveComputerLiveFrame(t.Context(), "thread", "target", attachment.ResourceRef); err == nil {
			t.Fatal("private image entered public live media")
		}
		if _, err := runtime.ResolveTargetToolAttachment(t.Context(), attachment.ResourceRef); err == nil {
			t.Fatal("private image was persisted")
		}
	}
	if executor.userInputs.Load() != 0 || executor.observations.Load() != 0 {
		t.Fatal("private viewing dispatched input or model observations")
	}
	valid.Store(false)
	select {
	case frame := <-frames:
		if frame.ErrorCode == "" {
			t.Fatal("expired interaction still published pixels")
		}
	case <-time.After(time.Second):
		t.Fatal("expired interaction did not stop viewer")
	}
	stop()
}

func TestComputerPublicViewersCanReadIdenticalSamplesWithoutStarvingEachOther(t *testing.T) {
	executor := newLiveFrameExecutor(t)
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	defer runtime.Close()
	acquireLiveFrameTestTarget(t, runtime, "thread")
	frames := make(chan FlowerComputerFrame, 8)
	for _, observer := range []string{"first", "second"} {
		stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ObserverID: observer, Revision: 1, ThreadID: "thread", TargetID: "target", FPS: 30}}, func(frame FlowerComputerFrame) { frames <- frame })
		if err != nil {
			t.Fatal(err)
		}
		defer stop()
	}
	for range 2 {
		select {
		case <-frames:
		case <-time.After(time.Second):
			t.Fatal("initial frame missing")
		}
	}
	if _, err := runtime.ResolveComputerLiveFrame(t.Context(), "thread", "target", executor.attachment.ResourceRef); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for range 2 {
		select {
		case frame := <-frames:
			seen[frame.SessionID] = true
		case <-time.After(time.Second):
			t.Fatal("reading identical pixels starved a viewer")
		}
	}
	if len(seen) != 2 {
		t.Fatal("both public viewers must continue")
	}
}

func TestComputerViewerStartsWhileActionOwnsGate(t *testing.T) {
	executor := newLiveFrameExecutor(t)
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	defer runtime.Close()
	_, release, err := runtime.acquireComputerControl(t.Context(), TargetToolCall{ThreadID: "thread", TurnID: "turn", RunID: "run", TargetID: "target", ToolName: "computer_exec"})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	frames := make(chan FlowerComputerFrame, 2)
	stop, err := runtime.startComputerLiveFrames(ctx, computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", TargetID: "target", ObserverID: "viewer", Revision: 1, FPS: 30}}, func(f FlowerComputerFrame) { frames <- f })
	release()
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	select {
	case f := <-frames:
		if f.ErrorCode != "" || f.ResourceRef == "" {
			t.Fatalf("unexpected frame: %+v", f)
		}
	case <-ctx.Done():
		t.Fatal("no frame after gate became available")
	}
}

func TestComputerViewerOwnershipAndBackpressure(t *testing.T) {
	executor := newLiveFrameExecutor(t)
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	defer runtime.Close()
	control := runtime.controlForTarget("target")
	call := TargetToolCall{ThreadID: "thread", TurnID: "turn", RunID: "run", TargetID: "target"}
	control.bindView(call, TargetDescriptor{ID: "target", Kind: "browser.connected", DisplayName: "Chrome — about:blank"})
	service := &Service{targetToolExecutor: runtime}
	if owner := service.activeComputerView("thread", "turn", "run"); owner == nil || owner.Label != "Chrome" || owner.Blocked {
		t.Fatal(owner)
	}
	control.observeTitle(call, map[string]any{"title": "Fixture title", "observation": map[string]any{}})
	if owner := service.activeComputerView("thread", "turn", "run"); owner == nil || owner.Label != "Fixture title" {
		t.Fatal(owner)
	}
	if service.activeComputerView("thread", "turn", "next") != nil || service.activeComputerView("thread", "other", "run") != nil || service.activeComputerView("peer", "turn", "run") != nil {
		t.Fatal("viewer crossed execution boundary")
	}
	request := ComputerViewerRequest{ThreadID: "thread", TurnID: "turn", RunID: "run", TargetID: "target", ObserverID: "first", Revision: 1, FPS: 3}
	stale := request
	stale.RunID = "old"
	if stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: stale}, func(FlowerComputerFrame) {}); err == nil {
		stop()
		t.Fatal("stale observer")
	}
	frames := make(chan FlowerComputerFrame, 10)
	read := func() FlowerComputerFrame {
		t.Helper()
		select {
		case frame := <-frames:
			return frame
		case <-time.After(3 * time.Second):
			t.Fatal("missing frame")
			return FlowerComputerFrame{}
		}
	}
	for _, id := range []string{"first", "second"} {
		req := request
		req.ObserverID = id
		stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: req}, func(frame FlowerComputerFrame) { frames <- frame })
		if err != nil {
			t.Fatal(err)
		}
		defer stop()
		if frame := read(); frame.SessionID != id || frame.Sequence != 1 || frame.ResourceRef == "" {
			t.Fatal(frame)
		}
	}
	changed := request
	changed.Revision++
	changed.FPS = 30
	if !runtime.updateComputerFrameRate(request, changed) || runtime.updateComputerFrameRate(request, changed) {
		t.Fatal("revision not enforced")
	}
	if frame := read(); frame.ViewerRevision != 2 || frame.Sequence != 2 || frame.SessionID != "first" {
		t.Fatal(frame)
	}
	time.Sleep(110 * time.Millisecond)
	if executor.calls.Load() != 3 {
		t.Fatal("unread frames must suppress captures")
	}
	runtime.mu.RLock()
	runtime.stopTargetViewersLocked("target", true)
	runtime.mu.RUnlock()
	failed := map[string]bool{}
	for range 2 {
		f := read()
		if f.ErrorCode != "computer_view_disconnected" {
			t.Fatal(f)
		}
		failed[f.SessionID] = true
	}
	if len(failed) != 2 {
		t.Fatal("target disconnect missed an observer")
	}
	control.mu.Lock()
	control.pauseForUser()
	control.mu.Unlock()
	if owner := service.activeComputerView("thread", "turn", "run"); owner == nil || owner.Label != "" || !owner.Blocked {
		t.Fatal("pause leaked label")
	}
	runtime.releaseComputerControl("thread", "run")
	if service.activeComputerView("thread", "turn", "run") != nil {
		t.Fatal("terminal owner retained")
	}
}

func TestComputerBusyViewerDoesNotDispatch(t *testing.T) {
	executor := newLiveFrameExecutor(t)
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	defer runtime.Close()
	_, release, err := runtime.acquireComputerControl(t.Context(), TargetToolCall{ThreadID: "thread", TurnID: "turn", RunID: "run", TargetID: "target"})
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	frames := make(chan FlowerComputerFrame, 4)
	stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", TurnID: "turn", RunID: "run", TargetID: "target", ObserverID: "viewer", Revision: 1, FPS: 5}}, func(frame FlowerComputerFrame) { frames <- frame })
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	select {
	case frame := <-frames:
		if !frame.Busy || frame.ErrorCode != "" || frame.ResourceRef != "" || executor.calls.Load() != 0 {
			t.Fatal(frame)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("no busy signal")
	}
}

func TestComputerViewerSkipsOnlyConfirmedInvalidation(t *testing.T) {
	executor := newLiveFrameExecutor(t)
	count := atomic.Int32{}
	adapter := scriptTestExecutor{fn: func(ctx context.Context, c TargetToolCall) (TargetToolResult, error) {
		if count.Add(1) == 1 {
			return computerObservationFailure(c, map[string]any{"observation_invalidated": true, "observation_stage": "safety_scan", "reason": "document_changed", "action_executed": false}, "fixture")
		}
		return executor.ExecuteTargetTool(ctx, c)
	}}
	runtime := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": adapter}, t.TempDir())
	defer runtime.Close()
	acquireLiveFrameTestTarget(t, runtime, "thread")
	frames := make(chan FlowerComputerFrame, 4)
	stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", TargetID: "target", ObserverID: "viewer", Revision: 1, FPS: 10}}, func(frame FlowerComputerFrame) { frames <- frame })
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	select {
	case f := <-frames:
		if f.ResourceRef == "" || f.ErrorCode != "" || count.Load() != 2 {
			t.Fatal(f)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("no sample after invalidation")
	}
	facts := map[string]any{"observation_invalidated": true, "action_executed": false, "observation_stage": "capture", "reason": "unknown"}
	result := TargetToolResult{Result: facts}
	if computerSampleInvalidated(result, nil) {
		t.Fatal("unclassified observation failure was suppressed")
	}
	facts["reason"] = "candidate_changed"
	if !computerSampleInvalidated(result, nil) {
		t.Fatal("typed candidate invalidation was not recognized")
	}
	for _, code := range []string{"TARGET_NOT_ALLOWED", "TARGET_PERMISSION_REQUIRED", "TARGET_CONNECTION_REQUIRED"} {
		if computerSampleInvalidated(result, computerTargetFailure(TargetToolCall{}, code)) {
			t.Fatal(code)
		}
	}
}
