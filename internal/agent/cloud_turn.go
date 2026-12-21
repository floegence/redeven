package agent

import (
	"context"
	"crypto/rand"
	"sync/atomic"
	"time"

	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/session"
)

// The registered control connection, current binding, local policy and login
// own continued access. Losing the browser only retires the data connection.
func (a *Agent) cloudTurnAllowedLocked(m *session.Meta) bool {
	if m == nil || m.CloudSession == nil || m.LocalAppSession || !a.controlRegistered || a.controlBusinessRejected || a.sessionStopping || a.cfg == nil || !m.CanRead || !session.AllowsProcessLaunch(m) {
		return false
	}
	if _, ok := a.cfg.SessionRuntimeID(m); !ok || m.CloudSession.Issuer != a.cfg.CloudOrigin || m.CloudSession.BindingPublicKey != a.cfg.CloudAssociation.PublicKeyB64u {
		return false
	}
	cap := a.cfg.PermissionPolicy.ResolveCap(m.UserPublicID, m.FloeApp)
	return cap.Read && cap.Write && cap.Execute
}

func (a *Agent) retainCloudTurn(request context.Context, channel string, lease *session.CloudSessionLease, serial uint64) *session.TurnExecutionGrant {
	a.mu.Lock()
	live := a.sessions[channel]
	if live == nil || live.meta.CloudSession != lease || a.controlRPCSerial != serial || a.runCtx == nil || !a.cloudTurnAllowedLocked(&live.meta) {
		a.mu.Unlock()
		return nil
	}
	m := live.meta
	m.PlatformAIGrant = ""
	expiry := time.UnixMilli(a.cfg.CloudAssociation.Binding.IdentityExpiresAtUnixMS)
	if limit := time.Now().Add(accessgate.DefaultResumeTTL); limit.Before(expiry) {
		expiry = limit
	}
	ctx, cancel := a.accessGate.RetainCloudTurn(a.runCtx, m.ChannelID, m.CloudSession, expiry)
	a.mu.Unlock()
	if ctx == nil {
		return nil
	}
	// Only the authenticated control peer can confirm the original member.
	// No user id, model grant or thread contents travel in the renewal.
	var deadline atomic.Int64
	task := rand.Text()
	check := func(parent context.Context) (time.Time, bool) {
		a.mu.Lock()
		rpc := a.controlRPC
		registered := serial == a.controlRPCSerial && a.cloudTurnAllowedLocked(&m)
		a.mu.Unlock()
		if !registered || ctx.Err() != nil {
			return time.Time{}, false
		}
		started := time.Now()
		call, finish := context.WithTimeout(parent, 4*time.Second)
		defer finish()
		raw, err := callControlRawJSON(call, a, rpc, controlRPCTypeTurnCheck, turnCheck{Channel: channel, Task: task})
		if err != nil {
			return time.Time{}, true
		}
		var decision turnDecision
		if decodeExactControlJSON(raw, &decision) != nil || decision.Task != task || decision.ValidSeconds <= 0 || decision.ValidSeconds > 30 {
			return time.Time{}, false
		}
		return started.Add(time.Duration(decision.ValidSeconds) * time.Second), true
	}
	until, ok := check(request)
	if !ok || !time.Now().Before(until) || ctx.Err() != nil || request.Err() != nil {
		cancel()
		return nil
	}
	deadline.Store(until.UnixNano())
	// Revocation cannot wait behind another RPC holding controlRPCCallMu.
	expiryTimer := time.AfterFunc(time.Until(until), cancel)
	go func() {
		defer cancel()
		defer expiryTimer.Stop()
		for {
			left := time.Until(until)
			if left <= 0 {
				return
			}
			timer := time.NewTimer(left / 2)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
			// Retry transport errors only inside the last confirmed validity window.
			for {
				if time.Until(until) <= 0 {
					return
				}
				call, stop := context.WithDeadline(ctx, until)
				fresh, allowed := check(call)
				stop()
				if !allowed || ctx.Err() != nil || !time.Now().Before(until) {
					return
				}
				if !fresh.IsZero() {
					if !fresh.After(time.Now()) || !expiryTimer.Stop() {
						return
					}
					until = fresh
					deadline.Store(until.UnixNano())
					expiryTimer.Reset(time.Until(until))
					break
				}
				delay := time.NewTimer(min(time.Second, time.Until(until)))
				select {
				case <-ctx.Done():
					delay.Stop()
					return
				case <-delay.C:
				}
			}
		}
	}()
	return &session.TurnExecutionGrant{Lifetime: ctx, Release: cancel, Current: func() bool {
		a.mu.Lock()
		defer a.mu.Unlock()
		if ctx.Err() != nil || time.Now().UnixNano() >= deadline.Load() || serial != a.controlRPCSerial || !a.cloudTurnAllowedLocked(&m) {
			cancel()
			return false
		}
		return true
	}}
}

const controlRPCTypeTurnCheck uint32 = 41008

type turnCheck struct {
	Channel string `json:"channel_id"`
	Task    string `json:"task_id"`
}
type turnDecision struct {
	Task         string `json:"task_id"`
	ValidSeconds int64  `json:"valid_seconds"`
}
