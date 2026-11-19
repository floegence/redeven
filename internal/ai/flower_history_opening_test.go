package ai

import (
	"context"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
)

type openingReadProbe struct {
	flruntime.ThreadService
	span          flruntime.ThreadItemRange
	page          flruntime.ThreadItemPage
	ranges, pages int
	waitAt        string
}

func (probe *openingReadProbe) ItemRange(ctx context.Context, scope threadquery.Scope, input flruntime.ThreadItemRangeInput) (flruntime.ThreadItemRange, error) {
	probe.ranges++
	if probe.waitAt == "range" {
		<-ctx.Done()
		return flruntime.ThreadItemRange{}, ctx.Err()
	}
	if scope.Authority == "" || input.ThreadID != probe.span.ThreadID || input.LeafID != probe.span.LeafID || input.AnchorID != "edge" || input.Exclude == 0 || !input.IntermediateAssistant {
		return flruntime.ThreadItemRange{}, threadquery.ErrInvalidQuery
	}
	return probe.span, nil
}

func (probe *openingReadProbe) ItemPage(ctx context.Context, scope threadquery.Scope, input flruntime.ThreadItemPageInput) (flruntime.ThreadItemPage, error) {
	probe.pages++
	if probe.waitAt == "page" {
		<-ctx.Done()
		return flruntime.ThreadItemPage{}, ctx.Err()
	}
	if scope.Authority == "" || input.ThreadID != probe.span.ThreadID || input.AncestorLeafID != probe.span.LeafID || input.AnchorID != probe.span.FirstItemID || input.Direction != flruntime.ThreadWindowAround || input.Limit != 6 || input.PreviewBytes != 1024 {
		return flruntime.ThreadItemPage{}, threadquery.ErrInvalidQuery
	}
	return probe.page, nil
}

func TestFlowerOpeningReadBudgetAndContinuity(t *testing.T) {
	for _, mode := range []string{"adjacent", "different-leaf", "active", "failed", "compaction", "approval", "range-deadline", "page-deadline", "large-neighbor", "large-question"} {
		t.Run(mode, func(t *testing.T) {
			ended, completed := time.Now(), flruntime.TurnOutcomeCompleted
			turn := flruntime.ThreadTurn{TurnID: "turn", RunID: "run", EndedAt: &ended, Outcome: &completed}
			prior := flruntime.ThreadTurn{TurnID: "prior", RunID: "earlier", EndedAt: &ended, Outcome: &completed, FinalItemIDs: []string{"answer"}}
			edge := flruntime.ThreadItem{ID: "edge", Kind: flruntime.ThreadItemTool, TurnID: turn.TurnID, RunID: turn.RunID, Ordinal: 100000, CanonicalOrdinal: 200000}
			current := flruntime.ThreadView{ThreadID: "thread", Activity: flruntime.ThreadActivityIdle, Items: []flruntime.ThreadItem{edge}, Turns: []flruntime.ThreadTurn{turn}}
			probe := &openingReadProbe{span: flruntime.ThreadItemRange{ThreadID: current.ThreadID, LeafID: "leaf", FirstItemID: "first-tool", TurnID: turn.TurnID, RunID: turn.RunID, FirstOrdinal: 4, LastOrdinal: edge.Ordinal, HasBefore: true}}
			probe.page = flruntime.ThreadItemPage{ThreadID: current.ThreadID, LeafID: "leaf", Turns: []flruntime.ThreadTurn{prior, turn}, Items: []flruntime.ThreadItem{
				{ID: "earlier-question", Kind: flruntime.ThreadItemUser, Ordinal: 1, CanonicalOrdinal: 1, TurnID: prior.TurnID, RunID: prior.RunID},
				{ID: "answer", Kind: flruntime.ThreadItemAssistant, Ordinal: 2, CanonicalOrdinal: 2, TurnID: prior.TurnID, RunID: prior.RunID},
				{ID: "question", Kind: flruntime.ThreadItemUser, Ordinal: 3, CanonicalOrdinal: 3, TurnID: turn.TurnID, RunID: turn.RunID},
				{ID: "first-tool", Kind: flruntime.ThreadItemTool, Ordinal: 4, CanonicalOrdinal: 4, TurnID: turn.TurnID, RunID: turn.RunID},
			}}
			window := &FlowerHistoryWindow{FirstItemID: edge.ID, HasBefore: true, LeafID: "leaf"}
			wantRanges, wantPages, wantItems := 1, 1, 0
			switch mode {
			case "adjacent":
				wantItems = 4
			case "different-leaf":
				probe.page.LeafID = "changed"
			case "active":
				current.Activity = flruntime.ThreadActivityActive
				wantRanges, wantPages = 0, 0
			case "failed":
				failed := flruntime.TurnOutcomeFailed
				current.Turns[0].Outcome = &failed
				wantRanges, wantPages = 0, 0
			case "compaction":
				window.precedingCompaction = 42
			case "approval":
				probe.span.Facts = flruntime.ThreadItemRangeApproval
				wantPages = 0
			case "range-deadline":
				probe.waitAt = "range"
				wantPages = 0
			case "page-deadline":
				probe.waitAt = "page"
			case "large-neighbor":
				probe.page.Items[1].Text = strings.Repeat("x", 8192)
				wantItems = 2
			case "large-question":
				probe.page.Items[2].Text = strings.Repeat("x", 8192)
			}
			service := Service{threadRuntime: probe}
			service.addFlowerOpeningPage(t.Context(), threadquery.Scope{Authority: "fixture"}, current, window)
			if probe.pages != wantPages || probe.ranges != wantRanges {
				t.Fatalf("lookups range=%d page=%d", probe.ranges, probe.pages)
			}
			if wantItems == 0 {
				if window.OpeningPage != nil || window.SkippedRange != nil || len(window.SequenceGaps) != 0 {
					t.Fatal("unverified prefix published")
				}
			} else if window.OpeningPage == nil || len(window.OpeningPage.Items) != wantItems || len(window.SequenceGaps) != 1 || window.OpeningPage.HasBefore != (wantItems == 2) {
				t.Fatalf("wrong opening: %+v", window)
			}
		})
	}
}
