package accessgate

import (
	"context"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/session"
)

func TestCloudTerminalLogin(t *testing.T) {
	for _, reason := range []string{"logout", "policy", "expiry", "release"} {
		t.Run(reason, func(t *testing.T) {
			g := New(Options{Password: "secret"})
			link, closeLink := context.WithCancel(t.Context())
			defer closeLink()
			lease := &session.CloudSessionLease{Lifetime: link}
			meta := session.Meta{CloudSession: lease, ChannelID: "browser", EndpointID: "env", UserPublicID: "user", FloeApp: "com.floegence.redeven.agent", CodeSpaceID: "env-ui", SessionKind: "envapp_rpc"}
			g.RegisterChannel(meta)
			start := func(l *session.CloudSessionLease) (context.Context, context.CancelFunc) {
				return g.RetainCloudTerminal(t.Context(), meta.ChannelID, l, time.Now().Add(24*time.Hour))
			}
			denied := func(l *session.CloudSessionLease) {
				t.Helper()
				if ctx, release := start(l); ctx != nil {
					release()
					t.Fatal("retained without the exact unlocked live channel")
				}
			}
			denied(lease)
			login, err := g.UnlockChannel(meta.ChannelID, "secret")
			if err != nil {
				t.Fatal(err)
			}
			denied(&session.CloudSessionLease{Lifetime: link})
			if reason == "expiry" {
				g.mu.Lock()
				g.channels[meta.ChannelID].expiresAt = time.Now().Add(200 * time.Millisecond)
				g.mu.Unlock()
			}
			ctx, release := start(lease)
			if ctx == nil {
				t.Fatal("grant missing")
			}
			defer release()
			if deadline, ok := ctx.Deadline(); !ok || deadline.UnixMilli() > login.ResumeExpiresAtUnix {
				t.Fatal("grant outlives login")
			}
			closeLink()
			g.UnregisterChannel(meta.ChannelID)
			denied(lease)
			g.RevokeCloudTerminals("another-user")
			if ctx.Err() != nil {
				t.Fatal("client exit or another user's downgrade revoked login")
			}
			switch reason {
			case "logout":
				if _, ok := g.TakeAccessSessionByResumeToken(login.ResumeToken); !ok {
					t.Fatal("login not revoked")
				}
			case "policy":
				g.revokeOrdinaryLocked()
			case "release":
				release()
			}
			select {
			case <-ctx.Done():
			case <-time.After(2 * time.Second):
				t.Fatal("lost revocation")
			}
		})
	}
}
