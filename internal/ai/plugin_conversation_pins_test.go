package ai

import (
	"encoding/json"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
)

func TestPluginConversationPinsDoNotReadOrRewriteOtherScopes(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	ordinary, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "ordinary"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetThreadPinned(t.Context(), meta, ordinary.ThreadID, true); err != nil {
		t.Fatal(err)
	}
	before, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, ordinary.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin"}
	b, err := store.Bind(t.Context(), owner, "object", "profile", "fp", json.RawMessage(`{"id":"profile","instructions":"","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	ctx, _, err := svc.pluginConversationContext(t.Context(), meta, owner, b.ID)
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, key := range []string{"a", "b"} {
		c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, key, key)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, c.ThreadID)
		out, err := svc.SetThreadPinned(ctx, meta, c.ThreadID, true)
		if err != nil {
			t.Fatal(err)
		}
		for _, pin := range out.Pins {
			if pin.ThreadID == ordinary.ThreadID {
				t.Fatal("plugin pin receipt leaked ordinary metadata")
			}
		}
	}
	changes, err := svc.MovePinnedThread(ctx, meta, ids[1], ids[0], "before")
	if err != nil {
		t.Fatal(err)
	}
	for _, pin := range changes {
		if pin.ThreadID == ordinary.ThreadID {
			t.Fatal("plugin reorder receipt leaked ordinary metadata")
		}
	}
	after, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, ordinary.ThreadID)
	if err != nil || !reflect.DeepEqual(before, after) {
		t.Fatalf("plugin pins rewrote ordinary metadata: %v", err)
	}
	privateBefore, _ := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, ids[0])
	second, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "second"})
	if err != nil {
		t.Fatal(err)
	}
	out, err := svc.SetThreadPinned(t.Context(), meta, second.ThreadID, true)
	if err != nil {
		t.Fatal(err)
	}
	for _, pin := range out.Pins {
		if pin.ThreadID == ids[0] || pin.ThreadID == ids[1] {
			t.Fatal("ordinary pin receipt leaked plugin metadata")
		}
	}
	privateAfter, _ := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, ids[0])
	if !reflect.DeepEqual(privateBefore, privateAfter) {
		t.Fatal("ordinary pins rewrote plugin metadata")
	}
	if _, err := svc.MovePinnedThread(ctx, meta, ids[0], ordinary.ThreadID, "before"); err == nil {
		t.Fatal("cross-scope anchor accepted")
	}
}
