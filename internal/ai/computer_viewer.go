package ai

import (
	"context"
	"errors"
	"strings"
	"sync"
	"unicode"

	flruntime "github.com/floegence/floret/v7/runtime"

	"github.com/floegence/redeven/internal/session"
)

// computerView is a presentation fact on the admitted target, scoped by the
// enclosing thread/turn/run. It carries neither media nor execution authority.
type computerView struct {
	TargetID string `json:"target_id"`
	Label    string `json:"label,omitempty"`
	Kind     string `json:"kind,omitempty"`
	Blocked  bool   `json:"blocked,omitempty"`
}

func viewerLabel(label string) string {
	label = strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(label), " — about:blank"))
	if label == "about:blank" {
		return ""
	}
	var out strings.Builder
	for _, c := range label {
		if out.Len() >= 256 {
			break
		}
		if !unicode.IsControl(c) {
			out.WriteRune(c)
		}
	}
	return out.String()
}

// Caller holds control.mu. A new owner never inherits a page title.
func (control *computerTargetControl) bindView(call TargetToolCall, target TargetDescriptor) {
	if control.threadID != call.ThreadID || control.turnID != call.TurnID || control.runID != call.RunID || control.view.TargetID != target.ID {
		control.view = computerView{TargetID: target.ID, Kind: target.Kind, Label: viewerLabel(target.DisplayName)}
	}
	control.threadID, control.turnID, control.runID = call.ThreadID, call.TurnID, call.RunID
}

func (control *computerTargetControl) observeTitle(call TargetToolCall, payload map[string]any) {
	title, _ := payload["title"].(string)
	if title == "" {
		observation, _ := payload["observation"].(map[string]any)
		title, _ = observation["title"].(string)
	}
	title = viewerLabel(title)
	if title == "" {
		return
	}
	control.mu.Lock()
	defer control.mu.Unlock()
	if control.threadID == call.ThreadID && control.turnID == call.TurnID && control.runID == call.RunID && control.view.TargetID == call.TargetID && strings.HasPrefix(control.view.Kind, "browser.") && control.pause == nil {
		control.view.Label = title
	}
}

// Only the current control owner may supply live presentation, even between
// tool calls when ReadingTail intentionally has no activity rows.
func (s *Service) activeComputerView(thread, turn, run string) *computerView {
	s.mu.Lock()
	r, ok := s.targetToolExecutor.(*ComputerUseRuntime)
	s.mu.Unlock()
	if !ok || thread == "" || turn == "" || run == "" {
		return nil
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	if r.closed {
		return nil
	}
	var found *computerView
	for id, control := range r.controls {
		control.mu.Lock()
		match := control.threadID == thread && control.turnID == turn && control.runID == run && control.view.TargetID == id
		view := control.view
		view.Blocked = control.pause != nil || control.browser != nil || r.executors[id] == nil
		control.mu.Unlock()
		if !match {
			continue
		}
		if found != nil {
			return nil
		}
		if view.Blocked {
			view.Label = ""
		}
		found = &view
	}
	return found
}

func (s *Service) withComputerView(evidence *FlowerComputerEvidence, current flruntime.ThreadView) *FlowerComputerEvidence {
	var view *computerView
	if current.Activity == flruntime.ThreadActivityActive {
		view = s.activeComputerView(current.ThreadID.String(), current.TurnID.String(), current.RunID.String())
	}
	if view == nil && (evidence == nil || evidence.view == nil) {
		return evidence
	}
	// Never modify a cached window's evidence when preparing a later update.
	result := FlowerComputerEvidence{ThreadView: current}
	if evidence != nil {
		result = *evidence
	}
	result.view = view
	return &result
}

// ComputerViewerRequest selects ephemeral media on an existing workspace
// observer. A blank ThreadID closes viewing; it never cancels a model turn.
type ComputerViewerRequest struct {
	PreviewWidth  int    `json:"preview_width,omitempty"`
	PreviewHeight int    `json:"preview_height,omitempty"`
	HideFeedback  bool   `json:"hide_feedback,omitempty"`
	TurnID        string `json:"turn_id,omitempty"`
	RunID         string `json:"run_id,omitempty"`
	FPS           int    `json:"fps,omitempty"`
	InteractionID string `json:"interaction_id,omitempty"`
	ObserverID    string `json:"observer_id"`
	Revision      uint64 `json:"revision"`
	ThreadID      string `json:"thread_id,omitempty"`
	TargetID      string `json:"target_id,omitempty"`
	ResourceRef   string `json:"resource_ref,omitempty"`
}

func (s *Service) SetComputerViewer(ctx context.Context, meta *session.Meta, request ComputerViewerRequest) error {
	if err := requireRead(meta); err != nil {
		return err
	}
	if request.PreviewWidth < 0 || request.PreviewWidth > 4096 || request.PreviewHeight < 0 || request.PreviewHeight > 4096 || (request.PreviewWidth == 0) != (request.PreviewHeight == 0) || request.InteractionID != "" && (request.PreviewWidth != 0 || request.HideFeedback) {
		return errors.New("invalid preview geometry")
	}
	// Only Desktop's authenticated local window may opt in to native presentation.
	// Other observers keep PNG transport and cannot control the overlay.
	if !meta.LocalAppSession || (!meta.NativePersonalProfile && meta.LocalHostAccess == "") || !strings.HasPrefix(request.TargetID, "macos-window-") {
		request.PreviewWidth, request.PreviewHeight, request.HideFeedback = 0, 0, false
	} else if request.PreviewWidth > 0 && request.FPS > 15 {
		request.FPS = 15
	}
	if _, err := computerFrameInterval(request.FPS); err != nil {
		return err
	}
	if request.ThreadID != "" && request.InteractionID != "" {
		call, err := s.pendingComputerControl(ctx, meta, request.ThreadID, request.InteractionID)
		if err != nil {
			return err
		}
		if call.TargetID != request.TargetID || request.ResourceRef != "" || (request.TurnID != "" && request.TurnID != call.TurnID) || (request.RunID != "" && request.RunID != call.RunID) {
			return errors.New("invalid private viewer target")
		}
	} else if request.ThreadID != "" && (request.TurnID != "" || request.RunID != "") {
		// The admitted owner is independent of the current history page. Never
		// authorize a sampler from a client-supplied frame reference or target ID.
		settings, err := s.threadSettingsForRead(ctx, meta, request.ThreadID)
		if err != nil || settings == nil || settings.EndpointID != meta.EndpointID {
			return errors.New("computer observation thread is unavailable")
		}
		view := s.activeComputerView(request.ThreadID, request.TurnID, request.RunID)
		if view == nil || view.Blocked || view.TargetID != request.TargetID {
			return errors.New("computer viewer owner changed")
		}
	} else if request.ThreadID != "" {
		// A user may watch only a target already observed by this thread. Merely
		// knowing a target ID never authorizes a new capture session.
		if request.ResourceRef == "" {
			if err := s.requireObservedComputerTarget(ctx, meta, request.ThreadID, request.TargetID); err != nil {
				return err
			}
		} else {
			if _, err := s.ResolveTargetToolAttachmentForThread(ctx, meta, request.ThreadID, request.TargetID, request.ResourceRef); err != nil {
				return err
			}
		}
	}
	return s.setComputerViewer(ctx, meta, request)
}

func (s *Service) requireObservedComputerTarget(ctx context.Context, meta *session.Meta, threadID, targetID string) error {
	detail, err := s.GetFlowerThreadDetail(ctx, meta, threadID)
	if err != nil || detail == nil {
		return errors.New("computer observation thread is unavailable")
	}
	for _, item := range detail.Current.Items {
		if item.RunID != detail.Current.RunID || item.TurnID != detail.Current.TurnID || item.Activity == nil || item.Activity.Presentation == nil {
			continue
		}
		for _, ref := range item.Activity.Presentation.TargetRefs {
			if ref.Kind == "computer_target" && ref.ResourceRef == targetID {
				return nil
			}
		}
	}
	return errors.New("computer target has not been observed by this thread")
}

func (s *Service) setComputerViewer(ctx context.Context, meta *session.Meta, request ComputerViewerRequest) (resultErr error) {
	if err := requireRead(meta); err != nil {
		return err
	}
	if request.ObserverID == "" || request.Revision == 0 {
		return errors.New("invalid computer viewer")
	}
	s.mu.Lock()
	var subscriber *flowerLiveSubscriber
	for _, candidate := range s.flowerLiveSubscribers {
		if candidate.observerID == request.ObserverID && candidate.channelID == meta.ChannelID && candidate.endpointID == meta.EndpointID && candidate.userPublicID == meta.UserPublicID && candidate.namespacePublicID == meta.NamespacePublicID && samePluginScope(ctx, candidate.observerContext) && !candidate.closed {
			subscriber = candidate
			break
		}
	}
	s.mu.Unlock()
	if subscriber == nil {
		return errors.New("computer viewer connection unavailable")
	}
	subscriber.viewerMu.Lock()
	defer subscriber.viewerMu.Unlock()
	defer func() {
		if resultErr != nil {
			s.mu.Lock()
			if subscriber.viewerRequest.Revision == request.Revision {
				subscriber.viewerRequest = ComputerViewerRequest{}
			}
			s.mu.Unlock()
		}
	}()
	s.mu.Lock()
	if subscriber.closed || request.Revision <= subscriber.viewerRevision {
		s.mu.Unlock()
		return errors.New("computer viewer command expired")
	}
	previous := subscriber.viewerRequest
	subscriber.viewerRevision = request.Revision
	subscriber.viewerRequest = request
	clearComputerPointersLocked(s, subscriber)
	select {
	case previous := <-subscriber.media:
		subscriber.mediaBytes -= previous.bytes()
		s.flowerLiveQueuedBytes -= previous.bytes()
	default:
	}
	oldStop := subscriber.viewerStop
	if runtime, ok := s.targetToolExecutor.(*ComputerUseRuntime); ok && oldStop != nil && request.ThreadID != "" {
		s.mu.Unlock()
		if runtime.updateComputerFrameRate(previous, request) {
			return nil
		}
		s.mu.Lock()
	}
	if subscriber.viewerCancel != nil {
		subscriber.viewerCancel()
	}
	subscriber.viewerCancel, subscriber.viewerStop = nil, nil
	s.mu.Unlock()
	if oldStop != nil {
		oldStop()
	}
	if request.ThreadID == "" {
		return nil
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	s.mu.Lock()
	if subscriber.closed {
		s.mu.Unlock()
		return errors.New("computer viewer connection unavailable")
	}
	runtime, ok := s.targetToolExecutor.(*ComputerUseRuntime)
	if !ok {
		s.mu.Unlock()
		return errors.New("computer viewer runtime unavailable")
	}
	liveCtx, cancel := context.WithCancel(subscriber.observerContext)
	subscriber.viewerCancel = cancel
	s.mu.Unlock()
	capture := computerLiveRequest{ComputerViewerRequest: request, begin: s.beginComputerOperation}
	if request.InteractionID != "" {
		call, err := s.pendingComputerControl(ctx, meta, request.ThreadID, request.InteractionID)
		if err != nil {
			cancel()
			return err
		}
		capture.privateCall = call
		capture.validate = func(ctx context.Context) error {
			current, err := s.pendingComputerControl(ctx, meta, request.ThreadID, request.InteractionID)
			if err != nil {
				return err
			}
			if current.TargetID != call.TargetID || current.RunID != call.RunID || current.TurnID != call.TurnID {
				return ErrWaitingPromptChanged
			}
			return s.requirePrivateComputerViewer(ctx, meta, request.ObserverID, request.Revision, request.ThreadID, request.InteractionID)
		}
	}
	stop, err := runtime.startComputerLiveFrames(liveCtx, capture, func(frame FlowerComputerFrame) {
		// Deliver only to the observer that requested this capture.
		batch := newFlowerLiveEncodedBatch(FlowerLiveStreamEnvelope{SchemaVersion: FlowerLiveSchemaVersion, Kind: FlowerLiveStreamComputerFrame, ThreadID: request.ThreadID, ComputerFrame: &frame})
		s.mu.Lock()
		defer s.mu.Unlock()
		if subscriber.closed || liveCtx.Err() != nil || subscriber.viewerRequest.Revision != frame.ViewerRevision {
			return
		}
		if frame.Pointer != nil {
			enqueueComputerPointerLocked(s, subscriber, frame.Pointer.Kind, batch)
			return
		}
		if frame.Suspended {
			clearComputerPointersLocked(s, subscriber)
		}
		if frame.ErrorCode != "" {
			clearComputerPointersLocked(s, subscriber)
			subscriber.viewerRequest = ComputerViewerRequest{}
		}
		replaceFlowerLiveSubscriberMediaLocked(s, subscriber, batch)
	})
	if err != nil {
		cancel()
		return err
	}
	// stop is also safe after connection teardown has cancelled capture.
	s.mu.Lock()
	subscriber.viewerStop = sync.OnceFunc(stop)
	s.mu.Unlock()
	return nil
}

// Private frame IDs are meaningful only inside the exact active viewer.
type ComputerPrivateFrameRequest struct {
	ObserverID     string `json:"observer_id"`
	ViewerRevision uint64 `json:"viewer_revision"`
	ThreadID       string `json:"thread_id"`
	InteractionID  string `json:"interaction_id"`
	FrameID        string `json:"frame_id"`
}

func (s *Service) requirePrivateComputerViewer(ctx context.Context, meta *session.Meta, observerID string, revision uint64, threadID, interactionID string) error {
	if err := requireRWX(meta); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, subscriber := range s.flowerLiveSubscribers {
		request := subscriber.viewerRequest
		if !subscriber.closed && subscriber.observerID == observerID && subscriber.endpointID == meta.EndpointID && subscriber.userPublicID == meta.UserPublicID && subscriber.namespacePublicID == meta.NamespacePublicID && samePluginScope(ctx, subscriber.observerContext) && request.Revision == revision && revision > 0 && request.ThreadID == threadID && request.InteractionID == interactionID && interactionID != "" {
			return nil
		}
	}
	return errors.New("private computer viewer unavailable")
}

func (s *Service) ReadPrivateComputerFrame(ctx context.Context, meta *session.Meta, request ComputerPrivateFrameRequest) ([]byte, error) {
	ctx, finishOperation, admissionErr := s.beginComputerOperation(ctx)
	if admissionErr != nil {
		return nil, admissionErr
	}
	defer finishOperation()
	if _, err := s.pendingComputerControl(ctx, meta, request.ThreadID, request.InteractionID); err != nil {
		return nil, err
	}
	if err := s.requirePrivateComputerViewer(ctx, meta, request.ObserverID, request.ViewerRevision, request.ThreadID, request.InteractionID); err != nil {
		return nil, err
	}
	runtime, ok := s.targetToolExecutor.(*ComputerUseRuntime)
	if !ok {
		return nil, errors.New("computer viewer unavailable")
	}
	return runtime.resolvePrivateComputerFrame(request)
}
