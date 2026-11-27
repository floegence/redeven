package ai

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage/spi"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/session"
)

type FlowerReadingPageInput struct {
	flruntime.ThreadItemPageInput
	TurnRequest bool `json:"turn_request,omitempty"`
}

func (s *Service) GetFlowerReadingPage(ctx context.Context, meta *session.Meta, id string, input FlowerReadingPageInput) (*flruntime.ThreadItemPage, error) {
	if !input.TurnRequest {
		page, err := s.GetFlowerHistoryPage(ctx, meta, id, input.ThreadItemPageInput)
		return &page, err
	}
	scope, err := s.flowerHistoryScope(ctx, meta, id)
	if err != nil {
		return nil, err
	}
	input.ThreadID = identity.ThreadID(id)
	return s.readFlowerTurnRequest(ctx, scope, input.ThreadItemPageInput)
}

// This returns only the request, never evidence that the intervening work is safe to skip.
func (s *Service) readFlowerTurnRequest(ctx context.Context, scope threadquery.Scope, input flruntime.ThreadItemPageInput) (*flruntime.ThreadItemPage, error) {
	if input.AncestorLeafID == "" || input.AnchorID == "" || input.Direction != flruntime.ThreadWindowBefore || input.Limit != 1 || input.PreviewBytes != 1024 {
		return nil, threadquery.ErrInvalidQuery
	}
	bounded, cancel := context.WithTimeout(ctx, 150*time.Millisecond)
	defer cancel()
	optional := func(err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if errors.Is(err, threadquery.ErrInvalidQuery) || errors.Is(err, threadquery.ErrRecordUnavailable) || errors.Is(err, spi.ErrConflict) || errors.Is(err, context.DeadlineExceeded) {
			return nil
		}
		return err
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadItemRangeReader)
	if !ok {
		return nil, flruntime.ErrUnsupportedStoreCapability
	}
	const blockers = flruntime.ThreadItemRangeUncertainEffect | flruntime.ThreadItemRangeApproval | flruntime.ThreadItemRangeInputRequired
	span, err := reader.ItemRange(bounded, scope, flruntime.ThreadItemRangeInput{ThreadID: input.ThreadID, LeafID: input.AncestorLeafID, AnchorID: input.AnchorID, Kinds: flowerFoldedRange("turn").Kinds, Exclude: blockers, IntermediateAssistant: true})
	if err != nil {
		return nil, optional(err)
	}
	if !span.HasBefore || span.LeafID != input.AncestorLeafID || span.ThreadID != input.ThreadID || span.Facts&blockers != 0 || span.Activity.Pending+span.Activity.Running+span.Activity.Waiting+span.Activity.Unknown != 0 {
		return nil, nil
	}
	input.AnchorID = span.FirstItemID
	page, err := s.readFlowerHistoryPage(bounded, scope, input)
	if err != nil {
		return nil, optional(err)
	}
	if page.LeafID != span.LeafID || page.ThreadID != input.ThreadID || len(page.Items) != 1 || !page.HasAfter {
		return nil, nil
	}
	question := page.Items[0]
	if question.Kind != flruntime.ThreadItemUser || question.Live || question.Ordinal+1 != span.FirstOrdinal || question.TurnID != span.TurnID || question.RunID != span.RunID || len(page.Turns) != 1 || page.Turns[0].EndedAt == nil || page.Turns[0].RunID != span.RunID || page.Turns[0].TurnID != span.TurnID {
		return nil, nil
	}
	if raw, err := json.Marshal(page); err != nil || len(raw) > 8<<10 {
		return nil, err
	}
	return &page, nil
}
