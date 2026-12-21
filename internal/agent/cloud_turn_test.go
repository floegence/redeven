package agent

import (
	"context"
	"encoding/json"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/session"
)

func TestCloudTurnRequiresCurrentControl(t *testing.T) {
	for _, reason := range []string{"channel", "control", "binding", "closure", "shutdown", "downgrade", "release", "renewal", "blocked", "outage", "mismatch"} {
		t.Run(reason, func(t *testing.T) {
			cfg := cloudLinkRemoteConfig(t, "")
			a := &Agent{controlRPC: &turnAuthorityFixture{}, cfg: cfg, controlRegistered: true, controlRPCSerial: 1, accessGate: accessgate.New(accessgate.Options{}), runCtx: t.Context()}
			link, closeLink := context.WithCancel(t.Context())
			defer closeLink()
			lease := &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: cfg.CloudAssociation.PublicKeyB64u, Lifetime: link}
			m := session.Meta{CloudBinding: cloudBinding(cfg), CloudSession: lease, ChannelID: "channel", EndpointID: cfg.EnvironmentID, UserPublicID: "user", NamespacePublicID: cfg.CloudAssociation.NamespacePublicID, FloeApp: FloeAppRedevenAgent, CodeSpaceID: "env-ui", SessionKind: "envapp_rpc", CanRead: true, CanWrite: true, CanExecute: true}
			a.sessions = map[string]*activeSession{m.ChannelID: {meta: m}}
			a.accessGate.RegisterChannel(m)
			start := func() *session.TurnExecutionGrant { return a.retainCloudTurn(t.Context(), m.ChannelID, lease, 1) }
			if a.retainCloudTurn(t.Context(), m.ChannelID, lease, 2) != nil || a.retainCloudTurn(t.Context(), m.ChannelID, &session.CloudSessionLease{}, 1) != nil {
				t.Fatal("wrong channel or control owner")
			}
			fixture := a.controlRPC.(*turnAuthorityFixture)
			if reason == "renewal" || reason == "blocked" || reason == "outage" || reason == "mismatch" {
				fixture.ttl = 1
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
			case "blocked":
				a.controlRPCCallMu.Lock()
				defer a.controlRPCCallMu.Unlock()
				select {
				case <-grant.Lifetime.Done():
				case <-time.After(2 * time.Second):
					t.Fatal("blocked check outlived authority")
				}
			case "renewal", "outage", "mismatch":
				fixture.deny.Store(reason == "renewal")
				fixture.outage.Store(reason == "outage")
				fixture.mismatch.Store(reason == "mismatch")
				select {
				case <-grant.Lifetime.Done():
				case <-time.After(2 * time.Second):
					t.Fatal("member revocation missed")
				}
				if fixture.checks.Load() < 2 {
					t.Fatal("no renewal")
				}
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
				a.accessGate.RevokeCloudTurns(m.UserPublicID)
			case "release":
				grant.Release()
			}
			if grant.Lifetime.Err() == nil || grant.Current() {
				t.Fatal("old access survived revocation")
			}
		})
	}
}

type turnAuthorityFixture struct {
	checks           atomic.Int32
	deny             atomic.Bool
	outage, mismatch atomic.Bool
	ttl              int64
}

func (f *turnAuthorityFixture) Call(_ context.Context, id uint32, request, response any) error {
	q, ok := request.(turnCheck)
	if !ok || id != 41008 || q.Channel == "" || q.Task == "" {
		return errors.New("invalid request")
	}
	f.checks.Add(1)
	if f.outage.Load() {
		return errors.New("unavailable")
	}
	if f.mismatch.Load() {
		q.Task = "other-task"
	}
	ttl := f.ttl
	if ttl == 0 {
		ttl = 30
	}
	if f.deny.Load() {
		ttl = 0
	}
	raw, _ := json.Marshal(turnDecision{Task: q.Task, ValidSeconds: ttl})
	*response.(*json.RawMessage) = raw
	return nil
}
