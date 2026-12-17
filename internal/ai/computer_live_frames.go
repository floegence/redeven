package ai

import (
	"context"
	"errors"
	"image"
	"log/slog"
	"strconv"
	"time"
)

type livePointer struct {
	revision uint64
	at       time.Time
	value    computerPointer
}

// Snapshot only already admitted public viewers. A late response can never
// reach a replacement observer, even if it reuses the same connection.
func (r *ComputerUseRuntime) pointerObserver(call TargetToolCall) func(computerPointer) {
	if call.userInput || call.liveFrame || call.recoveryObservation || call.interactionID != "" {
		return nil
	}
	var sinks []func(computerPointer)
	r.mu.RLock()
	defer r.mu.RUnlock()
	for _, sampler := range r.liveFrames {
		req := sampler.request
		if req.HideFeedback || req.InteractionID != "" || req.TargetID != call.TargetID || req.ThreadID != call.ThreadID || req.TurnID != call.TurnID || req.RunID != call.RunID || sampler.ctx.Err() != nil || len(sampler.frames) == 0 {
			continue
		}
		frame := sampler.frames[len(sampler.frames)-1].frame
		if frame.ViewportKey == "" || frame.ViewerRevision != req.Revision {
			continue
		}
		sinks = append(sinks, func(p computerPointer) {
			if p.ViewportKey != frame.ViewportKey || sampler.ctx.Err() != nil {
				return
			}
			// Reserve space for button transitions when the observer falls behind.
			if (p.Kind == "move" || p.Kind == "drag") && len(sampler.pointers) >= 16 {
				return
			}
			select {
			case sampler.pointers <- livePointer{req.Revision, time.Now(), p}:
			default:
			}
		})
	}
	if len(sinks) == 0 {
		return nil
	}
	return func(p computerPointer) {
		for _, send := range sinks {
			send(p)
		}
	}
}

// Caller holds r.mu. Never wait for helper I/O under the observation lock.
func (s *computerLiveSampler) clearFeedback() {
	if end := s.endFeedback; end != nil {
		s.endFeedback, s.feedbackScope = nil, ""
		go end()
	}
}

type computerLiveSampler struct {
	feedbackScope string
	endFeedback   func()
	pointers      chan livePointer
	awaitingRead  bool
	refresh       chan struct{}
	disconnect    func()
	ctx           context.Context
	cancel        context.CancelFunc
	done          chan struct{}
	request       ComputerViewerRequest
	frames        []computerLiveImage
}
type computerLiveImage struct {
	frame FlowerComputerFrame
	body  []byte
}
type computerLiveRequest struct {
	ComputerViewerRequest
	begin       func(context.Context) (context.Context, func(), error)
	privateCall TargetToolCall
	validate    func(context.Context) error
}

const computerLiveFrameInterval = time.Second / 3

func computerFrameInterval(fps int) (time.Duration, error) {
	switch fps {
	case 0, 3:
		return computerLiveFrameInterval, nil
	case 5, 10, 15, 30:
		return time.Second / time.Duration(fps), nil
	}
	return 0, errors.New("invalid computer frame rate")
}

var errNativePreviewSuspended = errors.New("native preview surface hidden")
var errComputerViewerDisconnected = errors.New("computer viewer disconnected")

// The map is indexed by observer, not target. Callers hold r.mu for reading
// or writing. Cancellation never waits for a dispatched capture under this lock.
func (r *ComputerUseRuntime) stopTargetViewersLocked(id string, disconnected bool) {
	for _, sampler := range r.liveFrames {
		if sampler.request.TargetID != id {
			continue
		}
		if disconnected && sampler.disconnect != nil {
			sampler.disconnect()
		} else {
			sampler.cancel()
		}
	}
}

func (r *ComputerUseRuntime) updateComputerFrameRate(previous, next ComputerViewerRequest) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	sampler := r.liveFrames[previous.ObserverID]
	if sampler == nil || sampler.ctx.Err() != nil || sampler.request != previous || previous.InteractionID != "" || next.Revision <= previous.Revision {
		return false
	}
	expected := previous
	expected.PreviewWidth, expected.PreviewHeight, expected.HideFeedback = next.PreviewWidth, next.PreviewHeight, next.HideFeedback
	expected.FPS, expected.Revision, expected.ResourceRef = next.FPS, next.Revision, next.ResourceRef
	if next != expected {
		return false
	}
	if next.HideFeedback || next.PreviewWidth == 0 {
		sampler.clearFeedback()
	}
	sampler.request = next
	sampler.awaitingRead = false
	select {
	case sampler.refresh <- struct{}{}:
	default:
	}
	return true
}

// Caller holds the control mutex. Internal observers without a supplied
// execution identity are pinned to the owner present at admission.
func (request ComputerViewerRequest) matchesOwner(control *computerTargetControl) bool {
	return control.threadID == request.ThreadID && control.turnID == request.TurnID && control.runID == request.RunID
}

// Discard only a typed, read-only invalidation on this target. A takeover,
// target change, or unclassified failure must stop the viewer instead.
func computerSampleInvalidated(result TargetToolResult, err error) bool {
	var failure *targetToolPolicyError
	if len(result.Attachments) != 0 || takeoverResult(result, err) || err != nil && (!errors.As(err, &failure) || failure.code != "target_observation_unavailable") {
		return false
	}
	p, _ := result.Result.(map[string]any)
	if p["action_executed"] != false || p["preparation_executed"] == true || p["target_changed"] == true || len(computerInputProgress(p["input_progress"])) != 0 {
		return false
	}
	stage, _ := p["observation_stage"].(string)
	return stage == "capture" && p["reason"] == "viewport_unstable" ||
		computerObservationStage(stage) != "unknown" && p["observation_invalidated"] == true && (p["reason"] == "document_changed" || p["reason"] == "candidate_changed")
}

// One bounded sampler owns either public observations or observer-private pixels.
// Input waiters acquire the target before another passive sample can start.
func (r *ComputerUseRuntime) startComputerLiveFrames(ctx context.Context, request computerLiveRequest, publish func(FlowerComputerFrame)) (_ func(), startErr error) {
	if r == nil || publish == nil || request.ThreadID == "" || request.ObserverID == "" || request.TargetID == "" {
		return nil, errors.New("invalid computer live frame session")
	}
	interval, err := computerFrameInterval(request.FPS)
	if err != nil {
		return nil, err
	}
	private := request.InteractionID != ""
	var finish func()
	if request.begin != nil {
		ctx, finish, err = request.begin(ctx)
		if err != nil {
			return nil, err
		}
		defer func() {
			if startErr != nil {
				finish()
			}
		}()
	}
	call := TargetToolCall{liveFrame: true, ThreadID: request.ThreadID, TargetID: request.TargetID, ToolName: "computer_capture_screenshot"}
	if private {
		if request.validate == nil {
			return nil, errors.New("missing private viewer authority")
		}
		call = request.privateCall
		call.ToolName, call.Arguments, call.userInput, call.liveFrame = "computer_capture_screenshot", nil, true, true
		_, release, err := r.acquireComputerControl(ctx, call)
		if err != nil {
			return nil, err
		}
		defer release()
	}
	if request.validate != nil {
		err = request.validate(ctx)
	}
	if err != nil {
		return nil, err
	}
	key := request.ObserverID
	r.mu.Lock()
	if r.closed || ctx.Err() != nil {
		r.mu.Unlock()
		return nil, errors.New("computer viewer unavailable")
	}
	// Admission is metadata-only for passive observers. Only an actual
	// sample competes for the action gate, and then only without waiting.
	owned := private
	if control := r.controls[request.TargetID]; !private && control != nil {
		control.mu.Lock()
		if request.TurnID == "" && request.RunID == "" {
			request.TurnID, request.RunID = control.turnID, control.runID
		}
		owned = request.matchesOwner(control)
		control.mu.Unlock()
	}
	if !owned {
		r.mu.Unlock()
		return nil, computerTargetFailure(call, "TARGET_NOT_ALLOWED")
	}
	if len(r.liveFrames) >= 8 || r.liveFrames[key] != nil {
		r.mu.Unlock()
		return nil, errors.New("computer live viewer limit reached")
	}
	if r.liveFrames == nil {
		r.liveFrames = make(map[string]*computerLiveSampler)
	}
	liveCtx, stopWithCause := context.WithCancelCause(ctx)
	cancel := func() { stopWithCause(nil) }
	sampler := &computerLiveSampler{ctx: liveCtx, pointers: make(chan livePointer, 32), refresh: make(chan struct{}, 1), disconnect: func() { stopWithCause(errComputerViewerDisconnected) }, cancel: cancel, done: make(chan struct{}), request: request.ComputerViewerRequest}
	r.liveFrames[key] = sampler
	r.liveWG.Add(1)
	r.mu.Unlock()
	stop := func() { cancel(); <-sampler.done }
	go func() {
		if finish != nil {
			defer finish()
		}
		defer r.liveWG.Done()
		defer func() {
			cancel()
			r.mu.Lock()
			sampler.clearFeedback()
			if r.liveFrames[key] == sampler {
				delete(r.liveFrames, key)
			}
			r.mu.Unlock()
			close(sampler.done)
		}()
		var sequence, frames, skips, invalidated uint64
		suspended := false
		started := time.Now()
		lastSignal := started
		var first, slowest time.Duration
		nextFrame := func() FlowerComputerFrame {
			sequence++
			return FlowerComputerFrame{ThreadID: request.ThreadID, SessionID: request.ObserverID, TargetID: request.TargetID, ViewerRevision: request.Revision, InteractionID: request.InteractionID, MIMEType: "image/png", Sequence: sequence, CapturedAtMS: time.Now().UnixMilli()}
		}
		defer func() {
			if errors.Is(context.Cause(liveCtx), errComputerViewerDisconnected) {
				r.mu.RLock()
				request.Revision = sampler.request.Revision
				r.mu.RUnlock()
				frame := nextFrame()
				frame.ErrorCode = "computer_view_disconnected"
				publish(frame)
			}
			slog.Info("computer viewer finished", "thread_id", request.ThreadID, "target_id", request.TargetID, "frames", frames, "busy_skips", skips, "invalidations", invalidated, "first_frame_ms", first.Milliseconds(), "max_capture_ms", slowest.Milliseconds(), "elapsed_ms", time.Since(started).Milliseconds())
		}()
		busy := func() bool {
			if !private && time.Since(lastSignal) >= time.Second && liveCtx.Err() == nil {
				frame := nextFrame()
				frame.Busy = true
				publish(frame)
				lastSignal = time.Now()
			}
			return true
		}
		capture := func() bool {
			r.mu.RLock()
			waiting := sampler.awaitingRead
			if !private {
				// The owner identity is checked under control.mu at admission.
				// Passive reads use current grants, never a model invocation snapshot.
				call.previewWidth, call.previewHeight = sampler.request.PreviewWidth, sampler.request.PreviewHeight
			}
			request.Revision = sampler.request.Revision
			r.mu.RUnlock()
			if waiting {
				return true
			}
			call.passiveCapture = true
			control, unlock, err := r.acquireComputerControl(liveCtx, call)
			if errors.Is(err, errComputerCaptureBusy) {
				skips++
				return busy()
			}
			var result TargetToolResult
			var dimensions image.Config
			var body []byte
			if err == nil {
				// A closed viewer drains its already dispatched screenshot without killing
				// the shared browser helper. Validation and lock admission remain cancelable.
				if request.validate != nil {
					err = request.validate(liveCtx)
				}
				if err == nil && !private {
					control.mu.Lock()
					match := request.matchesOwner(control)
					control.mu.Unlock()
					if !match {
						unlock()
						return false
					}
				}
				if err == nil && liveCtx.Err() == nil {
					began := time.Now()
					if private {
						control.mu.Lock()
						control.threadID, control.turnID, control.runID = call.ThreadID, call.TurnID, call.RunID
						control.pauseForUser()
						control.mu.Unlock()
						captureCtx, done := context.WithTimeout(context.WithoutCancel(liveCtx), 5*time.Second)
						body, err = r.executeComputerUserInputLocked(captureCtx, call)
						done()
					} else {
						result, err = r.executeComputerToolLocked(liveCtx, call, control)
						if err == nil && result.Safety != nil && result.Safety.Level == "takeover" {
							err = &targetToolPolicyError{code: "interaction_takeover_required", tool: call.ToolName, target: call.TargetID, safety: result.Safety}
						}
						if computerSampleInvalidated(result, err) {
							slowest = max(slowest, time.Since(began))
							invalidated++
							unlock()
							return busy()
						}
						if payload, _ := result.Result.(map[string]any); err == nil && payload["target_changed"] == true {
							err = computerTargetFailure(call, "TARGET_CONNECTION_REQUIRED")
						}
						if err == nil && len(result.Attachments) != 1 {
							err = errors.New("computer observation unavailable")
						}
						if err == nil {
							body = result.frameBytes
							dimensions, err = checkedComputerPreview(call, result.Attachments[0], body)
						}
					}
					slowest = max(slowest, time.Since(began))
				}
				unlock()
			}
			if liveCtx.Err() != nil {
				return false
			}
			r.mu.Lock()
			if err == nil && request.Revision != sampler.request.Revision && !private && (call.previewWidth != sampler.request.PreviewWidth || call.previewHeight != sampler.request.PreviewHeight) {
				r.mu.Unlock()
				return true
			}
			request.Revision = sampler.request.Revision
			frame := nextFrame()
			if !private && errors.Is(err, errNativePreviewSuspended) {
				sampler.frames = nil
				sampler.clearFeedback()
				r.mu.Unlock()
				if !suspended || time.Since(lastSignal) >= time.Second {
					frame.Suspended, frame.Busy = true, true
					publish(frame)
					lastSignal = time.Now()
				}
				suspended = true
				return true
			}
			suspended = false
			if err != nil {
				cancel()
			}
			r.mu.Unlock()
			if err != nil {
				frame.ErrorCode = "computer_view_unavailable"
				var failure *targetToolPolicyError
				if errors.As(err, &failure) {
					switch failure.code {
					case "interaction_takeover_required":
						frame.ErrorCode = "computer_control_required"
						frame.AssistanceKind = computerAssistanceKind(computerPauseSafety(result, err))
					case "target_permission_required", "target_not_allowed", "target_connection_required", "target_in_use":
						frame.ErrorCode = "computer_view_disconnected"
					}
				}
				slog.Info("computer viewer stopped", "thread_id", request.ThreadID, "target_id", request.TargetID, "reason", frame.ErrorCode, "assistance", frame.AssistanceKind)
				publish(frame)
				return false
			}
			if private {
				frame.FrameID = strconv.FormatUint(sequence, 10)
			} else {
				frame.ResourceRef, frame.SHA256 = result.Attachments[0].ResourceRef, result.Attachments[0].SHA256
				frame.ViewportKey = result.viewportKey
				frame.MIMEType = result.Attachments[0].MIMEType
				frame.Width, frame.Height = dimensions.Width, dimensions.Height
			}
			r.mu.Lock()
			if liveCtx.Err() != nil {
				r.mu.Unlock()
				return false
			}
			frame.ViewerRevision = sampler.request.Revision
			sampler.frames = append(sampler.frames, computerLiveImage{frame: frame, body: body})
			sampler.awaitingRead = true
			if len(sampler.frames) > 2 {
				sampler.frames = append([]computerLiveImage(nil), sampler.frames[len(sampler.frames)-2:]...)
			}
			r.mu.Unlock()
			frames++
			if frames == 1 {
				first = time.Since(started)
			}
			lastSignal = time.Now()
			publish(frame)
			return true
		}
		// A slow capture must not cause back-to-back catch-up screenshots.
		timer := time.NewTimer(0)
		defer timer.Stop()
		for {
			select {
			case <-liveCtx.Done():
				return
			case event := <-sampler.pointers:
				r.mu.RLock()
				current := sampler.request.Revision == event.revision && len(sampler.frames) > 0 && sampler.frames[len(sampler.frames)-1].frame.ViewportKey == event.value.ViewportKey
				r.mu.RUnlock()
				if current && liveCtx.Err() == nil && time.Since(event.at) < time.Second {
					frame := nextFrame()
					frame.ViewerRevision, frame.CapturedAtMS, frame.Pointer = event.revision, event.at.UnixMilli(), &event.value
					frame.MIMEType = ""
					publish(frame)
				}
				continue
			case <-sampler.refresh:
				r.mu.RLock()
				interval, _ = computerFrameInterval(sampler.request.FPS)
				r.mu.RUnlock()
			case <-timer.C:
				if !capture() {
					return
				}
			}
			if suspended {
				timer.Reset(max(interval, 500*time.Millisecond))
			} else {
				timer.Reset(interval)
			}
		}
	}()
	return stop, nil
}

// Public media lookup never resolves private viewing frames.
func (r *ComputerUseRuntime) ResolveComputerLiveFrame(ctx context.Context, threadID, targetID, ref string) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	var body []byte
	for _, sampler := range r.liveFrames {
		if sampler.ctx.Err() != nil || sampler.request.InteractionID != "" || sampler.request.ThreadID != threadID || sampler.request.TargetID != targetID {
			continue
		}
		for _, frame := range sampler.frames {
			if frame.frame.ResourceRef == ref {
				if sampler.frames[len(sampler.frames)-1].frame.ResourceRef == ref {
					sampler.awaitingRead = false
				}
				body = frame.body
			}
		}
	}
	if body != nil {
		return append([]byte(nil), body...), nil
	}
	return nil, errors.New("computer live frame is unavailable")
}

func (r *ComputerUseRuntime) resolvePrivateComputerFrame(request ComputerPrivateFrameRequest) ([]byte, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	sampler := r.liveFrames[request.ObserverID]
	if sampler != nil && sampler.ctx.Err() == nil && sampler.request.Revision == request.ViewerRevision && sampler.request.ThreadID == request.ThreadID && sampler.request.InteractionID == request.InteractionID && request.InteractionID != "" {
		for _, frame := range sampler.frames {
			if frame.frame.FrameID == request.FrameID {
				if sampler.frames[len(sampler.frames)-1].frame.FrameID == request.FrameID {
					sampler.awaitingRead = false
				}
				return append([]byte(nil), frame.body...), nil
			}
		}
	}
	return nil, errors.New("private computer frame unavailable")
}
