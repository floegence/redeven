package agent

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/auditlog"
	"github.com/floegence/redeven/internal/diagnostics"
	"github.com/floegence/redeven/internal/runtimeservice"
	"github.com/floegence/redeven/internal/session"
)

func sanitizeAuditError(err error) string {
	if err == nil {
		return ""
	}
	s := strings.TrimSpace(err.Error())
	s = strings.ReplaceAll(s, "\r", " ")
	s = strings.ReplaceAll(s, "\n", " ")
	if len(s) > 240 {
		s = s[:240] + "..."
	}
	return s
}

type localRPCRegistrar struct {
	*flowersec.SessionHandlers
	activation *session.LocalActivation
}

func (registrar localRPCRegistrar) HandleRequest(typeID uint32, handler flowersec.RPCHandler) error {
	return registrar.SessionHandlers.HandleRequest(typeID, func(ctx context.Context, payload json.RawMessage) (any, *flowersec.RPCError) {
		if !registrar.activation.Wait(ctx) {
			return nil, &flowersec.RPCError{Code: 503, Message: "local session unavailable"}
		}
		return handler(ctx, payload)
	})
}

// ServeLocalDirectSession serves an already-established direct (no tunnel) endpoint session.
//
// The session metadata MUST be treated as authoritative and is used to enforce permission caps.
type LocalDirectSessionOptions struct {
	TrustedManagement         bool
	TraceID                   string
	ConnectArtifactIssuedAtMs int64
	PluginCredentialHash      [sha256.Size]byte
	HasPluginCredential       bool
	AccessSessionID           string
	// Native bridge sessions keep their own product identity while the access
	// gate continues to enforce the authenticated owner's expiry and revocation.
	AccessGateSessionID  string
	OnSessionReady       func()
	OnPluginSessionReady func()
}

func (a *Agent) registerLocalDirectChannel(meta session.Meta, opts LocalDirectSessionOptions, cancel context.CancelFunc) func() {
	if a == nil || a.accessGate == nil {
		return func() {}
	}
	channelID := strings.TrimSpace(meta.ChannelID)
	if channelID == "" {
		return func() {}
	}

	accessID := opts.AccessGateSessionID
	if accessID == "" {
		accessID = opts.AccessSessionID
	}
	a.accessGate.RegisterChannelWithOptions(meta, accessgate.RegisterChannelOptions{
		Cancel:          cancel,
		Trusted:         opts.TrustedManagement,
		AccessSessionID: accessID,
	})
	return func() {
		a.accessGate.UnregisterChannel(channelID)
	}
}

func (a *Agent) ServeLocalDirectSession(ctx context.Context, sess flowersec.Session, meta *session.Meta, opts LocalDirectSessionOptions) (err error) {
	if a == nil {
		return errors.New("nil agent")
	}
	if ctx == nil {
		return errors.New("nil ctx")
	}
	if sess == nil {
		return errors.New("missing session")
	}
	if meta == nil {
		return errors.New("missing meta")
	}

	startedAt := time.Now()
	channelID := strings.TrimSpace(meta.ChannelID)
	if channelID == "" {
		return errors.New("missing channel_id")
	}

	connectedAtUnixMs := time.Now().UnixMilli()
	runtimeLease, err := a.admitRuntimeWorkload(runtimeservice.ManagedWorkload{Identity: "session:" + channelID, Kind: "session", Protected: true})
	if err != nil {
		return fmt.Errorf("runtime workload admission failed: %w", err)
	}

	// Register in the in-memory session list so the Env App can show it under Monitoring.
	//
	// Note: Unlike control-plane notified sessions, local direct sessions are initiated by the local UI.
	// They are still tracked for UX/auditing parity with Standard Mode.
	sessCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	a.mu.Lock()
	if a.sessionStopping {
		a.mu.Unlock()
		runtimeLease.Release()
		return errors.New("session admission is closed")
	}
	if _, ok := a.sessions[channelID]; ok {
		a.mu.Unlock()
		runtimeLease.Release()
		return errors.New("session already active")
	}
	metaCopy := *meta
	a.sessions[channelID] = &activeSession{
		cancel:            cancel,
		meta:              metaCopy,
		connectedAtUnixMs: connectedAtUnixMs,
		runtimeLease:      runtimeLease,
	}
	a.sessionWG.Add(1)
	a.mu.Unlock()
	defer a.sessionWG.Done()
	defer sess.Close()

	cleanupAccessGate := a.registerLocalDirectChannel(metaCopy, opts, cancel)

	defer cleanupAccessGate()
	if !a.accessGate.IsChannelUnlocked(channelID) {
		a.removeActiveSession(channelID)
		return errors.New("access session expired before channel activation")
	}
	if err := sessCtx.Err(); err != nil {
		a.removeActiveSession(channelID)
		return err
	}
	// HTTP handlers may run as soon as Flowersec establishes the carrier.
	// Publish product readiness only after identity and access are registered;
	// plugin admission is independent and must not block ordinary management.
	if opts.OnSessionReady != nil {
		opts.OnSessionReady()
	}
	generation, err := a.activatePluginSession(metaCopy, opts.PluginCredentialHash, opts.HasPluginCredential, opts.AccessSessionID)
	if err != nil {
		a.log.Warn("plugin session unavailable; host channel remains active", "channel_id", channelID, "error", err)
		err = nil
	}
	a.mu.Lock()
	if active := a.sessions[channelID]; active != nil {
		active.pluginGeneration = generation
	}
	a.mu.Unlock()
	defer func() {
		closedGeneration := a.removeActiveSession(channelID)
		a.startPluginSessionClose(channelID, closedGeneration)

		reason := "eof"
		if errors.Is(err, context.Canceled) {
			reason = "canceled"
		} else if err != nil {
			reason = "error"
		}
		a.log.Info("local direct session closed",
			"channel_id", channelID,
			"env_public_id", strings.TrimSpace(meta.EndpointID),
			"floe_app", strings.TrimSpace(meta.FloeApp),
			"code_space_id", strings.TrimSpace(meta.CodeSpaceID),
			"user_public_id", strings.TrimSpace(meta.UserPublicID),
			"user_email", strings.TrimSpace(meta.UserEmail),
			"reason", reason,
			"duration_ms", time.Since(startedAt).Milliseconds(),
		)

		if a.diag != nil {
			statusCode := 0
			if err != nil && !errors.Is(err, context.Canceled) {
				statusCode = 1
			}
			a.diag.Append(diagnostics.Event{
				Scope:      diagnostics.ScopeDirectSession,
				Kind:       "closed",
				TraceID:    strings.TrimSpace(opts.TraceID),
				DurationMs: time.Since(startedAt).Milliseconds(),
				StatusCode: statusCode,
				Message:    reason,
				Detail: map[string]any{
					"channel_id":          channelID,
					"floe_app":            strings.TrimSpace(meta.FloeApp),
					"code_space_id":       strings.TrimSpace(meta.CodeSpaceID),
					"reason":              reason,
					"session_duration_ms": time.Since(startedAt).Milliseconds(),
				},
			})
		}

		if a.audit != nil {
			status := "success"
			if err != nil && !errors.Is(err, context.Canceled) {
				status = "failure"
			}
			a.audit.Append(auditlog.Entry{
				Action:            "session_closed",
				Status:            status,
				Error:             sanitizeAuditError(err),
				ChannelID:         channelID,
				EnvPublicID:       strings.TrimSpace(meta.EndpointID),
				NamespacePublicID: strings.TrimSpace(meta.NamespacePublicID),
				UserPublicID:      strings.TrimSpace(meta.UserPublicID),
				UserEmail:         strings.TrimSpace(meta.UserEmail),
				FloeApp:           strings.TrimSpace(meta.FloeApp),
				SessionKind:       strings.TrimSpace(meta.SessionKind),
				CodeSpaceID:       strings.TrimSpace(meta.CodeSpaceID),
				CanRead:           meta.CanRead,
				CanWrite:          meta.CanWrite,
				CanExecute:        meta.CanExecute,
				CanAdmin:          meta.CanAdmin,
				Detail: map[string]any{
					"mode":        "direct",
					"duration_ms": time.Since(startedAt).Milliseconds(),
				},
			})
		}
	}()

	if err := sessCtx.Err(); err != nil {
		return err
	}
	if generation != 0 && opts.OnPluginSessionReady != nil {
		opts.OnPluginSessionReady()
	}

	if a.diag != nil {
		detail := map[string]any{
			"channel_id":    channelID,
			"floe_app":      strings.TrimSpace(meta.FloeApp),
			"code_space_id": strings.TrimSpace(meta.CodeSpaceID),
		}
		if opts.ConnectArtifactIssuedAtMs > 0 {
			detail["connect_artifact_age_ms"] = time.Now().UnixMilli() - opts.ConnectArtifactIssuedAtMs
		}
		a.diag.Append(diagnostics.Event{
			Scope:      diagnostics.ScopeDirectSession,
			Kind:       "opened",
			TraceID:    strings.TrimSpace(opts.TraceID),
			DurationMs: time.Since(startedAt).Milliseconds(),
			Message:    "local direct session opened",
			Detail:     detail,
		})
	}

	a.log.Info("local direct session opened",
		"channel_id", channelID,
		"env_public_id", strings.TrimSpace(meta.EndpointID),
		"floe_app", strings.TrimSpace(meta.FloeApp),
		"code_space_id", strings.TrimSpace(meta.CodeSpaceID),
		"user_public_id", strings.TrimSpace(meta.UserPublicID),
		"user_email", strings.TrimSpace(meta.UserEmail),
		"connected_at_unix_ms", connectedAtUnixMs,
	)

	if a.audit != nil {
		a.audit.Append(auditlog.Entry{
			Action:            "session_opened",
			Status:            "success",
			ChannelID:         channelID,
			EnvPublicID:       strings.TrimSpace(meta.EndpointID),
			NamespacePublicID: strings.TrimSpace(meta.NamespacePublicID),
			UserPublicID:      strings.TrimSpace(meta.UserPublicID),
			UserEmail:         strings.TrimSpace(meta.UserEmail),
			FloeApp:           strings.TrimSpace(meta.FloeApp),
			SessionKind:       strings.TrimSpace(meta.SessionKind),
			CodeSpaceID:       strings.TrimSpace(meta.CodeSpaceID),
			CanRead:           meta.CanRead,
			CanWrite:          meta.CanWrite,
			CanExecute:        meta.CanExecute,
			CanAdmin:          meta.CanAdmin,
			Detail: map[string]any{
				"mode": "direct",
			},
		})
	}

	if a.term != nil {
		detachTerminalSink := a.term.AttachSink(meta, sess.RPC(), a.accessGate)
		defer detachTerminalSink()
	}
	_, err = sess.WaitTermination(sessCtx)
	return err
}
