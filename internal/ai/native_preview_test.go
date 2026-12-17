package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestNativeDesktopPreviewBoundedToPublicWindow(t *testing.T) {
	var buffer bytes.Buffer
	if err := jpeg.Encode(&buffer, image.NewRGBA(image.Rect(0, 0, 16, 8)), nil); err != nil {
		t.Fatal(err)
	}
	body := buffer.Bytes()
	call := TargetToolCall{TargetID: "macos-window-example", liveFrame: true, previewWidth: 16, previewHeight: 8}
	hash := fmt.Sprintf("%x", sha256.Sum256(body))
	attachment := TargetToolAttachment{ResourceRef: "computer://" + call.TargetID + "/" + hash, SHA256: hash, MIMEType: "image/jpeg", SizeBytes: int64(len(body))}
	if c, err := checkedComputerPreview(call, attachment, body); err != nil || c.Width != 16 {
		t.Fatal(err)
	}
	if validateComputerFrame(attachment, body) == nil {
		t.Fatal("preview escaped into durable media")
	}
	for i := range 6 {
		bad := call
		switch i {
		case 0:
			bad.liveFrame = false
		case 1:
			bad.userInput = true
		case 2:
			bad.TargetID = "macos-window-other"
		case 3:
			bad.previewWidth--
		case 4:
			bad.previewHeight--
		case 5:
			bad.TargetID = "browser-main"
		}
		if validateComputerResultFrame(bad, attachment, body) == nil {
			t.Fatalf("accepted invalid preview %d", i)
		}
	}
	body[len(body)-1] ^= 1
	if validateComputerResultFrame(call, attachment, body) == nil {
		t.Fatal("accepted changed preview")
	}
}

func TestNativeDesktopFeedbackScopeAndRevocation(t *testing.T) {
	native := NewNativeDesktopTargetExecutor("")
	r := NewComputerUseRuntime(NewTargetRegistry(), nil, t.TempDir())
	req := ComputerViewerRequest{ThreadID: "thread", TurnID: "turn", RunID: "run", TargetID: "macos-window-one", ObserverID: "observer", Revision: 1, PreviewWidth: 720, PreviewHeight: 480}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	sampler := &computerLiveSampler{ctx: ctx, request: req}
	r.liveFrames = map[string]*computerLiveSampler{"observer": sampler}
	call := TargetToolCall{ThreadID: req.ThreadID, TurnID: req.TurnID, RunID: req.RunID, TargetID: req.TargetID}
	scope := r.nativeFeedbackScope(call, native)
	if scope == "" {
		t.Fatal("no native feedback")
	}
	for i := range 8 {
		other := call
		switch i {
		case 0:
			other.ThreadID = "next"
		case 1:
			other.TurnID = "next"
		case 2:
			other.RunID = "next"
		case 3:
			other.TargetID = "macos-window-other"
		case 4:
			other.userInput = true
		case 5:
			other.recoveryObservation = true
		case 6:
			other.liveFrame = true
		case 7:
			other.interactionID = "private"
		}
		if r.nativeFeedbackScope(other, native) != "" {
			t.Fatalf("leaked scope %d", i)
		}
	}
	resized := req
	resized.Revision++
	resized.PreviewWidth = 640
	if !r.updateComputerFrameRate(req, resized) || r.nativeFeedbackScope(call, native) != scope {
		t.Fatal("resize restarted feedback")
	}
	hidden := resized
	hidden.Revision++
	hidden.HideFeedback = true
	if !r.updateComputerFrameRate(resized, hidden) || r.nativeFeedbackScope(call, native) != "" || sampler.endFeedback != nil {
		t.Fatal("feedback not revoked")
	}
	reopened := hidden
	reopened.Revision++
	reopened.HideFeedback = false
	if !r.updateComputerFrameRate(hidden, reopened) || r.nativeFeedbackScope(call, native) == scope {
		t.Fatal("reused a retired scope")
	}
	cancel()
	if r.nativeFeedbackScope(call, native) != "" {
		t.Fatal("disconnected observer")
	}
}

func TestNativeDesktopPointerProvenanceAndBinaryFraming(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX wire fixture")
	}
	helper := filepath.Join(t.TempDir(), "native")
	if err := os.WriteFile(helper, []byte(`#!/usr/bin/env python3
import json,sys
for line in sys.stdin:
 r=json.loads(line)
 def send(kind,**extra):print(json.dumps(dict(type=kind,request_id=r['request_id'],target_id=r['target_id'],**extra)),flush=True)
 if r['tool_name']=='computer_capture_screenshot':
  send('result',media_bytes=3,payload=dict(screenshot_mime='image/jpeg',viewport_key='v'*36),safety=dict(level='routine',safe_to_capture=True,safe_to_send_to_model=True))
  sys.stdout.buffer.write(bytes([255,10,0]));sys.stdout.buffer.flush()
 elif r['tool_name']=='computer_observe':
  send('started')
  print('{"type":"result"}',flush=True)
 else:
  send('started')
  event=dict(kind='press',viewport_key='v'*36,x=0.25,y=0.5)
  print(json.dumps(dict(type='pointer',request_id='other',target_id=r['target_id'],pointer=event)),flush=True)
  send('pointer',pointer=event)
  send('result',payload={})
`), 0700); err != nil {
		t.Fatal(err)
	}
	executor := NewNativeDesktopTargetExecutor(helper)
	defer executor.Close()
	call := TargetToolCall{TargetID: "macos-window-one", ToolName: "computer_capture_screenshot", liveFrame: true, previewWidth: 640, previewHeight: 392}
	result, err := executor.ExecuteTargetTool(t.Context(), call)
	if err != nil || !bytes.Equal(result.frameBytes, []byte{255, 10, 0}) || len(executor.media) != 0 {
		t.Fatalf("binary frame: %v", err)
	}
	var seen []computerPointer
	call.liveFrame = false
	call.ToolName = "computer.action"
	call.observePointer = func(p computerPointer) { seen = append(seen, p) }
	if _, err := executor.ExecuteTargetTool(t.Context(), call); err != nil || len(seen) != 1 || seen[0].X != .25 {
		t.Fatal(seen, err)
	}
	call.ToolName = "computer_observe"
	if _, err := executor.ExecuteTargetTool(t.Context(), call); err == nil {
		t.Fatal("started supplied missing result identity")
	}
	call.ToolName = "computer_capture_screenshot"
	if _, err := executor.ExecuteTargetTool(t.Context(), call); err == nil {
		t.Fatal("binary media on model path")
	}
}

type suspendingPreview struct{ *liveFrameExecutor }

func (e suspendingPreview) ExecuteTargetTool(ctx context.Context, call TargetToolCall) (TargetToolResult, error) {
	if call.TurnID != "" || call.RunID != "" {
		return TargetToolResult{}, fmt.Errorf("passive call requires model authority")
	}
	if e.calls.Add(1) == 1 {
		return TargetToolResult{}, errNativePreviewSuspended
	}
	return e.liveFrameExecutor.ExecuteTargetTool(ctx, call)
}
func TestComputerLiveFrameSuspendsAndRecoversSameObserver(t *testing.T) {
	executor := suspendingPreview{newLiveFrameExecutor(t)}
	r := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"target": executor}, t.TempDir())
	defer r.Close()
	acquireLiveFrameTestTarget(t, r, "thread")
	frames := make(chan FlowerComputerFrame, 8)
	stop, err := r.startComputerLiveFrames(t.Context(), computerLiveRequest{ComputerViewerRequest: ComputerViewerRequest{ThreadID: "thread", TargetID: "target", ObserverID: "one", Revision: 2, FPS: 15}}, func(frame FlowerComputerFrame) { frames <- frame })
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	for i := range 2 {
		select {
		case f := <-frames:
			if f.ErrorCode != "" || f.ViewerRevision != 2 || f.Suspended != (i == 0) || (f.ResourceRef == "") != (i == 0) {
				t.Fatal(f)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("missing suspend or resume")
		}
	}
}

// The Desktop qualification runner supplies both an isolated app and the
// freshly signed helper. Never discover a replacement by name alone.
func TestNativeDesktopPreviewQualification(t *testing.T) {
	root := os.Getenv("FLOEGENCE_TEST_ARTIFACTS")
	id := os.Getenv("REDEVEN_PREVIEW_FIXTURE_ID")
	if runtime.GOOS != "darwin" || !strings.HasPrefix(id, "dev.floegence.preview.p") || root == "" {
		t.Skip("requires isolated macOS preview fixture")
	}
	control := filepath.Join(os.Getenv("FLOEGENCE_TEST_RUN_DIR"), "t", "lab-command")
	if !filepath.IsAbs(root) || control != os.Getenv("REDEVEN_PREVIEW_FIXTURE_CONTROL") {
		t.Fatal("fixture control")
	}
	native := NewNativeDesktopTargetExecutor(filepath.Join(root, "redeven-computer-host"))
	defer native.Close()
	targets, err := native.ListTargets(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var target string
	for _, candidate := range targets {
		if candidate.AppBundleID == id && strings.Contains(candidate.DisplayName, "Preview Lab") {
			if target != "" {
				t.Fatal("ambiguous fixture")
			}
			target = candidate.ID
		}
	}
	if target == "" {
		t.Fatal("no fixture")
	}
	call := TargetToolCall{TargetID: target, ToolName: "computer_capture_screenshot", liveFrame: true, fullAccess: true, previewWidth: 598, previewHeight: 336}
	prior := ""
	for _, step := range []string{"start", "sheet", "dismiss", "menu", "move", "resize", "minimize", "restore", "open", "dismiss"} {
		if step != "start" {
			if err := os.WriteFile(control, []byte(step), 0600); err != nil {
				t.Fatal(err)
			}
		}
		for n := 0; n < 4; n++ {
			time.Sleep(time.Second / 5)
			result, err := native.ExecuteTargetTool(t.Context(), call)
			if errors.Is(err, errNativePreviewSuspended) {
				t.Log(step, n, "suspended")
				if n == 3 && step != "minimize" {
					t.Fatal("did not resume")
				}
				continue
			}
			if err != nil {
				t.Fatalf("%s %d: %T %v", step, n, err, err)
			}
			if step == "minimize" && n == 3 {
				t.Fatal("captured minimized surface")
			}
			if len(result.Attachments) != 1 {
				t.Fatalf("%s: missing image, safety=%v", step, result.Safety)
			}
			c, err := checkedComputerPreview(call, result.Attachments[0], result.frameBytes)
			if err != nil {
				t.Fatal(err)
			}
			if result.viewportKey != prior {
				t.Log(step, n, c.Width, c.Height, result.Attachments[0].MIMEType, "new viewport")
				prior = result.viewportKey
			}
		}
	}
}
