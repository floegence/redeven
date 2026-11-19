package ai

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

func TestPluginOriginalSendCancellationLeavesOtherQueueItemsAlone(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "plugin.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	svc.SetPluginFlowerHost(&pluginFlowerTestHost{})
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "test-plugin"}
	b, err := store.Bind(t.Context(), owner, "helper", "helper", "fp", []byte(`{"id":"helper","instructions":"Assist the user.","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Main")
	if err != nil {
		t.Fatal(err)
	}
	var pending []flruntime.ImportedPendingInput
	for _, name := range []string{"first", "second"} {
		pending = append(pending, flruntime.ImportedPendingInput{RequestKey: flruntime.RequestKey(pluginFlowerRequestKey(b.ID, c.ID, "send", name)), Input: flruntime.UserInput{Text: name}})
	}
	if _, err := svc.threadRuntime.ImportPendingInputs(t.Context(), flruntime.ImportPendingInputsInput{ThreadID: identity.ThreadID(c.ThreadID), Items: pending}); err != nil {
		t.Fatal(err)
	}
	call := func(method, id string) (any, error) {
		effect := capability.EffectRead
		if method == "cancel_send" {
			effect = capability.EffectExecute
		}
		args := map[string]any{"binding_id": b.ID, "conversation_id": c.ID, "request_id": id}
		src := capability.ExecutionBinding{Effect: effect, TargetMethod: "agent.conversation." + method, PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: args}}
		return svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args})
	}
	want := func(id, state string) {
		t.Helper()
		v, err := call("result", id)
		if err != nil || v.(pluginReplyPage).State != state {
			t.Fatalf("result(%s)=%+v, %v; want %s", id, v, err, state)
		}
	}
	want("missing", "unknown")
	want("first", "accepted")
	for range 2 {
		if _, err := call("cancel_send", "first"); err != nil {
			t.Fatal(err)
		}
		want("first", "cancelled")
		want("second", "accepted")
	}
	if _, err := call("cancel_send", "missing"); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("cancel unknown: %v", err)
	}
	view, err := svc.threadRuntime.View(t.Context(), identity.ThreadID(c.ThreadID))
	if err != nil || len(view.Queue) != 1 || view.Queue[0].Input.Text != "second" || len(view.Turns) != 0 {
		t.Fatalf("unexpected queue or execution after cancellation: %+v, %v", view.Queue, err)
	}
}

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
