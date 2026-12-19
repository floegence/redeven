package agent

import (
	"context"
	"testing"

	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/session"
)

func TestCloudTerminalRequiresCurrentControl(t *testing.T) {
	for _, reason := range []string{"channel", "control", "binding", "closure", "shutdown", "downgrade", "release"} {
		t.Run(reason, func(t *testing.T) {
			cfg := cloudLinkRemoteConfig(t, "")
			a := &Agent{cfg: cfg, controlRegistered: true, controlRPCSerial: 1, accessGate: accessgate.New(accessgate.Options{}), runCtx: t.Context()}
			link, closeLink := context.WithCancel(t.Context())
			defer closeLink()
			lease := &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: cfg.CloudAssociation.PublicKeyB64u, Lifetime: link}
			m := session.Meta{CloudBinding: cloudBinding(cfg), CloudSession: lease, ChannelID: "channel", EndpointID: cfg.EnvironmentID, UserPublicID: "user", NamespacePublicID: cfg.CloudAssociation.NamespacePublicID, FloeApp: FloeAppRedevenAgent, CodeSpaceID: "env-ui", SessionKind: "envapp_rpc", CanRead: true, CanWrite: true, CanExecute: true}
			a.sessions = map[string]*activeSession{m.ChannelID: {meta: m}}
			a.accessGate.RegisterChannel(m)
			start := func() *session.CloudTerminalAccess { return a.retainCloudTerminal(m.ChannelID, lease, 1) }
			if a.retainCloudTerminal(m.ChannelID, lease, 2) != nil || a.retainCloudTerminal(m.ChannelID, &session.CloudSessionLease{}, 1) != nil {
				t.Fatal("wrong channel or control owner")
			}
			grant := start()
			if grant == nil || !grant.Current() {
				t.Fatal("no live authority")
			}
			defer grant.Release()
			closeLink()
			delete(a.sessions, m.ChannelID)
			a.accessGate.UnregisterChannel(m.ChannelID)
			if !grant.Current() || start() != nil {
				t.Fatal("client exit changed existing grant or permitted a new grant")
			}
			switch reason {
			case "channel":
				return
			case "control":
				a.clearCurrentControlRPC(1)
			case "binding":
				a.setRemoteConfigLocked(nil)
			case "closure":
				a.closeCloudSessions("another", m.CloudBinding.Generation)
				a.closeCloudSessions(m.CloudBinding.PublicID, m.CloudBinding.Generation-1)
				if !grant.Current() {
					t.Fatal("unrelated closure revoked task")
				}
				a.closeCloudSessions(m.CloudBinding.PublicID, m.CloudBinding.Generation)
			case "shutdown":
				a.beginSessionShutdown()
			case "downgrade":
				a.accessGate.RevokeCloudTerminals(m.UserPublicID)
			case "release":
				grant.Release()
			}
			if grant.Lifetime.Err() == nil || grant.Current() {
				t.Fatal("old access survived revocation")
			}
		})
	}
}
