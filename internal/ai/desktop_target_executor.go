package ai

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strings"
	"sync"
	"time"
)

// Scope the native decoration to the same owner as the passive sampler. The
// helper never sees conversation IDs, and teardown cannot clear a later run.
func (r *ComputerUseRuntime) nativeFeedbackScope(call TargetToolCall, native *NativeDesktopTargetExecutor) string {
	if call.ThreadID == "" || call.TurnID == "" || call.RunID == "" || call.userInput || call.liveFrame || call.interactionID != "" || call.recoveryObservation {
		return ""
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, sampler := range r.liveFrames {
		req := sampler.request
		if req.PreviewWidth == 0 || req.HideFeedback || req.InteractionID != "" || req.ThreadID != call.ThreadID || req.TurnID != call.TurnID || req.RunID != call.RunID || req.TargetID != call.TargetID || sampler.ctx.Err() != nil {
			continue
		}
		if sampler.feedbackScope == "" {
			// Even a resume at the same viewer revision gets a fresh token.
			scope := rand.Text()
			sampler.feedbackScope = scope
			sampler.endFeedback = func() { native.endFeedback(req.TargetID, scope) }
		}
		return sampler.feedbackScope
	}
	return ""
}

func (e *NativeDesktopTargetExecutor) endFeedback(target, scope string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.stdin == nil || scope == "" {
		return
	}
	line, _ := json.Marshal(map[string]any{"protocol_version": 4, "request_id": "feedback", "type": "end_feedback", "target_id": target, "feedback_scope": scope})
	_, _ = e.stdin.Write(append(line, 10))
}

// NativeDesktopTargetExecutor speaks the versioned JSONL protocol implemented
// by desktop/native/computer-host. The helper owns macOS Accessibility,
// CGEvent, and screen capture permissions; this adapter owns routing and
// opaque frame storage.
type NativeDesktopTargetExecutor struct {
	HelperPath string
	Timeout    time.Duration

	mu      sync.Mutex
	closed  bool
	cmd     *exec.Cmd
	stdin   io.WriteCloser
	stdout  io.ReadCloser
	reader  *bufio.Reader
	mediaMu sync.RWMutex
	media   map[string][]byte
}

func NewNativeDesktopTargetExecutor(helperPath string) *NativeDesktopTargetExecutor {
	return &NativeDesktopTargetExecutor{HelperPath: strings.TrimSpace(helperPath), Timeout: 30 * time.Second, media: map[string][]byte{}}
}

// CheckComputerSetup probes OS permissions without starting a control session.
func (e *NativeDesktopTargetExecutor) CheckComputerSetup(ctx context.Context) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.checkSetupLocked(ctx)
}

func (e *NativeDesktopTargetExecutor) EnsureTargetReady(ctx context.Context, _ string) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if err := e.checkSetupLocked(ctx); err != nil {
		return err
	}
	return e.startLocked()
}

func (e *NativeDesktopTargetExecutor) checkSetupLocked(ctx context.Context) error {
	if e.closed {
		return errors.New("desktop target executor is closed")
	}
	timeout := e.Timeout
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	probeCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	output, err := exec.CommandContext(probeCtx, e.HelperPath, "--capabilities").Output()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	var capabilities struct {
		ProtocolVersion int  `json:"protocol_version"`
		ScreenRecording bool `json:"screen_recording"`
		Accessibility   bool `json:"accessibility"`
	}
	if err != nil || json.Unmarshal(output, &capabilities) != nil || capabilities.ProtocolVersion != 4 {
		return &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: "native_handshake_failed"}
	}
	if !capabilities.ScreenRecording || !capabilities.Accessibility {
		return &TargetStartupError{Code: "TARGET_PERMISSION_REQUIRED", Reason: "screen_recording_or_accessibility_missing"}
	}
	return nil
}

func (e *NativeDesktopTargetExecutor) ExecuteTargetTool(ctx context.Context, call TargetToolCall) (TargetToolResult, error) {
	return e.executeTargetTool(ctx, call, false)
}

func (e *NativeDesktopTargetExecutor) ExecuteComputerUserInput(ctx context.Context, call TargetToolCall) ([]byte, error) {
	result, err := e.executeTargetTool(ctx, call, true)
	return result.frameBytes, err
}

func (e *NativeDesktopTargetExecutor) ListTargets(ctx context.Context) ([]TargetDescriptor, error) {
	if err := e.EnsureTargetReady(ctx, "desktop-main"); err != nil {
		return nil, err
	}
	result, err := e.executeTargetTool(ctx, TargetToolCall{TargetID: "desktop-main", ToolName: "computer_list_targets"}, false)
	if err != nil {
		return nil, err
	}
	payload, ok := result.Result.(map[string]any)
	if !ok {
		return nil, errors.New("invalid native target inventory")
	}
	body, err := json.Marshal(payload["targets"])
	if err != nil {
		return nil, err
	}
	var targets []TargetDescriptor
	if err := json.Unmarshal(body, &targets); err != nil {
		return nil, err
	}
	if len(targets) > 128 {
		return nil, errors.New("native target inventory exceeds its limit")
	}
	for _, target := range targets {
		if !strings.HasPrefix(target.ID, "macos-window-") || target.Kind != "desktop.window" || target.AppBundleID == "" {
			return nil, errors.New("invalid native window target")
		}
	}
	return targets, nil
}

func (e *NativeDesktopTargetExecutor) executeTargetTool(ctx context.Context, call TargetToolCall, userControl bool) (out TargetToolResult, outErr error) {
	if e == nil || e.HelperPath == "" {
		return TargetToolResult{}, errors.New("desktop target helper is unavailable")
	}
	args := map[string]any{}
	if len(call.Arguments) > 0 && string(call.Arguments) != "null" {
		if err := json.Unmarshal(call.Arguments, &args); err != nil {
			return TargetToolResult{}, fmt.Errorf("invalid desktop target arguments: %w", err)
		}
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.closed {
		return TargetToolResult{}, errors.New("desktop target executor is closed")
	}
	if err := ctx.Err(); err != nil {
		return TargetToolResult{}, err
	}
	if err := e.startLocked(); err != nil {
		return TargetToolResult{}, err
	}
	// Interrupted exchanges retire the helper before another action is admitted.
	// Do not replay an action whose external outcome may be unknown.
	healthy := false
	resultReceived := false
	defer func() {
		if !healthy {
			e.stopLocked()
		}
	}()
	requestID := fmt.Sprintf("%s-%d", strings.TrimSpace(call.ToolCallID), time.Now().UnixNano())
	payload, err := json.Marshal(map[string]any{"protocol_version": 4, "request_id": requestID, "target_id": call.TargetID, "tool_name": call.ToolName, "args": args, "full_access": call.fullAccess, "allowed_apps": call.allowedApps, "allow_foreground": call.allowForeground, "script_operation": call.scriptOperation, "live_frame": call.liveFrame, "user_control": userControl, "recovery_observation": call.recoveryObservation, "feedback_scope": call.feedbackScope, "observe_pointer": call.observePointer != nil && !userControl, "preview_width": call.previewWidth, "preview_height": call.previewHeight})
	if err != nil {
		return TargetToolResult{}, err
	}
	defer func() {
		if outErr != nil && !resultReceived && !userControl && computerCallMutates(call) && !computerKnownRejection(outErr) {
			out.Result = map[string]any{"stage": "helper_exchange", "reason": "response_unavailable"}
			out.TargetID, out.ExecutionLocation = call.TargetID, "macos_desktop"
			outErr = errComputerEffectUnknown
		}
	}()
	if _, err := e.stdin.Write(append(payload, '\n')); err != nil {
		return TargetToolResult{}, err
	}
	deadline := e.Timeout
	if deadline <= 0 {
		deadline = 30 * time.Second
	}
	type response struct {
		RequestID     string                     `json:"request_id"`
		Type          string                     `json:"type"`
		TargetID      string                     `json:"target_id"`
		Error         string                     `json:"error"`
		ErrorCode     string                     `json:"error_code"`
		ExecutionMode string                     `json:"execution_mode"`
		Reason        string                     `json:"reason"`
		Payload       map[string]any             `json:"payload"`
		Safety        *InteractionSafetyDecision `json:"safety"`
		Pointer       json.RawMessage
		MediaBytes    int `json:"media_bytes"`
		size          int
		media         []byte
		err           error
	}
	// Decode each envelope once. A fresh value prevents a prior started or
	// pointer record from supplying missing provenance on the final result.
	responses := make(chan response, 1)
	readerDone := make(chan struct{})
	defer close(readerDone)
	reader := e.reader
	go func() {
		for {
			line, err := readComputerLine(reader, 24<<20)
			item := response{size: len(line), err: err}
			if err == nil {
				item.err = json.Unmarshal(line, &item)
			}
			if item.err == nil && item.MediaBytes != 0 {
				if item.RequestID != requestID || item.TargetID != call.TargetID || item.Type != "result" || !call.liveFrame || userControl || call.previewWidth < 1 || call.previewHeight < 1 || item.MediaBytes < 1 || item.MediaBytes > 10<<20 {
					item.err = errors.New("invalid native preview packet")
				} else {
					item.media = make([]byte, item.MediaBytes)
					_, item.err = io.ReadFull(reader, item.media)
				}
			}
			select {
			case responses <- item:
			case <-readerDone:
				return
			}
			if item.err != nil || item.Type != "started" && item.Type != "pointer" {
				return
			}
		}
	}()
	timer := time.NewTimer(deadline)
	defer timer.Stop()
	var event response
	for {
		select {
		case <-ctx.Done():
			return TargetToolResult{}, ctx.Err()
		case <-timer.C:
			return TargetToolResult{}, context.DeadlineExceeded
		case event = <-responses:
		}
		if event.err != nil {
			return TargetToolResult{}, event.err
		}
		if event.Type == "pointer" {
			p := computerPointer{X: -1, Y: -1}
			if call.observePointer != nil && !userControl && !call.liveFrame && ctx.Err() == nil && event.size <= 4096 && event.RequestID == requestID && event.TargetID == call.TargetID && json.Unmarshal(event.Pointer, &p) == nil && p.valid() {
				call.observePointer(p)
			}
			continue
		}
		if event.RequestID != requestID || event.TargetID != call.TargetID {
			return TargetToolResult{}, errors.New("desktop helper response provenance mismatch")
		}
		if event.Type != "started" {
			break
		}
		if call.progress != nil && event.ExecutionMode == "foreground" && event.Reason == "native_input_required" {
			call.progress("foreground", event.Reason)
		}
	}
	if event.Type != "result" && event.Type != "error" {
		return TargetToolResult{}, errors.New("desktop target helper returned no result")
	}
	media := event.media
	resultReceived = true
	if event.Type == "error" || strings.TrimSpace(event.Error) != "" {
		healthy = true
		if event.ErrorCode == "CANCELLED" {
			return TargetToolResult{}, context.Canceled
		}
		if event.ErrorCode == "TARGET_OBSERVATION_UNAVAILABLE" {
			return computerObservationFailure(call, event.Payload, "macos_desktop")
		}
		return TargetToolResult{TargetID: call.TargetID, ExecutionLocation: "macos_desktop", Result: event.Payload}, computerTargetFailure(call, event.ErrorCode)
	}
	result := TargetToolResult{TargetID: event.TargetID, ExecutionLocation: "macos_desktop", Result: event.Payload, Safety: event.Safety}
	result.ActionSummary = strings.TrimSpace(anyToString(event.Payload["summary"]))
	if !userControl && result.Safety != nil && !result.Safety.SafeToSendToModel {
		healthy = true
		return result, nil
	}
	if userControl && call.ToolName != "computer_capture_screenshot" {
		if event.Payload["acknowledged"] != true || event.Payload["screenshot_base64"] != nil {
			return TargetToolResult{}, errors.New("invalid native private input acknowledgement")
		}
		healthy = true
		return TargetToolResult{}, nil
	}
	if call.liveFrame && !userControl && !call.recoveryObservation && call.ToolName == "computer_capture_screenshot" && event.Payload["preview_suspended"] == true && len(media) == 0 && event.Payload["action_executed"] == false && event.Payload["screenshot_base64"] == nil && result.Safety == nil {
		healthy = true
		return TargetToolResult{}, errNativePreviewSuspended
	}
	if call.liveFrame && !userControl && result.Safety != nil && result.Safety.SafeToCapture && result.Safety.SafeToSendToModel {
		if key, ok := event.Payload["viewport_key"].(string); ok && len(key) == 36 {
			result.viewportKey = key
		}
		if len(media) > 0 && result.viewportKey != "" && event.Payload["screenshot_mime"] == "image/jpeg" {
			hash := fmt.Sprintf("%x", sha256.Sum256(media))
			result.frameBytes = media
			result.Attachments = []TargetToolAttachment{{ResourceRef: "computer://" + event.TargetID + "/" + hash, Name: "preview.jpg", MIMEType: "image/jpeg", SizeBytes: int64(len(media)), SHA256: hash}}
			healthy = true
			return result, nil
		}
	}
	if mime := strings.TrimSpace(anyToString(event.Payload["screenshot_mime"])); mime != "" {
		if raw := strings.TrimSpace(anyToString(event.Payload["screenshot_base64"])); raw != "" {
			body, decodeErr := base64.StdEncoding.DecodeString(raw)
			if decodeErr != nil {
				healthy = true
				return computerObservationFailure(call, map[string]any{"action_executed": event.Payload["action_executed"], "input_progress": event.Payload["input_progress"], "observation_stage": "capture"}, "macos_desktop")
			}
			if userControl {
				result.frameBytes = body
				healthy = true
				return result, nil
			}
			sum := sha256.Sum256(body)
			hash := hex.EncodeToString(sum[:])
			ref := "computer://" + event.TargetID + "/" + hash
			e.mediaMu.Lock()
			e.media[ref] = append([]byte(nil), body...)
			result.frameBytes = body
			e.mediaMu.Unlock()
			result.Attachments = []TargetToolAttachment{{ResourceRef: ref, Name: "desktop-screenshot.png", MIMEType: mime, SizeBytes: int64(len(body)), SHA256: hash}}
			delete(event.Payload, "screenshot_base64")
			event.Payload["screenshot"] = ref
			event.Payload["after_frame"] = ref
		}
	}
	healthy = true
	return result, nil
}

func (e *NativeDesktopTargetExecutor) startLocked() error {
	if e.cmd != nil {
		return nil
	}
	// The executor owns this session across tool calls and turns.
	cmd := exec.Command(e.HelperPath, "--protocol-version", "4")
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		return err
	}
	cmd.Stderr = nil
	if err := cmd.Start(); err != nil {
		_ = stdin.Close()
		_ = stdout.Close()
		return err
	}
	e.cmd, e.stdin, e.stdout, e.reader = cmd, stdin, stdout, bufio.NewReader(stdout)
	return nil
}

func (e *NativeDesktopTargetExecutor) ResolveTargetToolAttachment(_ context.Context, ref string) ([]byte, error) {
	e.mediaMu.RLock()
	body, ok := e.media[strings.TrimSpace(ref)]
	e.mediaMu.RUnlock()
	if !ok {
		return nil, errors.New("unknown desktop target attachment")
	}
	return append([]byte(nil), body...), nil
}

func (e *NativeDesktopTargetExecutor) Close() error {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.closed = true
	e.stopLocked()
	return nil
}

func (e *NativeDesktopTargetExecutor) stopLocked() {
	if e.stdin != nil {
		_ = e.stdin.Close()
	}
	if e.cmd != nil && e.cmd.Process != nil {
		// EOF cancels the active request. Give the helper time to release its
		// own held inputs before forcing process retirement.
		stopped := make(chan struct{})
		go func() { _ = e.cmd.Wait(); close(stopped) }()
		select {
		case <-stopped:
		case <-time.After(2 * time.Second):
			_ = e.cmd.Process.Kill()
			<-stopped
		}
	}
	if e.stdout != nil {
		_ = e.stdout.Close()
	}
	e.cmd, e.stdin, e.stdout, e.reader = nil, nil, nil, nil
}

func (e *NativeDesktopTargetExecutor) releaseTargetFrame(ref string) {
	e.mediaMu.Lock()
	defer e.mediaMu.Unlock()
	delete(e.media, ref)
}
