package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"

	flowersec "github.com/floegence/flowersec/flowersec-go/v5"
	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/terminal"
)

type shutdownAdmissionSession struct{}

func (shutdownAdmissionSession) RPC() flowersec.RPCPeer { return nil }
func (shutdownAdmissionSession) UnreliableMessages() (flowersec.UnreliableMessageChannel, error) {
	return nil, io.EOF
}
func (shutdownAdmissionSession) OpenStream(context.Context, string, flowersec.StreamMetadata) (flowersec.ByteStream, error) {
	return nil, io.EOF
}
func (shutdownAdmissionSession) AcceptStream(context.Context) (flowersec.IncomingStream, error) {
	return flowersec.IncomingStream{}, io.EOF
}
func (shutdownAdmissionSession) Rekey(context.Context) error                          { return nil }
func (shutdownAdmissionSession) ProbeLiveness(context.Context) (time.Duration, error) { return 0, nil }
func (shutdownAdmissionSession) WaitTermination(context.Context) (flowersec.SessionTermination, error) {
	return flowersec.SessionTermination{}, nil
}
func (shutdownAdmissionSession) Close() error { return nil }

type recordingNotificationPeer struct {
	notifications chan uint32
}

func (peer *recordingNotificationPeer) Call(context.Context, uint32, any, any) error {
	return nil
}

func (peer *recordingNotificationPeer) Notify(_ context.Context, typeID uint32, _ any) error {
	peer.notifications <- typeID
	return nil
}

func (*recordingNotificationPeer) OnNotify(uint32, func(context.Context, json.RawMessage)) func() {
	return func() {}
}

type acceptedNotificationSession struct {
	peer    flowersec.RPCPeer
	started chan struct{}
	release chan struct{}
}

func (sess *acceptedNotificationSession) RPC() flowersec.RPCPeer { return sess.peer }
func (*acceptedNotificationSession) UnreliableMessages() (flowersec.UnreliableMessageChannel, error) {
	return nil, io.EOF
}
func (*acceptedNotificationSession) OpenStream(context.Context, string, flowersec.StreamMetadata) (flowersec.ByteStream, error) {
	return nil, io.EOF
}
func (*acceptedNotificationSession) AcceptStream(context.Context) (flowersec.IncomingStream, error) {
	return flowersec.IncomingStream{}, io.EOF
}
func (*acceptedNotificationSession) Rekey(context.Context) error { return nil }
func (*acceptedNotificationSession) ProbeLiveness(context.Context) (time.Duration, error) {
	return 0, nil
}
func (sess *acceptedNotificationSession) WaitTermination(ctx context.Context) (flowersec.SessionTermination, error) {
	close(sess.started)
	select {
	case <-sess.release:
		return flowersec.SessionTermination{}, nil
	case <-ctx.Done():
		return flowersec.SessionTermination{}, ctx.Err()
	}
}
func (*acceptedNotificationSession) Close() error { return nil }

type failedPluginSessionLifecycle struct {
	recordingPluginSessionLifecycle
}

func (*failedPluginSessionLifecycle) BindPluginSessionGeneration(context.Context, *session.Meta, string, string) error {
	return errors.New("plugin storage unavailable")
}

func TestLocalDirectSessionSurvivesPluginBindingFailure(t *testing.T) {
	manager := terminal.NewManager("/bin/sh", t.TempDir(), t.TempDir(), slog.New(slog.NewTextHandler(io.Discard, nil)))
	t.Cleanup(manager.Cleanup)
	peer := &recordingNotificationPeer{notifications: make(chan uint32, 4)}
	sess := &acceptedNotificationSession{peer: peer, started: make(chan struct{}), release: make(chan struct{})}
	a := &Agent{log: slog.New(slog.NewTextHandler(io.Discard, nil)), accessGate: accessgate.New(accessgate.Options{}), term: manager, sessions: make(map[string]*activeSession), pluginSessions: newAuthenticatedPluginSessionRegistry(), pluginSessionLifecycle: &failedPluginSessionLifecycle{}}
	meta := &session.Meta{ChannelID: "plugin-failed-host-live", CanRead: true, CanWrite: true, CanExecute: true, FloeApp: FloeAppRedevenAgent, SessionKind: "envapp_rpc"}
	done := make(chan error, 1)
	ready := make(chan struct{}, 1)
	hostReady := make(chan bool, 1)
	go func() {
		done <- a.ServeLocalDirectSession(t.Context(), sess, meta, LocalDirectSessionOptions{
			AccessSessionID: "direct:plugin-failed-host-live",
			OnSessionReady: func() {
				a.mu.Lock()
				active := a.sessions[meta.ChannelID]
				a.mu.Unlock()
				hostReady <- active != nil && active.meta.ChannelID == meta.ChannelID && a.accessGate.IsChannelUnlocked(meta.ChannelID)
			},
			OnPluginSessionReady: func() { ready <- struct{}{} },
		})
	}()
	select {
	case <-sess.started:
	case err := <-done:
		t.Fatalf("plugin failure closed host session: %v", err)
	case <-time.After(time.Second):
		t.Fatal("host session did not start")
	}
	defer func() {
		close(sess.release)
		select {
		case err := <-done:
			if err != nil {
				t.Errorf("host session shutdown: %v", err)
			}
		case <-time.After(time.Second):
			t.Error("host session did not finish")
		}
	}()
	select {
	case registered := <-hostReady:
		if !registered {
			t.Fatal("host readiness preceded identity or access registration")
		}
	default:
		t.Fatal("plugin failure withheld ordinary host readiness")
	}
	select {
	case <-ready:
		t.Fatal("failed plugin binding advertised readiness")
	default:
	}
	if _, release, ok := a.AcquirePluginSession(meta.ChannelID); ok {
		release()
		t.Fatal("failed plugin binding granted authority")
	}
	if _, err := manager.CreateSession("host-survives-plugin", ""); err != nil {
		t.Fatal(err)
	}
	select {
	case id := <-peer.notifications:
		if id != terminal.TypeID_TERMINAL_SESSIONS_CHANGED {
			t.Fatalf("unexpected event %d", id)
		}
	case <-time.After(time.Second):
		t.Fatal("ordinary terminal notification failed")
	}
}

type blockingPluginSessionLifecycle struct {
	started chan struct{}
	release chan struct{}
}

func (*blockingPluginSessionLifecycle) BindPluginSessionGeneration(context.Context, *session.Meta, string, string) error {
	return nil
}

func (lifecycle *blockingPluginSessionLifecycle) RecordPluginSessionTerminalIntent(ctx context.Context, _ *session.Meta, _, _ string) error {
	select {
	case lifecycle.started <- struct{}{}:
	default:
	}
	select {
	case <-lifecycle.release:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (*blockingPluginSessionLifecycle) MaintainTerminalPluginSession(context.Context, *session.Meta, string, string) error {
	return nil
}

func TestRegisterLocalDirectChannelStartsUnlockedWhenAccessAlreadyAuthorized(t *testing.T) {
	gate := accessgate.New(accessgate.Options{Password: "secret"})
	a := &Agent{accessGate: gate}

	meta := session.Meta{
		ChannelID:    "ch-local",
		EndpointID:   "env_local",
		FloeApp:      FloeAppRedevenAgent,
		CodeSpaceID:  "env-ui",
		SessionKind:  "envapp_rpc",
		UserPublicID: "user_local",
	}

	local, err := gate.MintLocalSession("secret")
	if err != nil {
		t.Fatal(err)
	}
	cleanup := a.registerLocalDirectChannel(meta, LocalDirectSessionOptions{
		AccessSessionID:     "native:isolated-product-identity",
		AccessGateSessionID: local.AccessSessionID,
	}, nil)
	defer cleanup()

	if !gate.IsChannelUnlocked(meta.ChannelID) {
		t.Fatalf("channel %q should start unlocked", meta.ChannelID)
	}

	cleanup()
	if gate.IsChannelUnlocked(meta.ChannelID) {
		t.Fatalf("channel %q should be removed after cleanup", meta.ChannelID)
	}
}

func TestServeRedevenAgentSessionRequiresPreConnectPlan(t *testing.T) {
	a := &Agent{}
	err := a.serveRedevenAgentSession(
		context.Background(),
		shutdownAdmissionSession{},
		&session.Meta{ChannelID: "ch-remote", FloeApp: FloeAppRedevenAgent},
		nil,
	)
	if err == nil || err.Error() != "missing pre-connect remote session plan" {
		t.Fatalf("serveRedevenAgentSession() error = %v, want missing pre-connect plan rejection", err)
	}
}

func TestServeLocalDirectAcceptorSessionAttachesAndDetachesTerminalNotificationSink(t *testing.T) {
	manager := terminal.NewManager("/bin/sh", t.TempDir(), t.TempDir(), slog.New(slog.NewTextHandler(io.Discard, nil)))
	t.Cleanup(manager.Cleanup)
	peer := &recordingNotificationPeer{notifications: make(chan uint32, 4)}
	sess := &acceptedNotificationSession{
		peer:    peer,
		started: make(chan struct{}),
		release: make(chan struct{}),
	}
	a := &Agent{
		log:                    slog.New(slog.NewTextHandler(io.Discard, nil)),
		accessGate:             accessgate.New(accessgate.Options{}),
		term:                   manager,
		sessions:               make(map[string]*activeSession),
		pluginSessions:         newAuthenticatedPluginSessionRegistry(),
		pluginSessionLifecycle: &recordingPluginSessionLifecycle{},
	}
	meta := &session.Meta{
		ChannelID:   "ch-acceptor-notifications",
		CanRead:     true,
		CanWrite:    true,
		CanExecute:  true,
		FloeApp:     FloeAppRedevenAgent,
		SessionKind: "envapp_rpc",
	}

	done := make(chan error, 1)
	pluginReady := make(chan struct{})
	go func() {
		done <- a.ServeLocalDirectSession(context.Background(), sess, meta, LocalDirectSessionOptions{
			AccessSessionID:      "direct:ch-acceptor-notifications",
			OnPluginSessionReady: func() { close(pluginReady) },
		})
	}()
	select {
	case <-pluginReady:
	case <-time.After(time.Second):
		t.Fatal("accepted session did not report plugin readiness")
	}
	select {
	case <-sess.started:
	case <-time.After(time.Second):
		t.Fatal("accepted session did not begin waiting for termination")
	}

	if _, err := manager.CreateSession("accepted-notification", ""); err != nil {
		t.Fatalf("CreateSession() error = %v", err)
	}
	select {
	case typeID := <-peer.notifications:
		if typeID != terminal.TypeID_TERMINAL_SESSIONS_CHANGED {
			t.Fatalf("notification type ID = %d, want %d", typeID, terminal.TypeID_TERMINAL_SESSIONS_CHANGED)
		}
	case <-time.After(time.Second):
		t.Fatal("accepted session RPC peer did not receive terminal notification")
	}

	close(sess.release)
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("ServeLocalDirectSession() error = %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("accepted session did not stop")
	}

	if _, err := manager.CreateSession("after-detach", ""); err != nil {
		t.Fatalf("CreateSession(after detach) error = %v", err)
	}
	select {
	case typeID := <-peer.notifications:
		t.Fatalf("detached RPC peer received notification type ID %d", typeID)
	case <-time.After(100 * time.Millisecond):
	}
}

func TestServeLocalDirectSessionDrainDoesNotWaitForPluginPersistence(t *testing.T) {
	sess := &acceptedNotificationSession{
		peer:    &recordingNotificationPeer{notifications: make(chan uint32, 1)},
		started: make(chan struct{}),
		release: make(chan struct{}),
	}
	lifecycle := &blockingPluginSessionLifecycle{
		started: make(chan struct{}, 1),
		release: make(chan struct{}),
	}
	a := &Agent{
		log:                    slog.New(slog.NewTextHandler(io.Discard, nil)),
		sessions:               make(map[string]*activeSession),
		pluginSessions:         newAuthenticatedPluginSessionRegistry(),
		pluginSessionLifecycle: lifecycle,
	}
	done := make(chan error, 1)
	go func() {
		done <- a.ServeLocalDirectSession(context.Background(), sess, &session.Meta{
			ChannelID:   "ch-shutdown-drain",
			FloeApp:     FloeAppRedevenAgent,
			SessionKind: "envapp_rpc",
		}, LocalDirectSessionOptions{})
	}()
	select {
	case <-sess.started:
	case <-time.After(time.Second):
		t.Fatal("local direct session did not start")
	}
	close(sess.release)
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("ServeLocalDirectSession() error = %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("session drain waited for plugin persistence")
	}
	select {
	case <-lifecycle.started:
	case <-time.After(time.Second):
		t.Fatal("plugin persistence did not continue asynchronously")
	}
	close(lifecycle.release)
	if !a.waitForPluginSessionCloses(time.Second) {
		t.Fatal("plugin persistence did not finish after release")
	}
}

func TestServeLocalDirectSessionRejectsAdmissionAfterShutdown(t *testing.T) {
	a := &Agent{
		sessions:       make(map[string]*activeSession),
		pluginSessions: newAuthenticatedPluginSessionRegistry(),
	}
	a.beginSessionShutdown()
	err := a.ServeLocalDirectSession(context.Background(), shutdownAdmissionSession{}, &session.Meta{
		ChannelID: "ch-local-shutdown",
	}, LocalDirectSessionOptions{})
	if err == nil || err.Error() != "session admission is closed" {
		t.Fatalf("ServeLocalDirectSession() error = %v, want shutdown admission rejection", err)
	}
	if !a.waitForSessions(50 * time.Millisecond) {
		t.Fatal("rejected local direct session changed the session wait group")
	}
}

type registrationPluginLifecycle struct {
	recordingPluginSessionLifecycle
	onBind func()
}

func (l *registrationPluginLifecycle) BindPluginSessionGeneration(context.Context, *session.Meta, string, string) error {
	l.onBind()
	return nil
}

func TestLocalDirectAdmissionRejectsUnauthorizedOrCancelledBeforeReady(t *testing.T) {
	for _, scenario := range []string{"missing-login", "revoked-login", "cancelled-before-registration", "revoked-during-plugin-binding"} {
		t.Run(scenario, func(t *testing.T) {
			gate := accessgate.New(accessgate.Options{Password: "secret"})
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			var logs bytes.Buffer
			binds, ready := 0, false
			var loginToken string
			opts := LocalDirectSessionOptions{OnPluginSessionReady: func() { ready = true }}
			if scenario != "missing-login" {
				login, err := gate.MintLocalSession("secret")
				if err != nil {
					t.Fatal(err)
				}
				opts.AccessSessionID = login.AccessSessionID
				loginToken = login.SessionToken
				if scenario == "revoked-login" {
					gate.RevokeLocalSession(login.SessionToken)
				}
			}
			if scenario == "cancelled-before-registration" {
				cancel()
			}
			a := &Agent{
				log:                    slog.New(slog.NewTextHandler(&logs, nil)),
				accessGate:             gate,
				sessions:               make(map[string]*activeSession),
				pluginSessions:         newAuthenticatedPluginSessionRegistry(),
				pluginSessionLifecycle: &registrationPluginLifecycle{onBind: func() { binds++; gate.RevokeLocalSession(loginToken) }},
			}
			err := a.ServeLocalDirectSession(ctx, shutdownAdmissionSession{}, &session.Meta{ChannelID: "browser"}, opts)
			if err == nil || ready || strings.Contains(logs.String(), "local direct session opened") {
				t.Fatalf("rejected channel published readiness: error=%v ready=%v logs=%s", err, ready, logs.String())
			}
			expectedBinds := 0
			if scenario == "revoked-during-plugin-binding" {
				expectedBinds = 1
			}
			if binds != expectedBinds || len(a.sessions) != 0 || gate.IsChannelUnlocked("browser") {
				t.Fatal("rejected channel retained session state or activated plugins before authorization")
			}
		})
	}
}
