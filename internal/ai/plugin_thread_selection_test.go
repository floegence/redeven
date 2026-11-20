package ai

import (
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

func TestPluginSelectedHistoryRequiresCurrentExactGrant(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "bindings.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := newSendTurnTestServiceWithActivation(t, false, func(o *Options) { o.PluginFlower = store })
	defer s.Close()
	s.SetPluginFlowerHost(&pluginFlowerTestHost{})
	meta := testSendTurnMeta()
	ctx := t.Context()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "picker"}
	b, err := store.Bind(ctx, owner, "client", "client", "fp", []byte(`{"id":"client","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	native, err := s.CreateThread(ctx, meta, "Shared notes", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.CreateThread(ctx, meta, "Other notes", "", "", ""); err != nil {
		t.Fatal(err)
	}
	review := PluginSelectionReview{PluginFlowerConfigurationScope: PluginFlowerConfigurationScope{Installation: owner.Installation, BindingID: b.ID}, Hash: "request-hash", Thread: native.ThreadID, Request: "selection", Access: "read"}
	call := func(method string, args map[string]any, effect capability.Effect) (any, error) {
		args["binding_id"] = b.ID
		src := capability.ExecutionBinding{Effect: effect, PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", TargetMethod: "agent.conversation." + method, Confirmation: capability.ConfirmationEvidence{Confirmed: true, ConfirmationID: "decision", RequestSHA256: review.Hash}}
		return s.InvokePluginFlower(ctx, meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args})
	}
	pick := func() (any, error) {
		return call("pick", map[string]any{"access": review.Access, "request_id": review.Request}, capability.EffectWrite)
	}
	if _, err := s.PluginSelectionCandidates(ctx, meta, review.PluginFlowerConfigurationScope, "", "expired"); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("expired selection page must be refreshable: %v", err)
	}
	list := func() []libraryThread {
		t.Helper()
		v, e := call("threads", map[string]any{}, capability.EffectRead)
		if e != nil {
			t.Fatal(e)
		}
		return v.(libraryPage[libraryThread]).Items
	}
	if _, err = pick(); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("unreviewed pick: %v", err)
	}
	if err = s.ReviewPluginSelection(ctx, meta, review, false); err != nil {
		t.Fatal(err)
	}
	if len(list()) != 0 {
		t.Fatal("preparation disclosed a title")
	}
	picked, err := pick()
	if err != nil {
		t.Fatal(err)
	}
	first := picked.(PluginFlowerConversation)
	if first.ID == native.ThreadID || first.Key != first.ID || first.Title != "Shared notes" {
		t.Fatalf("selection = %+v", first)
	}
	if _, err = pick(); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("confirmation replay: %v", err)
	}
	if items := list(); len(items) != 1 || items[0].ID != first.ID {
		t.Fatalf("visible = %+v", items)
	}
	if _, err = call("send", map[string]any{"conversation_id": first.ID, "text": "confidential", "request_id": "unauthorized"}, capability.EffectExecute); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("read grant allowed send: %v", err)
	}
	grant := func() PluginFlowerConversation {
		t.Helper()
		if e := s.ReviewPluginSelection(ctx, meta, review, false); e != nil {
			t.Fatal(e)
		}
		v, e := pick()
		if e != nil {
			t.Fatal(e)
		}
		return v.(PluginFlowerConversation)
	}
	again := grant()
	if again.ID != first.ID || again.Key != first.Key {
		t.Fatal("duplicate grant changed handle")
	}
	revoke := review
	revoke.Grant = first.ID
	if err = s.ReviewPluginSelection(ctx, meta, revoke, true); err != nil {
		t.Fatal(err)
	}
	if len(list()) != 0 {
		t.Fatal("revoked title remained visible")
	}
	replacement := grant()
	if replacement.ID == first.ID {
		t.Fatal("old grant revived")
	}
	if _, err = call("history", map[string]any{"conversation_id": first.ID}, capability.EffectRead); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("revoked read: %v", err)
	}
	if _, err = call("history", map[string]any{"conversation_id": replacement.ID}, capability.EffectRead); err != nil {
		t.Fatal(err)
	}
	other := *meta
	other.NamespacePublicID += "-other"
	foreign, _, err := s.OpenPluginConversation(ctx, &other, owner, b.ID, "foreign", "Private in another namespace")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := call("locate", map[string]any{"id": foreign.ID}, capability.EffectRead); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("located cross-namespace private conversation: %v", err)
	}
	if rows := list(); len(rows) != 1 || rows[0].ID != replacement.ID {
		t.Fatalf("foreign namespace appeared in library: %+v", rows)
	}
}
