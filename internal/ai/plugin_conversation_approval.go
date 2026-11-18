package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

// These bounded, process-local records retain invocation and user-review
// evidence. Pending/resolved state always comes from the canonical interaction.
// A restart never restores an intent secret or an unconsumed user approval.
type pluginApprovalKey struct{ Thread, Turn, Run, Call string }
type pluginApprovalInvocationKey struct{}
type pluginApprovalEvidence struct {
	owner        pluginflower.Owner
	authority    pluginFlowerAuthority
	meta         session.Meta
	method       string
	arguments    json.RawMessage
	validate     func(context.Context) error
	expires      time.Time
	confirmation PluginFlowerNativeConfirmation
	reviewed     bool
	consumed     bool
}
type pluginApprovalReview struct {
	scope      PluginFlowerConfigurationScope
	channel    string
	approval   SubmitFlowerApprovalRequest
	selection  json.RawMessage
	entries    map[pluginApprovalKey]*pluginApprovalEvidence
	expires    time.Time
	authorized bool
}
type PluginFlowerApprovalRequest struct {
	PluginFlowerConfigurationScope
	Approval SubmitFlowerApprovalRequest `json:"approval"`
}
type PluginFlowerApprovalReview struct {
	ID       string                     `json:"review_id"`
	Approved bool                       `json:"approved"`
	Items    []PluginFlowerApprovalItem `json:"items"`
}
type PluginFlowerApprovalItem struct {
	Interaction flruntime.ThreadInteraction `json:"interaction"`
	Method      string                      `json:"method,omitempty"`
	Arguments   json.RawMessage             `json:"arguments,omitempty"`
	Plan        any                         `json:"plan,omitempty"`
}
type PluginFlowerApprovalDecision struct {
	PluginFlowerConfigurationScope
	ReviewID string `json:"review_id"`
}

func (s *Service) recordPluginApproval(key pluginApprovalKey, owner pluginflower.Owner, authority pluginFlowerAuthority, meta *session.Meta, method string, args map[string]any, validate func(context.Context) error) error {
	if key.Thread == "" || key.Turn == "" || key.Run == "" || key.Call == "" || meta == nil || validate == nil {
		return pluginflower.ErrInvalid
	}
	raw, err := json.Marshal(args)
	if err != nil || len(raw) > 1<<20 {
		return pluginflower.ErrInvalid
	}
	now := time.Now()
	s.pluginApprovalsMu.Lock()
	defer s.pluginApprovalsMu.Unlock()
	s.prunePluginApprovalsLocked(now)
	if existing := s.pluginApprovals[key]; existing != nil {
		if existing.authority.Source.InvocationID != authority.Source.InvocationID || existing.method != method || !bytes.Equal(existing.arguments, raw) {
			return pluginflower.ErrConflict
		}
		return nil
	}
	if len(s.pluginApprovals) >= 1024 {
		return pluginflower.ErrUnavailable
	}
	if s.pluginApprovals == nil {
		s.pluginApprovals = make(map[pluginApprovalKey]*pluginApprovalEvidence)
	}
	ttl := s.approvalTimeout
	if ttl < 30*time.Minute {
		ttl = 30 * time.Minute
	}
	s.pluginApprovals[key] = &pluginApprovalEvidence{owner: owner, authority: authority, meta: *meta, method: method, arguments: raw, validate: validate, expires: now.Add(ttl)}
	return nil
}
func (s *Service) prunePluginApprovalsLocked(now time.Time) {
	for key, value := range s.pluginApprovals {
		if !value.expires.After(now) {
			delete(s.pluginApprovals, key)
		}
	}
	for key, value := range s.pluginApprovalReviews {
		if !value.expires.After(now) {
			delete(s.pluginApprovalReviews, key)
		}
	}
}

func (s *Service) reconcilePluginApprovalEvidence(update flruntime.ThreadUpdate) {
	if update.Facts.Activity != flruntime.ThreadActivityIdle || update.Facts.LastOutcome == nil || update.Facts.Attention.ApprovalCount > 0 || update.Facts.Attention.InputCount > 0 {
		return
	}
	s.pluginApprovalsMu.Lock()
	defer s.pluginApprovalsMu.Unlock()
	for key := range s.pluginApprovals {
		if key.Thread == update.ThreadID.String() && key.Turn == update.TurnID.String() {
			delete(s.pluginApprovals, key)
		}
	}
	for id, review := range s.pluginApprovalReviews {
		for key := range review.entries {
			if key.Thread == update.ThreadID.String() && key.Turn == update.TurnID.String() {
				delete(s.pluginApprovalReviews, id)
				break
			}
		}
	}
}
func pluginApprovalSelection(view flruntime.ThreadView, req SubmitFlowerApprovalRequest) ([]flruntime.ThreadInteraction, error) {
	if req.ThreadID != view.ThreadID.String() {
		return nil, pluginflower.ErrUnavailable
	}
	ids := append([]string(nil), req.InteractionIDs...)
	if req.InteractionID != "" {
		if len(ids) > 0 || req.RejectAll {
			return nil, pluginflower.ErrInvalid
		}
		ids = []string{req.InteractionID}
	}
	if req.RejectAll {
		if len(ids) > 0 {
			return nil, pluginflower.ErrInvalid
		}
		for _, in := range view.Interactions {
			if in.Kind == flruntime.ThreadInteractionApproval && !in.Resolved {
				ids = append(ids, in.ID)
			}
		}
	}
	if len(ids) == 0 || len(ids) > 128 {
		return nil, pluginflower.ErrInvalid
	}
	seen := map[string]bool{}
	out := make([]flruntime.ThreadInteraction, 0, len(ids))
	for _, id := range ids {
		if id == "" || seen[id] {
			return nil, pluginflower.ErrInvalid
		}
		seen[id] = true
		found := false
		for _, in := range view.Interactions {
			if in.ID == id && in.Kind == flruntime.ThreadInteractionApproval && !in.Resolved && in.Approval != nil {
				out = append(out, in)
				found = true
				break
			}
		}
		if !found {
			return nil, pluginflower.ErrConflict
		}
	}
	return out, nil
}
func (s *Service) pluginApprovalContext(ctx context.Context, meta *session.Meta, req PluginFlowerApprovalRequest) (context.Context, pluginflower.Binding, []flruntime.ThreadInteraction, error) {
	ctx, binding, err := s.pluginConfigurationContext(ctx, meta, req.PluginFlowerConfigurationScope)
	if err != nil {
		return ctx, binding, nil, err
	}
	c, err := s.pluginFlower.Conversation(ctx, binding.Owner, binding.ID, req.ConversationID)
	if err != nil || c.ThreadID != req.Approval.ThreadID {
		return ctx, binding, nil, pluginflower.ErrUnavailable
	}
	view, err := s.threadRuntime.View(ctx, identity.ThreadID(c.ThreadID))
	if err != nil {
		return ctx, binding, nil, err
	}
	selected, err := pluginApprovalSelection(view, req.Approval)
	return ctx, binding, selected, err
}

// PreparePluginFlowerApproval belongs only to the authenticated parent surface.
// A request selects canonical identities, never native arguments or a plan.
func (s *Service) PreparePluginFlowerApproval(ctx context.Context, meta *session.Meta, req PluginFlowerApprovalRequest) (PluginFlowerApprovalReview, error) {
	if s.temporaryParent == nil && strings.HasPrefix(req.ConversationID, "pft_") {
		child, release, err := s.temporaryDialog(ctx, meta, req.PluginFlowerConfigurationScope)
		if err != nil {
			return PluginFlowerApprovalReview{}, err
		}
		defer release()
		return child.PreparePluginFlowerApproval(ctx, meta, req)
	}
	ctx, binding, selected, err := s.pluginApprovalContext(ctx, meta, req)
	if err != nil {
		return PluginFlowerApprovalReview{}, err
	}
	s.mu.Lock()
	native, ok := s.pluginFlowerHost.(PluginFlowerConfirmationHost)
	s.mu.Unlock()
	result := PluginFlowerApprovalReview{Approved: req.Approval.Approved && !req.Approval.RejectAll, Items: []PluginFlowerApprovalItem{}}
	entries := make(map[pluginApprovalKey]*pluginApprovalEvidence)
	for _, in := range selected {
		item := PluginFlowerApprovalItem{Interaction: in}
		key := pluginApprovalKey{Thread: req.Approval.ThreadID, Turn: in.TurnID.String(), Run: in.RunID.String(), Call: in.ToolCallID}
		s.pluginApprovalsMu.Lock()
		evidence := s.pluginApprovals[key]
		s.pluginApprovalsMu.Unlock()
		if evidence != nil && result.Approved {
			if !ok || evidence.owner != binding.Owner || evidence.authority.BindingID != binding.ID || !evidence.expires.After(time.Now()) {
				return result, pluginflower.ErrUnavailable
			}
			if err := evidence.validate(ctx); err != nil {
				return result, err
			}
			var args map[string]any
			if err := json.Unmarshal(evidence.arguments, &args); err != nil {
				return result, err
			}
			confirmation, err := native.PrepareConfirmation(ctx, &evidence.meta, evidence.authority.Source, evidence.method, args)
			if err != nil {
				return result, err
			}
			if confirmation.ID == "" || !confirmation.ExpiresAt.After(time.Now()) {
				return result, pluginflower.ErrUnavailable
			}
			item.Method, item.Arguments, item.Plan = evidence.method, bytes.Clone(evidence.arguments), confirmation.Plan
			s.pluginApprovalsMu.Lock()
			if s.pluginApprovals[key] != evidence || evidence.consumed {
				s.pluginApprovalsMu.Unlock()
				return result, pluginflower.ErrConflict
			}
			// Preparing another review invalidates approval of the prior plan.
			copied := *evidence
			copied.confirmation = confirmation
			copied.reviewed = false
			s.pluginApprovals[key] = &copied
			entries[key] = &copied
			s.pluginApprovalsMu.Unlock()
		}
		result.Items = append(result.Items, item)
	}
	// Preflight may have yielded to a cancellation, new turn, or revoke.
	_, _, current, err := s.pluginApprovalContext(ctx, meta, req)
	if err != nil {
		return result, err
	}
	expected, _ := json.Marshal(selected)
	actual, _ := json.Marshal(current)
	if !bytes.Equal(expected, actual) {
		return result, pluginflower.ErrConflict
	}
	id, err := newProductRequestID("plugin_review_")
	if err != nil {
		return result, err
	}
	s.pluginApprovalsMu.Lock()
	defer s.pluginApprovalsMu.Unlock()
	s.prunePluginApprovalsLocked(time.Now())
	if len(s.pluginApprovalReviews) >= 128 {
		return result, pluginflower.ErrUnavailable
	}
	if s.pluginApprovalReviews == nil {
		s.pluginApprovalReviews = make(map[string]*pluginApprovalReview)
	}
	s.pluginApprovalReviews[id] = &pluginApprovalReview{scope: req.PluginFlowerConfigurationScope, channel: meta.ChannelID, approval: req.Approval, selection: expected, entries: entries, expires: time.Now().Add(10 * time.Minute)}
	result.ID = id
	return result, nil
}
func (s *Service) AuthorizePluginFlowerApproval(ctx context.Context, meta *session.Meta, decision PluginFlowerApprovalDecision) error {
	if s.temporaryParent == nil && strings.HasPrefix(decision.ConversationID, "pft_") {
		child, release, err := s.temporaryDialog(ctx, meta, decision.PluginFlowerConfigurationScope)
		if err != nil {
			return err
		}
		defer release()
		return child.AuthorizePluginFlowerApproval(ctx, meta, decision)
	}
	s.pluginApprovalsMu.Lock()
	review := s.pluginApprovalReviews[decision.ReviewID]
	s.pluginApprovalsMu.Unlock()
	if review == nil || review.scope != decision.PluginFlowerConfigurationScope || meta == nil || review.channel != meta.ChannelID || !review.expires.After(time.Now()) {
		return pluginflower.ErrUnavailable
	}
	_, _, selected, err := s.pluginApprovalContext(ctx, meta, PluginFlowerApprovalRequest{PluginFlowerConfigurationScope: review.scope, Approval: review.approval})
	if err != nil {
		return err
	}
	raw, _ := json.Marshal(selected)
	if !bytes.Equal(raw, review.selection) {
		return pluginflower.ErrConflict
	}
	for _, entry := range review.entries {
		if err := entry.validate(ctx); err != nil {
			return err
		}
	}
	s.pluginApprovalsMu.Lock()
	defer s.pluginApprovalsMu.Unlock()
	if s.pluginApprovalReviews[decision.ReviewID] != review {
		return pluginflower.ErrConflict
	}
	for key, entry := range review.entries {
		if s.pluginApprovals[key] != entry || entry.consumed || !entry.confirmation.ExpiresAt.After(time.Now()) {
			return pluginflower.ErrConflict
		}
	}
	review.authorized = true
	return nil
}
func (s *Service) consumePluginFlowerReview(ctx context.Context, meta *session.Meta, bindingID, conversationID string, req SubmitFlowerApprovalRequest) error {
	expected, _ := json.Marshal(req)
	s.pluginApprovalsMu.Lock()
	var review *pluginApprovalReview
	var reviewID string
	for id, value := range s.pluginApprovalReviews {
		raw, _ := json.Marshal(value.approval)
		if value.authorized && value.scope.BindingID == bindingID && value.scope.ConversationID == conversationID && value.channel == meta.ChannelID && value.expires.After(time.Now()) && bytes.Equal(raw, expected) {
			review, reviewID = value, id
			break
		}
	}
	s.pluginApprovalsMu.Unlock()
	if review == nil {
		return pluginflower.ErrUnavailable
	}
	_, _, selected, err := s.pluginApprovalContext(ctx, meta, PluginFlowerApprovalRequest{PluginFlowerConfigurationScope: review.scope, Approval: req})
	if err != nil {
		return err
	}
	raw, _ := json.Marshal(selected)
	if !bytes.Equal(raw, review.selection) {
		return pluginflower.ErrConflict
	}
	s.pluginApprovalsMu.Lock()
	defer s.pluginApprovalsMu.Unlock()
	if s.pluginApprovalReviews[reviewID] != review {
		return pluginflower.ErrConflict
	}
	for key, entry := range review.entries {
		if s.pluginApprovals[key] != entry || entry.consumed || !entry.confirmation.ExpiresAt.After(time.Now()) {
			return pluginflower.ErrConflict
		}
	}
	delete(s.pluginApprovalReviews, reviewID)
	for _, entry := range review.entries {
		entry.reviewed = req.Approved && !req.RejectAll
	}
	return nil
}
func (s *Service) consumePluginApproval(ctx context.Context, key pluginApprovalKey, authority pluginFlowerAuthority, method string, args map[string]any) (string, error) {
	raw, err := json.Marshal(args)
	if err != nil {
		return "", err
	}
	s.pluginApprovalsMu.Lock()
	evidence := s.pluginApprovals[key]
	if evidence == nil || evidence.consumed || !evidence.reviewed || evidence.authority.Source.InvocationID != authority.Source.InvocationID || evidence.method != method || !bytes.Equal(evidence.arguments, raw) || !evidence.confirmation.ExpiresAt.After(time.Now()) {
		s.pluginApprovalsMu.Unlock()
		return "", pluginflower.ErrUnavailable
	}
	evidence.consumed = true
	delete(s.pluginApprovals, key)
	confirmation := evidence.confirmation.ID
	s.pluginApprovalsMu.Unlock()
	if err := evidence.validate(ctx); err != nil {
		return "", err
	}
	auth, ok := ctx.Value(floretToolExecutionAuthorizationContextKey{}).(floretToolExecutionAuthorization)
	if !ok || !auth.approvalSatisfied || auth.toolID != key.Call {
		return "", errors.New("canonical plugin effect authorization is unavailable")
	}
	return confirmation, nil
}
