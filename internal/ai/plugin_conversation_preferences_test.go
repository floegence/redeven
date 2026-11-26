package ai

import (
	"encoding/json"
	"errors"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"os"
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

func TestPluginConversationDefaultsPersistWithoutCrossingOwnership(t *testing.T) {
	meta := testSendTurnMeta()
	home, _ := filepath.EvalSymlinks(t.TempDir())
	chosen := filepath.Join(home, "chosen")
	if err := os.Mkdir(chosen, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "flower.sqlite")
	store, err := pluginflower.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	const modelName = "gpt-6.2-sol"
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) {
		o.PluginFlower, o.AgentHomeDir = store, home
		o.Config.Providers[0].Models = append(o.Config.Providers[0].Models, config.AIProviderModel{ModelName: modelName})
	})
	defer svc.Close()
	svc.SetPluginFlowerHost(&pluginFlowerTestHost{})
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin"}
	binding, err := store.Bind(t.Context(), owner, "one", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[],"host_tools":["file_read"]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	binding, err = store.SetGrants(t.Context(), owner, binding.ID, binding.Revision, json.RawMessage(`{"host_tools":["file_read"]}`))
	if err != nil {
		t.Fatal(err)
	}
	other, err := store.Bind(t.Context(), owner, "two", "assistant", "fingerprint", binding.Profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	call := func(patch ConversationPreferencePatch) (pluginflower.ConversationPreferences, error) {
		raw, _ := json.Marshal(patch)
		value, err := svc.PluginFlowerClient(t.Context(), meta, owner, binding.ID, capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fingerprint", Effect: capability.EffectWrite}, PluginFlowerClientProtocol, "write", "preferences.patch", raw)
		var out pluginflower.ConversationPreferences
		if err == nil {
			err = json.Unmarshal(value, &out)
		}
		return out, err
	}
	revision := int64(0)
	model := "openai/" + modelName
	patch := ConversationPreferencePatch{ExpectedRevision: &revision, ModelID: &model, WorkingDir: &chosen, Reasoning: &ConversationReasoningPreference{ModelID: model, Selection: config.AIReasoningSelection{Level: config.AIReasoningLevelDefault}}}
	saved, err := call(patch)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Revision != 1 || saved.WorkingDir != chosen || saved.ModelID != model {
		t.Fatalf("saved: %+v", saved)
	}
	if _, err := call(patch); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("stale write: %v", err)
	}
	revision = saved.Revision
	bad := "missing/model"
	patch.ModelID = &bad
	if _, err := call(patch); err == nil {
		t.Fatal("invalid model accepted")
	}
	foreign := owner
	foreign.User = "someone-else"
	if _, err := store.ConversationPreferences(t.Context(), foreign, binding.ID); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("foreign read: %v", err)
	}
	isolated, err := store.ConversationPreferences(t.Context(), owner, other.ID)
	if err != nil || isolated.Revision != 0 {
		t.Fatalf("binding leaked: %+v %v", isolated, err)
	}
	ordinary, err := svc.GetConversationPreferences(t.Context(), meta)
	if err != nil || ordinary.Revision != 0 {
		t.Fatalf("ordinary defaults changed: %+v %v", ordinary, err)
	}
	c, view, err := svc.OpenPluginConversation(t.Context(), meta, owner, binding.ID, "saved", "")
	if err != nil || view.ProjectDir != chosen || view.ModelID != model {
		t.Fatalf("new defaults: %+v %v", view, err)
	}
	cleared := pluginConversationPreferences{WorkingDir: new("")}
	_, scratch, err := svc.openPluginConversation(t.Context(), meta, owner, binding.ID, "scratch", "", &cleared)
	if err != nil || scratch.WorkingDir == "" || scratch.ProjectDir != "" {
		t.Fatalf("explicit plugin clear restored remembered project: %+v %v", scratch, err)
	}
	if _, _, err := svc.openPluginConversation(t.Context(), meta, owner, binding.ID, "scratch", "", &pluginConversationPreferences{WorkingDir: &chosen}); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("plugin replay replaced cleared project choice: %v", err)
	}
	ordinaryModel := "openai/gpt-4o-mini"
	zero := int64(0)
	if _, err := svc.PatchConversationPreferences(t.Context(), meta, ConversationPreferencePatch{ExpectedRevision: &zero, ModelID: &ordinaryModel, WorkingDir: &chosen}); err != nil {
		t.Fatal(err)
	}
	_, isolatedView, err := svc.OpenPluginConversation(t.Context(), meta, owner, other.ID, "empty", "")
	if err != nil || isolatedView.ModelID == ordinaryModel || isolatedView.ProjectDir == chosen {
		t.Fatalf("ordinary defaults leaked into plugin: %+v %v", isolatedView, err)
	}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = pluginflower.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	read, err := store.ConversationPreferences(t.Context(), owner, binding.ID)
	if err != nil || read.Revision != saved.Revision || read.WorkingDir != chosen {
		t.Fatalf("restart: %+v %v", read, err)
	}
	if c.ThreadID == "" {
		t.Fatal("missing canonical conversation")
	}
}

func TestPluginPreferenceCanResumeFollowingDefault(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "bindings.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(opts *Options) { opts.PluginFlower = store })
	defer svc.Close()
	svc.SetPluginFlowerHost(&pluginFlowerTestHost{})
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "example"}
	binding, err := store.Bind(t.Context(), owner, "opponent", "assistant", "release", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	source := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "release", Effect: capability.EffectWrite}
	for _, patch := range []string{`{"expected_revision":0,"model_id":"openai/gpt-5-mini"}`, `{"expected_revision":1,"model_id":""}`} {
		if _, err := svc.PluginFlowerClient(t.Context(), meta, owner, binding.ID, source, PluginFlowerClientProtocol, "write", "preferences.patch", json.RawMessage(patch)); err != nil {
			t.Fatal(err)
		}
	}
	read, err := store.ConversationPreferences(t.Context(), owner, binding.ID)
	if err != nil || read.ModelID != "" || read.Revision != 2 {
		t.Fatalf("not following default: %+v %v", read, err)
	}
}
