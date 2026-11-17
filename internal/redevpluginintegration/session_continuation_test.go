package redevpluginintegration

import (
	"testing"

	"github.com/floegence/redeven/internal/session"
)

func TestPluginContinuationResolvesCurrentChannelAuthority(t *testing.T) {
	meta := &session.Meta{ChannelID: "channel", EndpointID: "environment", UserPublicID: "owner", CanRead: true, CanWrite: true, CanExecute: true}
	available := true
	adapter, err := newSessionAdapter(func(channel string) (*session.Meta, bool) {
		return meta, available && channel == meta.ChannelID
	}, testPermissionPolicy(t, "execute_read"))
	if err != nil {
		t.Fatal(err)
	}
	identity, err := adapter.resolver.ResolveSession(t.Context(), meta.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	current, err := adapter.resolver.ResolveCurrentMeta(t.Context(), identity)
	if err != nil || current == meta || current.CanWrite || !current.CanExecute {
		t.Fatalf("local policy must cap a fresh copy: %+v %v", current, err)
	}
	meta.CanExecute = false
	current, err = adapter.resolver.ResolveCurrentMeta(t.Context(), identity)
	if err != nil || current.CanExecute {
		t.Fatalf("execute revocation was not observed: %+v %v", current, err)
	}
	meta.UserPublicID = "replacement"
	if _, err := adapter.resolver.ResolveCurrentMeta(t.Context(), identity); err == nil {
		t.Fatal("channel replacement must reject original continuation")
	}
	meta.UserPublicID = "owner"
	available = false
	if _, err := adapter.resolver.ResolveCurrentMeta(t.Context(), identity); err == nil {
		t.Fatal("closed channel must not be recreated from cached identity")
	}
}
