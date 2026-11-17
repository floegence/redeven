package ai

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
)

func TestPluginFlowerConfigurationRequiresOwnerAndReviewedArea(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-1"}
	binding, err := store.Bind(t.Context(), owner, "device", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[],"host_tools":["terminal_exec"]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	tools := []string{"terminal_exec"}
	patch := PluginFlowerConfigurationPatch{PluginFlowerConfigurationScope: PluginFlowerConfigurationScope{Installation: owner.Installation, BindingID: binding.ID}, Revision: binding.Revision, Area: "tools", HostTools: &tools}
	foreign := *meta
	foreign.UserPublicID = "another-user"
	if _, err := svc.UpdatePluginFlowerConfiguration(t.Context(), &foreign, patch); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("foreign settings: %v", err)
	}
	readOnly := *meta
	readOnly.CanExecute = false
	if _, err := svc.UpdatePluginFlowerConfiguration(t.Context(), &readOnly, patch); err == nil {
		t.Fatal("read-only session granted tools")
	}
	invalid := patch
	invalid.Area = "skills"
	if _, err := svc.UpdatePluginFlowerConfiguration(t.Context(), meta, invalid); !errors.Is(err, pluginflower.ErrInvalid) {
		t.Fatalf("wrong area: %v", err)
	}
	widened := []string{"terminal_exec", "file_apply_patch"}
	invalid = patch
	invalid.HostTools = &widened
	if _, err := svc.UpdatePluginFlowerConfiguration(t.Context(), meta, invalid); !errors.Is(err, pluginflower.ErrInvalid) {
		t.Fatalf("undeclared grant: %v", err)
	}
	result, err := svc.UpdatePluginFlowerConfiguration(t.Context(), meta, patch)
	if err != nil || result.Revision != binding.Revision+1 {
		t.Fatalf("reviewed grant: %+v %v", result, err)
	}
	if _, err := svc.UpdatePluginFlowerConfiguration(t.Context(), meta, patch); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("stale settings: %v", err)
	}
	current, err := store.Get(t.Context(), owner, binding.ID)
	if err != nil || string(current.Grants) != `{"host_tools":["terminal_exec"]}` {
		t.Fatalf("saved grant: %s %v", current.Grants, err)
	}
	if _, present := pluginFlowerClientOperations["configuration.update"]; present {
		t.Fatal("trusted configuration exposed to plugin transport")
	}
}

func TestPluginFlowerDefaultsAndConversationReviewRemainIndependent(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-defaults"}
	binding, err := store.Bind(t.Context(), owner, "project", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	initial, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, binding.ID, "first", "First")
	if err != nil {
		t.Fatal(err)
	}
	mode := "full_access"
	scope := PluginFlowerConfigurationScope{Installation: owner.Installation, BindingID: binding.ID}
	updated, err := svc.UpdatePluginFlowerConfiguration(t.Context(), meta, PluginFlowerConfigurationPatch{PluginFlowerConfigurationScope: scope, Revision: binding.Revision, Area: "permissions", PermissionType: &mode})
	if err != nil {
		t.Fatal(err)
	}
	next, view, err := svc.OpenPluginConversation(t.Context(), meta, owner, binding.ID, "second", "Second")
	if err != nil || view.PermissionType != "full_access" {
		t.Fatalf("new-thread default: %+v %v", view, err)
	}
	scope.ConversationID = initial.ID
	configuration, err := svc.GetPluginFlowerConfiguration(t.Context(), meta, scope)
	if err != nil {
		t.Fatal(err)
	}
	if configuration.Conversation.PermissionType != "approval_required" {
		t.Fatal("default changed an existing conversation")
	}
	stale := configuration.Conversation.SettingsRevision
	scoped, _, err := svc.pluginConversationContext(t.Context(), meta, owner, binding.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.SetThreadPermissionType(scoped, meta, initial.ThreadID, "readonly"); err != nil {
		t.Fatal(err)
	}
	patch := PluginFlowerConfigurationPatch{PluginFlowerConfigurationScope: scope, Revision: updated.Revision, ConversationRevision: &stale, Area: "permissions", PermissionType: &mode}
	if _, err := svc.UpdatePluginFlowerConfiguration(t.Context(), meta, patch); !errors.Is(err, pluginflower.ErrConflict) {
		t.Fatalf("stale conversation review applied: %v", err)
	}
	configuration, err = svc.GetPluginFlowerConfiguration(t.Context(), meta, scope)
	if err != nil {
		t.Fatal(err)
	}
	patch.ConversationRevision = &configuration.Conversation.SettingsRevision
	if _, err := svc.UpdatePluginFlowerConfiguration(t.Context(), meta, patch); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeletePluginConversation(t.Context(), meta, owner, binding.ID, initial.ID, initial.Revision); err != nil {
		t.Fatal(err)
	}
	scope.ConversationID = next.ID
	if _, err := svc.GetPluginFlowerConfiguration(t.Context(), meta, scope); err != nil {
		t.Fatalf("deleted first conversation broke binding settings: %v", err)
	}
}
