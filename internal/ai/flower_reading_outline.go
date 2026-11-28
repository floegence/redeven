package ai

import (
	"context"
	"errors"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage/spi"
	"github.com/floegence/floret/v7/threadquery"
)

func (s *Service) readFlowerOutline(ctx context.Context, scope threadquery.Scope, request FlowerHistoryRequest, input flruntime.ThreadWindowInput) (flruntime.ThreadView, *FlowerHistoryWindow, error) {
	if request.ObserverID != "" || request.ReadingRevision != 0 || request.AnchorID == "" || request.AnchorOffset != 0 || request.ItemIDs != nil || len(request.RetainItemIDs) != 0 || request.SkipFolded != "" || request.Direction != flruntime.ThreadWindowBefore && request.Direction != flruntime.ThreadWindowAfter || request.Limit < 1 || request.Limit > 40 {
		return flruntime.ThreadView{}, nil, threadquery.ErrInvalidQuery
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadItemRangePageReader)
	if !ok {
		return flruntime.ThreadView{}, nil, flruntime.ErrUnsupportedStoreCapability
	}
	predicate := flowerFoldedRange("turn")
	predicate.Exclude &^= flruntime.ThreadItemRangeErrorPayload
	spans, err := reader.ItemRangePage(ctx, scope, flruntime.ThreadItemRangePageInput{ThreadID: input.ThreadID, LeafID: request.OutlineLeaf, AnchorID: input.AnchorID, Direction: input.Direction, Limit: min(request.Limit, 24), Predicate: *predicate})
	if err != nil && !errors.Is(err, spi.ErrConflict) {
		return flruntime.ThreadView{}, nil, err
	}
	adjacent := func() (flruntime.ThreadView, *FlowerHistoryWindow, error) {
		return readFlowerHistory(ctx, s.threadRuntime, scope, input)
	}
	if len(spans) == 0 {
		return adjacent()
	}
	selection := flruntime.ThreadWindowInput{ThreadID: input.ThreadID, IncludeSummary: true, ActivityFields: true, PreviewBytes: input.PreviewBytes}
	var folded []flruntime.ThreadItemRange
	for _, span := range spans {
		selection.ItemIDs = append(selection.ItemIDs, span.FirstItemID)
		if span.FirstItemID != span.LastItemID {
			selection.ItemIDs = append(selection.ItemIDs, span.LastItemID)
		}
		if span.Matched && span.LastOrdinal > span.FirstOrdinal+1 {
			folded = append(folded, span.ThreadItemRange)
		}
	}
	if len(folded) == 0 {
		return adjacent()
	}
	view, window, err := readFlowerHistorySelection(ctx, s.threadRuntime, scope, selection, false)
	if err != nil {
		return flruntime.ThreadView{}, nil, err
	}
	if window.LeafID != request.OutlineLeaf || view.Context == nil {
		return adjacent()
	}
	turns := map[identity.TurnID]flruntime.ThreadTurn{}
	for _, turn := range view.Turns {
		turns[turn.TurnID] = turn
	}
	items := map[string]flruntime.ThreadItem{}
	for _, item := range view.Items {
		items[item.ID] = item
	}
	if len(items) != len(selection.ItemIDs) {
		return flruntime.ThreadView{}, nil, threadquery.ErrRecordUnavailable
	}
	for _, span := range folded {
		turn := turns[span.TurnID]
		if turn.EndedAt == nil || turn.Outcome == nil || turn.Kind == flruntime.TurnKindContextCompaction {
			return adjacent()
		}
		first, last := items[span.FirstItemID], items[span.LastItemID]
		if first.Ordinal != span.FirstOrdinal || last.Ordinal != span.LastOrdinal || first.TurnID != span.TurnID || last.TurnID != span.TurnID || first.RunID != span.RunID || last.RunID != span.RunID || first.Live || last.Live {
			return adjacent()
		}
		for _, compaction := range window.compactionAnchors {
			if compaction.CanonicalOrdinal > first.CanonicalOrdinal && compaction.CanonicalOrdinal < last.CanonicalOrdinal && (compaction.AfterItemID == "" || compaction.TurnID != span.TurnID || compaction.RunID != span.RunID) {
				return adjacent()
			}
		}
	}
	for index := 1; index < len(view.Items); index++ {
		before, after := view.Items[index-1], view.Items[index]
		if after.Ordinal <= before.Ordinal+1 {
			continue
		}
		for _, span := range folded {
			if span.Counts.Assistant == 0 && before.Ordinal >= span.FirstOrdinal && after.Ordinal <= span.LastOrdinal {
				blocked := false
				for _, compaction := range window.compactionAnchors {
					if compaction.CanonicalOrdinal > before.CanonicalOrdinal && compaction.CanonicalOrdinal < after.CanonicalOrdinal {
						blocked = true
						break
					}
				}
				if !blocked {
					window.SequenceGaps = append(window.SequenceGaps, FlowerHistorySequenceGap{BeforeID: before.ID, AfterID: after.ID, First: before.Ordinal + 1, Last: after.Ordinal, TurnID: span.TurnID, RunID: span.RunID})
				}
				break
			}
		}
	}
	window.FoldedRanges = folded
	view.Context = flowerWindowContext(view.Context, view.Items, "")
	view.Context.ModelContext = nil
	view.Context.ContextUsage = nil
	view.Context.UsageTotals = nil
	view.Goal = nil
	view.Queue = nil
	view.RestoredInputs = nil
	view.ToolCallPreviews = nil
	return view, window, nil
}
