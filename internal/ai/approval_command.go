package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/ai/toolnames"
	"github.com/floegence/redeven/internal/session"
)

// Local browser logins can share an Environment channel. Match the personal
// owner captured at admission before resolving a Docs mutation approval.
func documentApprovalAllowed(meta *session.Meta, a *threadstore.ExecutionAuthority) bool {
	if a == nil || !liveInteractivePrincipal(meta) || a.EndpointID != meta.EndpointID || a.ChannelID != meta.ChannelID || a.NamespacePublicID != meta.NamespacePublicID || a.UserPublicID != meta.UserPublicID {
		return false
	}
	var frozen frozenExecutionConfig
	return json.Unmarshal([]byte(a.ExecutionConfigJSON), &frozen) == nil && frozen.PersonalOwner != nil && *frozen.PersonalOwner == meta.PersonalOwner()
}

// SubmitFlowerApproval atomically resolves the explicitly selected interactions. The command returns
// after the thread runtime updates its current view; provider continuation is
// dispatched independently by Floret.
func (s *Service) SubmitFlowerApproval(meta *session.Meta, req SubmitFlowerApprovalRequest) (SubmitFlowerApprovalResponse, error) {
	return s.submitFlowerApproval(context.Background(), meta, req)
}
func (s *Service) submitFlowerApproval(ctx context.Context, meta *session.Meta, req SubmitFlowerApprovalRequest) (SubmitFlowerApprovalResponse, error) {
	if s == nil {
		return SubmitFlowerApprovalResponse{}, errors.New("nil service")
	}
	if err := requireRWX(meta); err != nil {
		return SubmitFlowerApprovalResponse{}, err
	}
	threadID := strings.TrimSpace(req.ThreadID)
	interactionID := strings.TrimSpace(req.InteractionID)
	if threadID == "" || meta == nil || strings.TrimSpace(meta.EndpointID) == "" {
		return SubmitFlowerApprovalResponse{}, errors.New("invalid request")
	}
	if !s.localTurnOwner(meta, threadID) {
		return SubmitFlowerApprovalResponse{}, errRWXPermissionDenied
	}
	interactionIDs := []string{interactionID}
	if req.InteractionIDs != nil {
		if interactionID != "" || req.RejectAll || len(req.InteractionIDs) == 0 {
			return SubmitFlowerApprovalResponse{}, errors.New("invalid approval interaction selection")
		}
		interactionIDs = make([]string, 0, len(req.InteractionIDs))
		seen := make(map[string]bool, len(req.InteractionIDs))
		for _, raw := range req.InteractionIDs {
			id := strings.TrimSpace(raw)
			if id == "" || seen[id] {
				return SubmitFlowerApprovalResponse{}, errors.New("invalid approval interaction selection")
			}
			seen[id] = true
			interactionIDs = append(interactionIDs, id)
		}
	} else if !req.RejectAll && interactionID == "" {
		return SubmitFlowerApprovalResponse{}, errors.New("invalid request")
	}
	storage, err := s.writableThreadStorage(ctx, meta, threadID)
	if err != nil {
		return SubmitFlowerApprovalResponse{}, err
	}
	shared := storage != meta.EndpointID
	if shared && (req.RejectAll || len(interactionIDs) != 1) {
		return SubmitFlowerApprovalResponse{}, errRWXPermissionDenied
	}
	if err := s.requireInteractiveThreadAuthority(ctx, storage, threadID); err != nil {
		return SubmitFlowerApprovalResponse{}, err
	}
	unlockPlugin, err := s.lockPluginTurnAdmission(ctx, threadID)
	if err != nil {
		return SubmitFlowerApprovalResponse{}, err
	}
	defer unlockPlugin()
	unlockCanvas, err := s.lockTessivenExecution(ctx, threadID)
	if err != nil {
		return SubmitFlowerApprovalResponse{}, err
	}
	defer unlockCanvas()
	typed, err := s.typedFloretRuntime()
	if err != nil {
		return SubmitFlowerApprovalResponse{}, err
	}
	approved := req.Approved
	if req.RejectAll {
		approved = false
	}
	if req.RejectAll {
		interactionIDs = interactionIDs[:0]
		view, viewErr := typed.View(ctx, identity.ThreadID(threadID))
		if viewErr != nil {
			return SubmitFlowerApprovalResponse{}, viewErr
		}
		for _, interaction := range view.Interactions {
			if interaction.Kind == flruntime.ThreadInteractionApproval && !interaction.Resolved && strings.TrimSpace(interaction.ID) != "" {
				interactionIDs = append(interactionIDs, strings.TrimSpace(interaction.ID))
			}
		}
	}
	var current flruntime.ThreadView
	if len(interactionIDs) > 0 {
		if approved || shared {
			view, e := typed.View(ctx, identity.ThreadID(threadID))
			if e != nil {
				return SubmitFlowerApprovalResponse{}, e
			}
			if shared && (!s.ownsCloudTurn(ctx, meta, threadID, view.TurnID.String()) || !slices.ContainsFunc(view.Interactions, func(i flruntime.ThreadInteraction) bool {
				return !i.Resolved && i.Kind == flruntime.ThreadInteractionApproval && i.Approval != nil && i.TurnID == view.TurnID && i.ID == interactionIDs[0]
			})) {
				return SubmitFlowerApprovalResponse{}, errRWXPermissionDenied
			}
			for _, i := range view.Interactions {
				if !approved || i.Resolved || i.Approval == nil || !slices.Contains(interactionIDs, i.ID) {
					continue
				}
				if slices.ContainsFunc(i.Approval.Targets, func(target string) bool {
					return strings.HasPrefix(target, "access_reason:") || strings.HasPrefix(target, "review_reason:")
				}) {
					if len(interactionIDs) != 1 {
						return SubmitFlowerApprovalResponse{}, errors.New("workspace approval must be individual")
					}
					a, e := s.snapshotThreadStore().GetExecutionAuthorityByTurn(ctx, threadID, i.TurnID.String())
					if e != nil || a == nil || a.EndpointID != meta.EndpointID || a.NamespacePublicID != meta.NamespacePublicID || a.UserPublicID != meta.UserPublicID || (!shared && a.ChannelID != meta.ChannelID) {
						return SubmitFlowerApprovalResponse{}, errors.New("workspace approval authority required")
					}
				}
				if toolnames.IsSharedTerminal(i.Approval.ToolName) {
					b := s.sharing
					if b == nil || !liveInteractivePrincipal(meta) || len(interactionIDs) != 1 {
						return SubmitFlowerApprovalResponse{}, ErrTerminalShareUnavailable
					}
					b.mu.Lock()
					task, ok := b.tasks[threadID]
					b.mu.Unlock()
					if !ok || task.turn != i.TurnID.String() || task.owner != meta.PersonalOwner() {
						return SubmitFlowerApprovalResponse{}, ErrTerminalShareUnavailable
					}
				}
				if i.Approval.ToolName == "sheets_create" || i.Approval.ToolName == "docs_create" || i.Approval.ToolName == "docs_propose" {
					a, e := s.snapshotThreadStore().GetExecutionAuthorityByTurn(ctx, threadID, i.TurnID.String())
					if e != nil || !documentApprovalAllowed(meta, a) {
						return SubmitFlowerApprovalResponse{}, errors.New("document approval requires the requesting session")
					}
				}
				if i.Approval.ToolName == "extension_change" {
					a, e := s.snapshotThreadStore().GetExecutionAuthorityByTurn(ctx, threadID, i.TurnID.String())
					if e != nil || a == nil || !meta.CanAdmin || a.EndpointID != meta.EndpointID || a.NamespacePublicID != meta.NamespacePublicID || a.UserPublicID != meta.UserPublicID || (!shared && a.ChannelID != meta.ChannelID) {
						return SubmitFlowerApprovalResponse{}, errors.New("extension_approval_authority_required")
					}
				}
			}
		}
		requestID, requestErr := newProductRequestID("approval_")
		if requestErr != nil {
			return SubmitFlowerApprovalResponse{}, requestErr
		}
		answers := make([]flruntime.InteractionAnswer, 0, len(interactionIDs))
		for _, id := range interactionIDs {
			answers = append(answers, flruntime.InteractionAnswer{InteractionID: id, Approved: &approved})
		}
		result, respondErr := typed.Respond(ctx, flruntime.RespondInput{
			ThreadID: identity.ThreadID(threadID), Answers: answers, RequestKey: flruntime.RequestKey(requestID),
		})
		if respondErr != nil {
			return SubmitFlowerApprovalResponse{}, normalizeApprovalDecisionError(respondErr, "")
		}
		current = result
		s.recordSidebarAnswers(ctx, storage, result, interactionIDs)
	}
	if current.ThreadID == "" {
		current, err = typed.View(ctx, identity.ThreadID(threadID))
		if err != nil {
			return SubmitFlowerApprovalResponse{}, err
		}
	}
	return SubmitFlowerApprovalResponse{OK: true, Current: current}, nil
}
