package ai

import (
	"context"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
)

type requestLookupProbe struct {
	openingReadProbe
	input flruntime.ThreadItemPageInput
}

func (probe *requestLookupProbe) ItemPage(_ context.Context, scope threadquery.Scope, input flruntime.ThreadItemPageInput) (flruntime.ThreadItemPage, error) {
	probe.pages++
	if input != probe.input || scope.Authority != "reader" {
		return flruntime.ThreadItemPage{}, threadquery.ErrInvalidQuery
	}
	return probe.page, nil
}

func TestFlowerTurnRequestPreview(t *testing.T) {
	for _, mode := range []string{"mixed", "retried", "approval", "waiting", "uncertain", "stale", "wrong-run", "wrong-turn", "nonadjacent", "unsettled", "oversize", "deadline"} {
		t.Run(mode, func(t *testing.T) {
			ended := time.Now()
			input := flruntime.ThreadItemPageInput{ThreadID: "thread", AncestorLeafID: "leaf", AnchorID: "edge", Direction: flruntime.ThreadWindowBefore, Limit: 1, PreviewBytes: 1024}
			probe := &requestLookupProbe{input: input}
			probe.input.AnchorID = "first"
			probe.span = flruntime.ThreadItemRange{ThreadID: "thread", TurnID: "turn", RunID: "run", LeafID: "leaf", FirstItemID: "first", FirstOrdinal: 3, HasBefore: true, Facts: flruntime.ThreadItemRangeErrorPayload | flruntime.ThreadItemRangeCanceled}
			probe.page = flruntime.ThreadItemPage{ThreadID: "thread", LeafID: "leaf", HasAfter: true, Items: []flruntime.ThreadItem{{ID: "question", Kind: flruntime.ThreadItemUser, Ordinal: 2, TurnID: "turn", RunID: "run"}}, Turns: []flruntime.ThreadTurn{{TurnID: "turn", RunID: "run", EndedAt: &ended}}}
			pages := 1
			switch mode {
			case "retried":
				probe.page.Turns[0].RunID = "later-attempt"
			case "wrong-turn":
				probe.page.Turns[0].TurnID = "different-turn"
			case "approval":
				probe.span.Facts |= flruntime.ThreadItemRangeApproval
				pages = 0
			case "uncertain":
				probe.span.Facts |= flruntime.ThreadItemRangeUncertainEffect
				pages = 0
			case "waiting":
				probe.span.Activity.Waiting = 1
				pages = 0
			case "stale":
				probe.page.LeafID = "new"
			case "wrong-run":
				probe.page.Items[0].RunID = "other"
			case "nonadjacent":
				probe.page.Items[0].Ordinal--
			case "unsettled":
				probe.page.Turns[0].EndedAt = nil
			case "oversize":
				probe.page.Items[0].Text = strings.Repeat("x", 8192)
			case "deadline":
				probe.waitAt = "range"
				pages = 0
			}
			service := Service{threadRuntime: probe}
			page, err := service.readFlowerTurnRequest(t.Context(), threadquery.Scope{Authority: "reader"}, input)
			if err != nil || (page != nil) != (mode == "mixed" || mode == "retried") || probe.ranges != 1 || probe.pages != pages {
				t.Fatalf("accepted=%v reads=%d/%d err=%v", page != nil, probe.ranges, probe.pages, err)
			}
		})
	}
}
