package ai

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

type pluginReplyInput struct {
	RequestID string `json:"request_id"`
	Cursor    string `json:"cursor,omitempty"`
}
type pluginReplyPage struct {
	FailureCode string  `json:"failure_code,omitempty"`
	State       string  `json:"state"`
	Text        *string `json:"text,omitempty"`
	Next        string  `json:"next_cursor,omitempty"`
}

func readPluginConversationReply(ctx context.Context, client pluginClientScope, input pluginReplyInput) (pluginReplyPage, error) {
	var empty pluginReplyPage
	scope, ok := pluginScope(ctx)
	if !ok || scope.ConversationID == "" || input.RequestID == "" || len(input.RequestID) > 128 || len(input.Cursor) > 128 {
		return empty, pluginflower.ErrInvalid
	}
	c, err := client.service.pluginFlower.Conversation(ctx, client.owner, client.bindingID, scope.ConversationID)
	if err != nil {
		return empty, err
	}
	return client.service.originalPluginSendResult(ctx, client.meta, c, input)
}

func (s *Service) originalPluginSendResult(ctx context.Context, meta *session.Meta, c pluginflower.Conversation, input pluginReplyInput) (pluginReplyPage, error) {
	var empty pluginReplyPage
	r, v, err := s.pluginFlowerRequestView(ctx, c, input.RequestID)
	if err != nil {
		return empty, err
	}
	if r.State != "completed" {
		if input.Cursor != "" {
			return empty, pluginflower.ErrConflict
		}
		page := pluginReplyPage{State: r.State}
		if r.State == "failed" && v != nil {
			for _, turn := range v.Turns {
				if turn.TurnID.String() != r.TurnID || !turn.HasFailure {
					continue
				}
				diagnostic, err := s.GetFlowerTurnError(ctx, meta, c.ThreadID, flruntime.ThreadTurnFailureInput{TurnID: turn.TurnID, RunID: turn.RunID})
				if err != nil {
					return empty, err
				}
				if diagnostic != nil {
					page.FailureCode = diagnostic.Code
				}
				break
			}
		}
		return page, nil
	}
	return completedPluginReply(r, v, input.Cursor)
}

// FinalItemIDs are ordered canonical membership, independent of the live viewport.
func completedPluginReply(r PluginFlowerReceipt, view *flruntime.ThreadView, cursor string) (pluginReplyPage, error) {
	var empty pluginReplyPage
	if view == nil {
		return empty, pluginflower.ErrUnavailable
	}
	for _, turn := range view.Turns {
		if turn.TurnID.String() != r.TurnID || turn.Outcome == nil || *turn.Outcome != flruntime.TurnOutcomeCompleted {
			continue
		}
		if !turn.FinalBoundaryComplete {
			return empty, errors.New("final response boundary is unavailable")
		}
		items := make(map[string]string, len(turn.FinalItemIDs))
		for _, item := range view.Items {
			if item.TurnID == turn.TurnID && item.RunID == turn.RunID && item.Kind == flruntime.ThreadItemAssistant {
				items[item.ID] = item.Text
			}
		}
		parts := make([]string, 0, len(turn.FinalItemIDs))
		for _, id := range turn.FinalItemIDs {
			text, ok := items[id]
			if !ok {
				return empty, errors.New("final response item is unavailable")
			}
			parts = append(parts, text)
		}
		text := strings.Join(parts, "\n\n")
		offset := 0
		key := fmt.Sprintf("%x.", sha256.Sum256([]byte(pluginFlowerRequestKey(r.ConversationID, r.RequestID, r.TurnID, turn.RunID.String())+text)))
		if cursor != "" {
			raw, ok := strings.CutPrefix(cursor, key)
			if !ok {
				return empty, pluginflower.ErrConflict
			}
			n, err := strconv.Atoi(raw)
			if err != nil || n <= 0 || n >= len(text) || !utf8.RuneStart(text[n]) {
				return empty, pluginflower.ErrInvalid
			}
			offset = n
		}
		end := min(len(text), offset+(64<<10))
		for end < len(text) && !utf8.RuneStart(text[end]) {
			end--
		}
		chunk := text[offset:end]
		out := pluginReplyPage{State: "completed", Text: &chunk}
		if end < len(text) {
			out.Next = key + strconv.Itoa(end)
		}
		return out, nil
	}
	return empty, errors.New("completed request has no final turn")
}
