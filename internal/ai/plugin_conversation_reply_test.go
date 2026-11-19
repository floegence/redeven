package ai

import (
	"errors"
	"strings"
	"testing"
	"unicode/utf8"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
)

func TestPluginReplyReadsOnlyOrderedFinalItemsForOriginalRequest(t *testing.T) {
	result := PluginFlowerReceipt{ConversationID: "conversation", RequestID: "first", TurnID: "turn"}
	completed := flruntime.TurnOutcomeCompleted
	first := strings.Repeat("x", (64<<10)-1) + "\u754c"
	v := flruntime.ThreadView{
		Turns: []flruntime.ThreadTurn{{TurnID: "turn", RunID: "run", Outcome: &completed, FinalBoundaryComplete: true, FinalItemIDs: []string{"a", "b"}}},
		Items: []flruntime.ThreadItem{
			{ID: "intermediate", TurnID: "turn", RunID: "run", Kind: flruntime.ThreadItemAssistant, Text: "superseded"},
			{ID: "b", TurnID: "turn", RunID: "run", Kind: flruntime.ThreadItemAssistant, Text: "suffix"},
			{ID: "a", TurnID: "turn", RunID: "run", Kind: flruntime.ThreadItemAssistant, Text: first},
		},
	}
	page, err := completedPluginReply(result, &v, "")
	if err != nil || page.Text == nil || len(*page.Text) != (64<<10)-1 || !utf8.ValidString(*page.Text) || page.Next == "" {
		t.Fatalf("first page cut a rune or omitted continuation: %v", err)
	}
	last, err := completedPluginReply(result, &v, page.Next)
	if err != nil || last.Text == nil || *page.Text+*last.Text != first+"\n\nsuffix" || last.Next != "" {
		t.Fatalf("incomplete original answer: %v", err)
	}
	other := result
	other.RequestID = "second"
	if _, err := completedPluginReply(other, &v, page.Next); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("accepted a different request's cursor: %v", err)
	}
	v.Items[1].Text = "revised"
	if _, err := completedPluginReply(result, &v, page.Next); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("accepted a cursor for changed text: %v", err)
	}
	v.Items[1].TurnID = "other-turn"
	if _, err := completedPluginReply(result, &v, ""); err == nil {
		t.Fatal("used a final item outside the original turn")
	}
	v.Turns[0].FinalItemIDs = nil
	empty, err := completedPluginReply(result, &v, "")
	if err != nil || empty.State != "completed" || empty.Text == nil || *empty.Text != "" {
		t.Fatalf("lost recorded empty final answer: %+v, %v", empty, err)
	}
	v.Turns[0].FinalBoundaryComplete = false
	if _, err := completedPluginReply(result, &v, ""); err == nil {
		t.Fatal("represented an unknown final boundary as an empty reply")
	}
}
