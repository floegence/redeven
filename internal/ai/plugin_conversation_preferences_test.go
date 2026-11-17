package ai

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
)

func TestPluginConversationCreationFreezesPreferencesAndRejectsEscalation(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin"}
	b, err := store.Bind(t.Context(), owner, "document", "assistant", "fp", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err = svc.openPluginConversation(t.Context(), meta, owner, b.ID, "escalation", "", &pluginConversationPreferences{PermissionType: "full_access"}); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("unreviewed permission accepted: %v", err)
	}
	prefs := pluginConversationPreferences{PermissionType: "readonly"}
	c, view, err := svc.openPluginConversation(t.Context(), meta, owner, b.ID, "intent", "", &prefs)
	if err != nil || view.PermissionType != "readonly" {
		t.Fatalf("preference ignored: %+v %v", view, err)
	}
	if string(c.Creation) == "{}" {
		t.Fatal("creation intent not persisted")
	}
	if replay, _, err := svc.openPluginConversation(t.Context(), meta, owner, b.ID, "intent", "", &prefs); err != nil || replay.ThreadID != c.ThreadID {
		t.Fatalf("replay: %+v %v", replay, err)
	}
	if _, _, err = svc.openPluginConversation(t.Context(), meta, owner, b.ID, "intent", "", &pluginConversationPreferences{PermissionType: "approval_required"}); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("conflicting creation accepted: %v", err)
	}
	if replay, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "intent", ""); err != nil || replay.ThreadID != c.ThreadID {
		t.Fatalf("ordinary reopen: %+v %v", replay, err)
	}
}
