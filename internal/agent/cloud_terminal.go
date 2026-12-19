package agent

import (
	"time"

	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/session"
)

// The registered control connection, current binding, local policy and login
// own continued access. Losing the browser only retires the data connection.
func (a *Agent) cloudTerminalAllowedLocked(m *session.Meta) bool {
	if m == nil || m.CloudSession == nil || m.LocalAppSession || !a.controlRegistered || a.controlBusinessRejected || a.sessionStopping || a.cfg == nil || !m.CanRead || !session.AllowsProcessLaunch(m) {
		return false
	}
	if _, ok := a.cfg.SessionRuntimeID(m); !ok || m.CloudSession.Issuer != a.cfg.CloudOrigin || m.CloudSession.BindingPublicKey != a.cfg.CloudAssociation.PublicKeyB64u {
		return false
	}
	cap := a.cfg.PermissionPolicy.ResolveCap(m.UserPublicID, m.FloeApp)
	return cap.Read && cap.Write && cap.Execute
}

func (a *Agent) retainCloudTerminal(channel string, lease *session.CloudSessionLease, serial uint64) *session.CloudTerminalAccess {
	a.mu.Lock()
	defer a.mu.Unlock()
	live := a.sessions[channel]
	if live == nil || live.meta.CloudSession != lease || a.controlRPCSerial != serial || a.runCtx == nil || !a.cloudTerminalAllowedLocked(&live.meta) {
		return nil
	}
	m := live.meta
	m.PlatformAIGrant = ""
	expiry := time.UnixMilli(a.cfg.CloudAssociation.Binding.IdentityExpiresAtUnixMS)
	if limit := time.Now().Add(accessgate.DefaultResumeTTL); limit.Before(expiry) {
		expiry = limit
	}
	ctx, cancel := a.accessGate.RetainCloudTerminal(a.runCtx, m.ChannelID, m.CloudSession, expiry)
	if ctx == nil {
		return nil
	}
	return &session.CloudTerminalAccess{Lifetime: ctx, Release: cancel, Current: func() bool {
		a.mu.Lock()
		defer a.mu.Unlock()
		if ctx.Err() != nil || serial != a.controlRPCSerial || !a.cloudTerminalAllowedLocked(&m) {
			cancel()
			return false
		}
		return true
	}}
}
