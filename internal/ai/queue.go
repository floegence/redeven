package ai

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/session"
)

func queuedInputView(threadID string, queued flruntime.QueuedInput) QueuedTurnView {
	view := QueuedTurnView{QueueID: queued.ID, RequestKey: string(queued.RequestKey), Text: queued.Input.Text, CreatedAtUnixMs: queued.CreatedAt.UnixMilli()}
	for index, attachment := range queued.Input.Attachments {
		uploadID, _ := uploadIDFromFloretResourceRef(attachment.ResourceRef)
		attachmentID := uploadID
		if attachmentID == "" {
			attachmentID = fmt.Sprintf("queued:%s:%d", queued.ID, index)
		}
		view.Attachments = append(view.Attachments, FlowerAttachmentView{AttachmentID: attachmentID, Name: attachment.Name,
			MimeType: attachment.MIMEType, SizeBytes: attachment.SizeBytes,
			URL: flowerAttachmentURL(uploadID, threadID, "", queued.ID)})
	}
	return view
}

func (s *Service) DeleteQueuedInput(ctx context.Context, meta *session.Meta, threadID string, queueID string) error {
	if s == nil {
		return errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return err
	}
	threadID, queueID = strings.TrimSpace(threadID), strings.TrimSpace(queueID)
	if threadID == "" || queueID == "" || s.threadRuntime == nil {
		return errors.New("invalid request")
	}
	if err := s.requireInteractiveThreadAuthority(ctx, meta.EndpointID, threadID); err != nil {
		return err
	}
	_, err := s.deleteQueuedInput(ctxOrBackground(ctx), flruntime.DeleteQueuedInput{ThreadID: identity.ThreadID(threadID), QueueItemID: queueID,
		RequestKey: flruntime.RequestKey("delete-queue:" + queueID)})
	return err
}

func (s *Service) deleteQueuedInput(ctx context.Context, in flruntime.DeleteQueuedInput) (flruntime.ThreadView, error) {
	view, err := s.threadRuntime.DeleteQueued(ctx, in)
	if key, ok := strings.CutPrefix(in.QueueItemID, "queue:"); err == nil && ok {
		s.floretEffects.drop(in.ThreadID, key)
	}
	return view, err
}

func (s *Service) PromoteQueuedInput(ctx context.Context, meta *session.Meta, threadID string, queueID string) (flruntime.ThreadView, error) {
	if s == nil {
		return flruntime.ThreadView{}, errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return flruntime.ThreadView{}, err
	}
	threadID, queueID = strings.TrimSpace(threadID), strings.TrimSpace(queueID)
	if threadID == "" || queueID == "" || s.threadRuntime == nil {
		return flruntime.ThreadView{}, errors.New("invalid request")
	}
	if err := s.requireInteractiveThreadAuthority(ctx, meta.EndpointID, threadID); err != nil {
		return flruntime.ThreadView{}, err
	}
	unlockPlugin, pluginErr := s.lockPluginTurnAdmission(ctx, threadID)
	if pluginErr != nil {
		return flruntime.ThreadView{}, pluginErr
	}
	defer unlockPlugin()
	unlockCanvas, err := s.lockTessivenExecution(ctx, threadID)
	if err != nil {
		return flruntime.ThreadView{}, err
	}
	defer unlockCanvas()
	var discard func()
	if liveInteractivePrincipal(meta) {
		view, err := s.readCanonicalThreadState(ctx, threadID)
		if err != nil {
			return flruntime.ThreadView{}, err
		}
		for _, q := range view.Queue {
			if q.ID != queueID {
				continue
			}
			authority, err := s.threadsDB.GetExecutionAuthority(ctx, string(q.RequestKey))
			if err != nil {
				return flruntime.ThreadView{}, err
			}
			if err := checkInteractionOwner(meta, authority); err != nil {
				return flruntime.ThreadView{}, err
			}
			discard = s.floretEffects.stageSession(identity.ThreadID(threadID), string(q.RequestKey), meta)
			break
		}
	}
	result, err := s.threadRuntime.PromoteQueued(ctxOrBackground(ctx), flruntime.PromoteQueuedInput{
		ThreadID: identity.ThreadID(threadID), QueueItemID: queueID,
		RequestKey: flruntime.RequestKey("promote-queue:" + queueID),
	})
	if err != nil && discard != nil {
		discard()
	}
	return result, err
}

// SendQueuedInputNow consumes the selected canonical input as same-task steering.
// Floret owns queue consumption, execution identity and idempotent admission.
func (s *Service) SendQueuedInputNow(ctx context.Context, meta *session.Meta, threadID, queueID string) (flruntime.ThreadView, error) {
	if s == nil {
		return flruntime.ThreadView{}, errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return flruntime.ThreadView{}, err
	}
	threadID, queueID = strings.TrimSpace(threadID), strings.TrimSpace(queueID)
	if threadID == "" || queueID == "" || s.threadRuntime == nil {
		return flruntime.ThreadView{}, errors.New("invalid request")
	}
	if err := s.requireInteractiveThreadAuthority(ctx, meta.EndpointID, threadID); err != nil {
		return flruntime.ThreadView{}, err
	}
	unlockPlugin, pluginErr := s.lockPluginTurnAdmission(ctx, threadID)
	if pluginErr != nil {
		return flruntime.ThreadView{}, pluginErr
	}
	defer unlockPlugin()
	unlockCanvas, err := s.lockTessivenExecution(ctx, threadID)
	if err != nil {
		return flruntime.ThreadView{}, err
	}
	defer unlockCanvas()
	controller, ok := s.threadRuntime.(flruntime.ThreadSteeringController)
	if !ok {
		return flruntime.ThreadView{}, errors.New("queue sending is unavailable")
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadSteeringReader)
	if !ok {
		return flruntime.ThreadView{}, errors.New("steering lookup is unavailable")
	}
	id, key := identity.ThreadID(threadID), flruntime.RequestKey("send-queue-now:"+threadID+":"+queueID)
	input, found, err := reader.LookupSteer(ctxOrBackground(ctx), flruntime.LookupSteerInput{ThreadID: id, RequestKey: key})
	if err != nil {
		return flruntime.ThreadView{}, err
	}
	var originalKey string
	var discard, discardWaiting func()
	if !found {
		view, err := s.threadRuntime.View(ctxOrBackground(ctx), id)
		if err != nil {
			return flruntime.ThreadView{}, err
		}
		for _, queued := range view.Queue {
			if queued.ID == queueID {
				input, found, originalKey = queued.Input, true, string(queued.RequestKey)
				break
			}
		}
		if !found {
			return flruntime.ThreadView{}, flruntime.ErrRequestConflict
		}
		// An idle promotion may start a turn. Preserve the queued execution
		// configuration under its new command key before canonical admission.
		authority, err := s.threadsDB.GetExecutionAuthority(ctxOrBackground(ctx), originalKey)
		if err != nil {
			return flruntime.ThreadView{}, err
		}
		if err := checkInteractionOwner(meta, authority); err != nil {
			return flruntime.ThreadView{}, err
		}
		if liveInteractivePrincipal(meta) && meta.LocalAppSession {
			authority.ChannelID, authority.UserEmail = meta.ChannelID, meta.UserEmail
		}
		if err := s.persistExecutionAuthorityRecord(ctx, authority, string(key), ""); err != nil {
			return flruntime.ThreadView{}, err
		}
		discardWaiting, err = s.stageWaitingSteer(ctx, id, meta)
		if err != nil {
			return flruntime.ThreadView{}, err
		}
		discard = s.floretEffects.stageSession(id, string(key), meta)
	}
	result, err := controller.SteerQueued(ctxOrBackground(ctx), flruntime.SteerQueuedInput{
		ThreadID: id, QueueItemID: queueID, ExpectedInput: input, RequestKey: key,
	})
	if originalKey != "" {
		if err != nil {
			discard()
			discardWaiting()
		} else {
			s.floretEffects.drop(id, originalKey)
			if !s.steeringStartedTurn(ctx, id, string(key), result.TurnID, result.RunID) {
				discard()
			}
		}
	}
	return result, err
}

func (s *Service) ReorderQueue(ctx context.Context, meta *session.Meta, threadID string, req ReorderQueueRequest) error {
	if s == nil {
		return errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return err
	}
	threadID = strings.TrimSpace(threadID)
	if threadID == "" || s.threadRuntime == nil {
		return errors.New("invalid request")
	}
	if err := s.requireInteractiveThreadAuthority(ctx, meta.EndpointID, threadID); err != nil {
		return err
	}
	requestID, err := newProductRequestID("reorder_queue_")
	if err != nil {
		return err
	}
	_, err = s.threadRuntime.ReorderQueue(ctxOrBackground(ctx), flruntime.ReorderQueueInput{ThreadID: identity.ThreadID(threadID),
		OrderedItemIDs: append([]string(nil), req.OrderedQueueIDs...), RequestKey: flruntime.RequestKey(requestID)})
	return err
}

// EditQueuedInput updates pending text through Floret's canonical queue owner.
// Resource references and accepted runtime context are never reconstructed here.
func (s *Service) EditQueuedInput(ctx context.Context, meta *session.Meta, threadID, queueID string, req EditQueuedInputRequest) (flruntime.ThreadView, error) {
	if s == nil {
		return flruntime.ThreadView{}, errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return flruntime.ThreadView{}, err
	}
	threadID, queueID = strings.TrimSpace(threadID), strings.TrimSpace(queueID)
	if threadID == "" || queueID == "" || s.threadRuntime == nil {
		return flruntime.ThreadView{}, errors.New("invalid request")
	}
	if err := s.requireInteractiveThreadAuthority(ctx, meta.EndpointID, threadID); err != nil {
		return flruntime.ThreadView{}, err
	}
	if req.Content != nil {
		if req.ExpectedText != nil || req.Text != "" {
			return flruntime.ThreadView{}, errors.New("content edits cannot include text edit fields")
		}
		return s.editQueuedContent(ctxOrBackground(ctx), meta, threadID, queueID, req)
	}
	if err := validateInlineTurnText(req.Text); err != nil {
		return flruntime.ThreadView{}, err
	}
	if req.ExpectedText == nil {
		return flruntime.ThreadView{}, errors.New("expected_text is required")
	}
	if !validClientRequestID(req.ClientRequestID) {
		return flruntime.ThreadView{}, errors.New("invalid client_request_id")
	}
	editor, ok := s.threadRuntime.(flruntime.ThreadQueueController)
	if !ok {
		return flruntime.ThreadView{}, errors.New("queue editing is unavailable")
	}
	if !hasVisibleFlowerText(req.Text) {
		current, err := s.threadRuntime.View(ctx, identity.ThreadID(threadID))
		if err != nil {
			return flruntime.ThreadView{}, err
		}
		for _, queued := range current.Queue {
			if queued.ID == queueID && len(queued.Input.Attachments)+len(queued.Input.References) == 0 {
				return flruntime.ThreadView{}, validateAuthoredContent(req.Text, false)
			}
		}
	}
	return editor.EditQueued(ctxOrBackground(ctx), flruntime.EditQueuedInput{
		ThreadID: identity.ThreadID(threadID), QueueItemID: queueID, ExpectedText: *req.ExpectedText,
		Text: req.Text, RequestKey: flruntime.RequestKey("edit-queue:" + req.ClientRequestID),
	})
}
