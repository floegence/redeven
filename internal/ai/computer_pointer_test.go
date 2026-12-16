package ai

import (
	"bufio"
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

const pointerViewport = "b5b95374-1e98-4a37-ac2c-014f54093ca7"

func TestComputerPointerCarrierChecksScopeAndLeavesResult(t *testing.T) {
	var wire strings.Builder
	fmt.Fprintf(&wire, `{"pointer":{"kind":"release","viewport_key":%q},"id":"request","target_id":"target"}`+"\n", pointerViewport)
	fmt.Fprintf(&wire, `{"pointer":{"kind":"press","x":null,"y":0.7,"viewport_key":%q},"id":"request","target_id":"target"}`+"\n", pointerViewport)
	for _, id := range []string{"wrong", "request"} {
		fmt.Fprintf(&wire, `{"pointer":{"kind":"release","x":0.3,"y":0.7,"viewport_key":%q},"id":%q,"target_id":"target"}`+"\n", pointerViewport, id)
	}
	wire.WriteString(`{"result":{"ok":true}}`)
	reader := bufio.NewReader(strings.NewReader(wire.String()))
	var seen []computerPointer
	if err := readComputerPointers(reader, "request", "target", func(p computerPointer) { seen = append(seen, p) }); err != nil {
		t.Fatal(err)
	}
	if len(seen) != 1 || seen[0].Kind != "release" || seen[0].X != .3 {
		t.Fatal(seen)
	}
	if result, _ := reader.ReadString('\n'); result != `{"result":{"ok":true}}` {
		t.Fatal(result)
	}
}

type pointerTestExecutor struct{ *liveFrameExecutor }

func (e pointerTestExecutor) ExecuteTargetTool(ctx context.Context, call TargetToolCall) (TargetToolResult, error) {
	result, err := e.liveFrameExecutor.ExecuteTargetTool(ctx, call)
	result.viewportKey = pointerViewport
	result.Result = map[string]any{"action_executed": false}
	return result, err
}

func TestComputerPointerObserverBoundToRunAndDecodedViewport(t *testing.T) {
	registry := NewTargetRegistry()

	executor := pointerTestExecutor{newLiveFrameExecutor(t)}
	runtime := NewComputerUseRuntime(registry, map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	defer runtime.Close()
	acquireLiveFrameTestTarget(t, runtime, "thread")
	frames := make(chan FlowerComputerFrame, 16)
	stop, err := runtime.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", TargetID: "target", ObserverID: "session", Revision: 1}}, func(f FlowerComputerFrame) { frames <- f })
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	take := func() FlowerComputerFrame {
		t.Helper()
		select {
		case f := <-frames:
			return f
		case <-time.After(2 * time.Second):
			t.Fatal("no frame")
			return FlowerComputerFrame{}
		}
	}
	first := take()
	if first.ViewportKey != pointerViewport {
		t.Fatal(first)
	}
	call := TargetToolCall{ThreadID: "thread", TargetID: "target", RunID: "run"}
	send := runtime.pointerObserver(call)
	if send == nil {
		t.Fatal("missing public observer")
	}
	for i := range 5 {
		other := call
		switch i {
		case 0:
			other.RunID = "other"
		case 1:
			other.TargetID = "other"
		case 2:
			other.ThreadID = "other"
		case 3:
			other.userInput = true
		case 4:
			other.recoveryObservation = true
		}
		if runtime.pointerObserver(other) != nil {
			t.Fatalf("leaked observer %d", i)
		}
	}
	send(computerPointer{Kind: "move", ViewportKey: "old"})
	for _, kind := range []string{"move", "press", "release"} {
		send(computerPointer{Kind: kind, ViewportKey: pointerViewport})
	}
	for i, kind := range []string{"move", "press", "release"} {
		f := take()
		if f.Pointer == nil || f.Pointer.Kind != kind || f.Sequence != first.Sequence+uint64(i)+1 || f.ResourceRef != "" || f.ViewerRevision != 1 {
			t.Fatal(f)
		}
	}
	if executor.calls.Load() != 1 {
		t.Fatal("pointer input triggered capture")
	}
	stop()
	send(computerPointer{Kind: "release", ViewportKey: pointerViewport})
	if len(frames) != 0 || runtime.pointerObserver(call) != nil {
		t.Fatal("stopped observer received input")
	}
}

func TestComputerPointerQueueKeepsFrameAndCoalescesDrag(t *testing.T) {
	s := &Service{}
	sub := &flowerLiveSubscriber{media: make(chan *flowerLiveEncodedBatch, 1)}
	frame := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{Kind: FlowerLiveStreamComputerFrame, ComputerFrame: &FlowerComputerFrame{Sequence: 1}})
	if !replaceFlowerLiveSubscriberMediaLocked(s, sub, frame) {
		t.Fatal("frame")
	}
	for _, kind := range []string{"press", "drag", "drag", "release"} {
		enqueueComputerPointerLocked(s, sub, kind, frame)
	}
	if len(sub.pointers) != 3 || len(sub.media) != 1 || s.flowerLiveQueuedBytes != frame.bytes()*4 {
		t.Fatal("incorrect queue accounting")
	}
	clearComputerPointersLocked(s, sub)
	if s.flowerLiveQueuedBytes != frame.bytes() || sub.mediaBytes != frame.bytes() {
		t.Fatal("pointer bytes leaked")
	}
}
