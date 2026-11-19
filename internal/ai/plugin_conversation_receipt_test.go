package ai

import (
	"path/filepath"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
)

func TestPluginReceiptSettlesRemovedSendAcrossLaterAdmissions(t *testing.T) {
	db, err := pluginflower.Open(filepath.Join(t.TempDir(), "plugins.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	s := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = db })
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "installed"}
	b, err := db.Bind(t.Context(), owner, "helper", "helper", "fp", []byte(`{"id":"helper","instructions":"Assist.","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := s.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Conversation")
	if err != nil {
		t.Fatal(err)
	}
	ctx, _, err := s.pluginConversationContext(t.Context(), meta, owner, b.ID)
	if err != nil {
		t.Fatal(err)
	}
	queue := func(name string) {
		t.Helper()
		_, err := s.threadRuntime.ImportPendingInputs(ctx, flruntime.ImportPendingInputsInput{ThreadID: identity.ThreadID(c.ThreadID), Items: []flruntime.ImportedPendingInput{{RequestKey: flruntime.RequestKey(pluginFlowerRequestKey(b.ID, c.ID, "send", name)), Input: flruntime.UserInput{Text: name}}}})
		if err != nil {
			t.Fatal(err)
		}
	}
	queue("first")
	view, err := s.threadRuntime.View(ctx, identity.ThreadID(c.ThreadID))
	if err != nil || len(view.Queue) != 1 {
		t.Fatalf("queue: %v", err)
	}
	if err = s.DeleteQueuedInput(ctx, meta, c.ThreadID, view.Queue[0].ID); err != nil {
		t.Fatal(err)
	}
	queue("later")
	for key, state := range map[string]string{"first": "cancelled", "later": "accepted", "missing": "unknown"} {
		r, err := s.pluginFlowerReceipt(ctx, c, key)
		if err != nil || r.State != state || r.TurnID != "" {
			t.Fatalf("receipt(%s)=%+v %v", key, r, err)
		}
	}
}
