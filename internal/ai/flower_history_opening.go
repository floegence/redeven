package ai

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
)

type flowerOpeningPage struct {
	Turns       []flruntime.ThreadTurn `json:"turns,omitempty"`
	Items       []flowerPublicItem     `json:"items"`
	ThreadID    string                 `json:"thread_id"`
	LeafID      string                 `json:"leaf_id"`
	FirstItemID string                 `json:"first_item_id"`
	LastItemID  string                 `json:"last_item_id"`
	HasBefore   bool                   `json:"has_before"`
	HasAfter    bool                   `json:"has_after"`
}

func (s *Service) addFlowerOpeningPage(ctx context.Context, scope threadquery.Scope, current flruntime.ThreadView, window *FlowerHistoryWindow) {
	bounded, cancel := context.WithTimeout(ctx, 50*time.Millisecond)
	defer cancel()
	s.readFlowerOpeningPage(bounded, scope, current, window)
}

func (s *Service) readFlowerOpeningPage(ctx context.Context, scope threadquery.Scope, current flruntime.ThreadView, window *FlowerHistoryWindow) {
	if !window.HasBefore || window.HasAfter || window.LeafID == "" || current.Activity != flruntime.ThreadActivityIdle || len(current.Items) == 0 || len(current.Turns) != 1 {
		return
	}
	turn, edge := current.Turns[0], current.Items[0]
	if turn.EndedAt == nil || turn.Outcome == nil || *turn.Outcome != flruntime.TurnOutcomeCompleted || edge.ID != window.FirstItemID || edge.TurnID != turn.TurnID || edge.RunID != turn.RunID {
		return
	}
	for _, item := range current.Items {
		if item.Live || item.RunID != edge.RunID || item.TurnID != edge.TurnID || item.Kind != flruntime.ThreadItemTool && item.Kind != flruntime.ThreadItemThinking && item.Kind != flruntime.ThreadItemAssistant {
			return
		}
	}
	ranges, hasRange := s.threadRuntime.(flruntime.ThreadItemRangeReader)
	pages, hasPage := s.threadRuntime.(flruntime.ThreadItemPageReader)
	if !hasRange || !hasPage {
		return
	}
	predicate := flowerFoldedRange("turn")
	span, err := ranges.ItemRange(ctx, scope, flruntime.ThreadItemRangeInput{ThreadID: current.ThreadID, LeafID: window.LeafID, AnchorID: edge.ID, Kinds: predicate.Kinds, Exclude: predicate.Exclude, IntermediateAssistant: true})
	if err != nil || span.ThreadID != current.ThreadID || span.LeafID != window.LeafID || span.FirstOrdinal > edge.Ordinal || !span.HasBefore || span.TurnID != edge.TurnID || span.RunID != edge.RunID || span.Activity.Pending+span.Activity.Running+span.Activity.Waiting != 0 || span.Facts&predicate.Exclude != 0 {
		return
	}
	page, err := pages.ItemPage(ctx, scope, flruntime.ThreadItemPageInput{ThreadID: current.ThreadID, AncestorLeafID: span.LeafID, AnchorID: span.FirstItemID, Direction: flruntime.ThreadWindowAround, Limit: 6, PreviewBytes: 1024})
	if err != nil || page.ThreadID != current.ThreadID || page.LeafID != span.LeafID {
		return
	}
	endpoint := slices.IndexFunc(page.Items, func(item flruntime.ThreadItem) bool { return item.ID == span.FirstItemID })
	if endpoint < 1 || page.Items[endpoint-1].Kind != flruntime.ThreadItemUser || page.Items[endpoint-1].TurnID != edge.TurnID || page.Items[endpoint-1].Ordinal+1 != span.FirstOrdinal || window.precedingCompaction >= page.Items[endpoint-1].CanonicalOrdinal {
		return
	}
	first := endpoint - 1
	opening := &flowerOpeningPage{ThreadID: page.ThreadID.String(), LeafID: page.LeafID, LastItemID: span.FirstItemID, HasAfter: true}
	if first >= 2 {
		question, answer := page.Items[first-2], page.Items[first-1]
		for _, prior := range page.Turns {
			if question.Kind == flruntime.ThreadItemUser && answer.Kind == flruntime.ThreadItemAssistant && question.TurnID == prior.TurnID && answer.TurnID == prior.TurnID && prior.TurnID != turn.TurnID && prior.Outcome != nil && *prior.Outcome == flruntime.TurnOutcomeCompleted && slices.Contains(prior.FinalItemIDs, answer.ID) && question.CanonicalOrdinal > window.precedingCompaction {
				first -= 2
				opening.Turns = []flruntime.ThreadTurn{prior}
				break
			}
		}
	}
	opening.FirstItemID, opening.HasBefore = page.Items[first].ID, page.HasBefore || first > 0
	for _, item := range page.Items[first : endpoint+1] {
		projected, err := projectFlowerWindowItem(item, opening.ThreadID, nil)
		if err != nil {
			return
		}
		opening.Items = append(opening.Items, projected)
	}
	raw, err := json.Marshal(opening)
	if err == nil && len(raw) > 8<<10 && len(opening.Items) == 4 {
		opening.Items, opening.Turns, opening.FirstItemID, opening.HasBefore = opening.Items[2:], nil, opening.Items[2].ID, true
		raw, err = json.Marshal(opening)
	}
	if err != nil || len(raw) > 8<<10 || ctx.Err() != nil {
		return
	}
	window.OpeningPage, window.SkippedRange = opening, &span
	if span.Counts.Assistant == 0 && edge.Ordinal > span.FirstOrdinal+1 {
		window.SequenceGaps = append(window.SequenceGaps, FlowerHistorySequenceGap{BeforeID: span.FirstItemID, AfterID: edge.ID, First: span.FirstOrdinal + 1, Last: edge.Ordinal, TurnID: span.TurnID, RunID: span.RunID})
	}
}
