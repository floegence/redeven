package ai

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

func TestPluginFlowerComputerAuthorizationStaysInTrustedParent(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	svc.SetPluginFlowerHost(&pluginFlowerTestHost{})
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin"}
	b, err := store.Bind(t.Context(), owner, "one", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[],"host_tools":["browser_navigate"]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "Main")
	if err != nil {
		t.Fatal(err)
	}
	other, err := store.Bind(t.Context(), owner, "two", "assistant", "fingerprint", b.Profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	foreign, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, other.ID, "main", "Other")
	if err != nil {
		t.Fatal(err)
	}
	in := PluginFlowerComputerRequest{PluginFlowerConfigurationScope: PluginFlowerConfigurationScope{Installation: owner.Installation, BindingID: b.ID, ConversationID: c.ID}, Operation: "access.set", Access: ComputerAccess{Origins: []string{"https://example.test"}}}
	readonly := *meta
	readonly.CanExecute = false
	if _, err := svc.ConfigurePluginFlowerComputer(t.Context(), &readonly, in); err == nil {
		t.Fatal("read-only parent granted access")
	}
	wrong := in
	wrong.ConversationID = foreign.ID
	if _, err := svc.ConfigurePluginFlowerComputer(t.Context(), meta, wrong); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("foreign conversation: %v", err)
	}
	if _, err := svc.ConfigurePluginFlowerComputer(t.Context(), meta, in); err != nil {
		t.Fatal(err)
	}
	source := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fingerprint", Effect: capability.EffectRead}
	raw, _ := json.Marshal(pluginThreadInput[pluginEmpty]{ThreadID: c.ThreadID})
	read := func() (json.RawMessage, error) {
		return svc.PluginFlowerClient(t.Context(), meta, owner, b.ID, source, PluginFlowerClientProtocol, "read", "computer.access", raw)
	}
	if _, err := read(); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("ungranted computer read: %v", err)
	}
	b, err = store.SetGrants(t.Context(), owner, b.ID, b.Revision, json.RawMessage(`{"host_tools":["browser_navigate"]}`))
	if err != nil {
		t.Fatal(err)
	}
	result, err := read()
	if err != nil {
		t.Fatal(err)
	}
	var access ComputerAccess
	if json.Unmarshal(result, &access) != nil || len(access.Origins) != 1 || access.Origins[0] != "https://example.test" {
		t.Fatalf("scoped access: %s", result)
	}
	source.Effect = capability.EffectWrite
	if _, err := svc.PluginFlowerClient(t.Context(), meta, owner, b.ID, source, PluginFlowerClientProtocol, "write", "computer.access.set", raw); !errors.Is(err, ErrPluginFlowerProtocol) {
		t.Fatalf("plugin granted itself access: %v", err)
	}
	if _, err := svc.ComputerAccess(t.Context(), meta, c.ThreadID); err == nil {
		t.Fatal("ordinary Flower read plugin computer authorization")
	}
}
