package gatewaymembership

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
	gp "github.com/floegence/redeven/internal/runtimegateway/protocol"
)

// RuntimeConnection uses the SDK controller for all reconnection. Configuration
// callbacks are bound to one locally approved member; a Gateway change creates
// a new owner only after the old owner has been closed.
type RuntimeConnection struct {
	terminal   atomic.Pointer[flowersec.ConnectionSnapshot]
	controller *flowersec.ConnectionController
	source     *runtimeSource
}

// RuntimeApplication carries the public HTTP and Flowersec boundaries together.
// The SDK owns the TLS server, including upgraded connection shutdown.
type RuntimeApplication struct {
	Handler           http.Handler
	WebSocketHandler  http.Handler
	WebCarrierOrigin  func(string) string
	BindDirectRequest func(context.Context, *http.Request) (context.Context, func(), error)
	// RequestClientCertificate collects proof for an explicitly registered Web
	// connector. Application admission must verify its pinned public key.
	// Existing clients without a certificate keep their ordinary public path.
	RequestClientCertificate bool
}

type runtimeSource struct {
	mu                  sync.Mutex
	current             func() *RuntimeConfig
	persist             func(*RuntimeConfig) error
	memberID            string
	attemptedEndpointID string
	failedEndpoints     map[string]bool
}

func (s *runtimeSource) Acquire(ctx context.Context) (flowersec.ArtifactLease, *flowersec.ArtifactSourceError) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.current().Clone()
	if r == nil || r.AttachmentID != s.memberID {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(ErrDenied)
	}
	if r.Leaving {
		if err := r.Leave(ctx); err != nil {
			return flowersec.ArtifactLease{}, memberSourceError(err)
		}
		if err := s.persist(nil); err != nil {
			return flowersec.ArtifactLease{}, memberSourceError(err)
		}
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(ErrDenied)
	}
	if r.PendingJoin != nil || r.PendingEndpointUpdate != nil {
		if err := r.Enroll(ctx, s.persist); err != nil {
			return flowersec.ArtifactLease{}, memberSourceError(err)
		}
	}
	if r.retiredSpend {
		r.retiredSpend = false
		if err := s.persist(r); err != nil {
			return flowersec.ArtifactLease{}, memberSourceError(err)
		}
	}
	if r.Spends.LastCheckUnixMS > time.Now().UnixMilli() {
		failure, err := flowersec.NewRetryAfterArtifactSourceError(ErrDenied, r.Spends.LastCheckUnixMS)
		if err != nil {
			return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(err)
		}
		return flowersec.ArtifactLease{}, failure
	}
	if runtimeServiceNeedsRotation(r) {
		if err := r.Rotate(ctx, s.persist); err != nil {
			return flowersec.ArtifactLease{}, memberSourceError(err)
		}
	}
	var offer ConnectionOffer
	if s.failedEndpoints == nil {
		s.failedEndpoints = make(map[string]bool)
	}
	if s.attemptedEndpointID != "" {
		s.failedEndpoints[s.attemptedEndpointID] = true
	}
	endpoints := r.orderedEndpoints()
	r.GatewayEndpoints = nil
	for _, endpoint := range endpoints {
		if !s.failedEndpoints[endpoint.EndpointID] {
			r.GatewayEndpoints = append(r.GatewayEndpoints, endpoint)
		}
	}
	if len(r.GatewayEndpoints) == 0 {
		s.failedEndpoints = make(map[string]bool)
		r.GatewayEndpoints = endpoints
	}
	if err := r.Request(ctx, "/v6/attachment/connect", gp.MemberConnectRequest{ProtocolVersion: gp.Version}, &offer, true); err != nil {
		return flowersec.ArtifactLease{}, memberSourceError(err)
	}
	s.attemptedEndpointID = r.LastEndpointID
	if offer.ProtocolVersion != gp.Version || offer.AttachmentID != r.AttachmentID || offer.AttachmentVersion != r.AttachmentVersion || offer.ChannelID == "" || offer.Generation == 0 {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(ErrInvalidProof)
	}
	artifact, err := flowersec.ParseArtifact(offer.Artifact)
	if err != nil {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(err)
	}
	lease, err := flowersec.NewArtifactLease(artifact, func(context.Context) error {
		s.mu.Lock()
		defer s.mu.Unlock()
		next := s.current().Clone()
		if next == nil || next.AttachmentID != r.AttachmentID || next.AttachmentVersion != r.AttachmentVersion {
			return ErrDenied
		}
		spends, err := next.Spends.WithSpend(artifact.LookupKey(), offer.ExpiresAtUnixMS, time.Now())
		if err != nil {
			return err
		}
		next.Spends = spends
		return s.persist(next)
	})
	if err != nil {
		return flowersec.ArtifactLease{}, flowersec.NewTerminalArtifactSourceError(err)
	}
	return lease, nil
}

func (s *runtimeSource) connected() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	current := s.current()
	if current == nil || current.AttachmentID != s.memberID {
		return ErrDenied
	}
	endpointID := s.attemptedEndpointID
	s.failedEndpoints = nil
	if endpointID == "" || current.LastEndpointID == endpointID {
		return nil
	}
	next := current.Clone()
	next.LastEndpointID = endpointID
	return s.persist(next)
}

func memberSourceError(err error) *flowersec.ArtifactSourceError {
	if errors.Is(err, ErrDenied) || errors.Is(err, ErrInvalidProof) || errors.Is(err, ErrState) {
		return flowersec.NewTerminalArtifactSourceError(err)
	}
	return flowersec.NewRetryableArtifactSourceError(err)
}

// Credential renewal is independent of session lifetime. It changes credentials
// for future requests without interrupting existing LAN or Cloud data streams.
func (s *runtimeSource) renew(ctx context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.current().Clone()
	if r == nil || r.AttachmentID != s.memberID {
		return ErrDenied
	}
	if r.PendingJoin != nil || r.PendingEndpointUpdate != nil || r.Leaving {
		return nil
	}
	if runtimeServiceNeedsRotation(r) {
		return r.Rotate(ctx, s.persist)
	}
	return nil
}

func runtimeServiceNeedsRotation(r *RuntimeConfig) bool {
	if r.PendingRotation != nil || time.Until(time.UnixMilli(r.ClientExpiresAtUnixMS)) < 30*24*time.Hour || time.Until(time.UnixMilli(r.Service.ExpiresAtUnixMS)) < 30*24*time.Hour {
		return true
	}
	block, _ := pem.Decode([]byte(r.Service.CertificatePEM))
	if block == nil {
		return true
	}
	certificate, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return true
	}
	origin, err := url.Parse(r.Service.Origin)
	return err != nil || certificate.VerifyHostname(strings.Repeat("0", 48)+"."+origin.Hostname()) != nil
}

func NewRuntimeConnection(current func() *RuntimeConfig, persist func(*RuntimeConfig) error) (*RuntimeConnection, error) {
	if current == nil || persist == nil {
		return nil, ErrState
	}
	r := current()
	if r == nil {
		return nil, ErrState
	}
	trust, err := r.TLSConfig(false)
	if err != nil {
		return nil, err
	}
	source := &runtimeSource{current: current, persist: persist, memberID: r.AttachmentID}
	endpoints := r.orderedEndpoints()
	if len(endpoints) == 0 {
		return nil, ErrState
	}
	controller, err := flowersec.NewConnectionController(source, flowersec.ConnectionControllerOptions{Connector: flowersec.ConnectorOptions{TrustRoots: trust.RootCAs}})
	if err != nil {
		return nil, err
	}
	return &RuntimeConnection{controller: controller, source: source}, nil
}

func (r *RuntimeConnection) Snapshot() flowersec.ConnectionSnapshot {
	if failed := r.terminal.Load(); failed != nil {
		return *failed
	}
	return r.controller.Snapshot()
}
func (r *RuntimeConnection) RetryNow() bool { return r.controller.RetryNow() }

func (r *RuntimeConfig) memberDirectEndpoint(now time.Time) (string, error) {
	if r == nil || r.Delegation.AttachmentID != r.AttachmentID || r.Delegation.GatewayID != r.GatewayID || r.Delegation.RuntimePublicID != r.RuntimePublicID {
		return "", ErrInvalidProof
	}
	if err := VerifyMemberService(r.Service, r.Delegation, now); err != nil {
		return "", err
	}
	return "wss://" + strings.TrimPrefix(r.Service.Origin, "https://") + flowersec.WebSocketDirectPath, nil
}

// Run serves only the original public application chain supplied by Local UI.
// The callback must not be the trusted Desktop/private management handler.
func (r *RuntimeConnection) Run(ctx context.Context, application func(string) RuntimeApplication) error {
	if application == nil {
		return ErrState
	}
	ctx, cancel := context.WithCancel(ctx)
	var workers sync.WaitGroup
	defer func() { cancel(); workers.Wait() }()
	workers.Add(1)
	go func() {
		defer workers.Done()
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				// The connection controller diagnoses authorization on its next
				// connection attempt; a transient renewal failure is not a lease.
				_ = r.source.renew(ctx)
			}
		}
	}()
	r.controller.Start(ctx)
	defer func() {
		closeCtx, closeCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer closeCancel()
		_ = r.controller.Close(closeCtx)
	}()
	var served flowersec.Session
	var sessionCancel context.CancelFunc
	defer func() {
		if sessionCancel != nil {
			sessionCancel()
		}
	}()
	snapshot := r.controller.Snapshot()
	for {
		if current := r.controller.CurrentSession(); current != served {
			if sessionCancel != nil {
				sessionCancel()
			}
			served = current
			if current != nil {
				if err := r.source.connected(); err != nil {
					return err
				}
				sessionCtx, cancelSession := context.WithCancel(ctx)
				sessionCancel = cancelSession
				workers.Add(1)
				go func() { defer workers.Done(); defer cancelSession(); _ = r.serve(sessionCtx, current, application) }()
			}
		}
		if snapshot.State == flowersec.ConnectionClosed || snapshot.State == flowersec.ConnectionFailed {
			if snapshot.State == flowersec.ConnectionFailed {
				// Controller.Close changes the snapshot to closed. Keep the final
				// failure visible until the owner explicitly starts a new attempt.
				failed := snapshot
				r.terminal.Store(&failed)
			}
			if snapshot.Failure != nil {
				return errors.Join(ErrDenied, snapshot.Failure.Error)
			}
			return ErrDenied
		}
		var err error
		snapshot, err = r.controller.WaitForSnapshotChange(ctx, snapshot)
		if err != nil {
			return err
		}
	}
}

func (r *RuntimeConnection) serve(ctx context.Context, session flowersec.Session, application func(string) RuntimeApplication) error {
	handlers, err := flowersec.NewStreamHandlers(flowersec.StreamHandlerOptions{MaxConcurrentStreams: gp.MaxAttachmentConnections})
	if err != nil {
		return err
	}
	if err := handlers.HandleStream(gp.MemberConnectionStream, func(ctx context.Context, incoming flowersec.IncomingStream) error {
		if len(incoming.Metadata.Values()) != 0 {
			return ErrDenied
		}
		config := r.source.current()
		if config == nil || config.AttachmentID != r.source.memberID {
			return ErrDenied
		}
		endpoint, err := config.memberDirectEndpoint(time.Now())
		if err != nil {
			return err
		}
		pair, err := tls.X509KeyPair([]byte(config.Service.CertificatePEM), []byte(config.ServicePrivateKeyPEM))
		if err != nil {
			return err
		}
		listener, err := flowersec.NewByteStreamListener(ctx, incoming.Stream)
		if err != nil {
			return err
		}
		defer listener.Close()
		app := application(config.Service.Origin)
		clientAuth := tls.NoClientCert
		if app.RequestClientCertificate {
			clientAuth = tls.RequestClientCert
		}
		serverTLS := &tls.Config{Certificates: []tls.Certificate{pair}, MinVersion: tls.VersionTLS13, NextProtos: []string{"http/1.1"}, ClientAuth: clientAuth}
		var webIngress atomic.Pointer[string]
		if app.WebCarrierOrigin != nil {
			serverTLS.GetCertificate = func(hello *tls.ClientHelloInfo) (*tls.Certificate, error) {
				if !strings.HasPrefix(hello.ServerName, "web-") {
					return &pair, nil
				}
				origin := app.WebCarrierOrigin(hello.ServerName)
				cert, err := webCarrierCertificate(pair, config.Service.Origin, hello.ServerName, origin, time.Now())
				if err != nil {
					return nil, err
				}
				alias := "wss://" + strings.TrimPrefix(origin, "https://") + flowersec.WebSocketDirectPath
				webIngress.Store(&alias)
				return cert, nil
			}
		}
		server, err := flowersec.NewWebSocketHTTPServer(flowersec.WebSocketHTTPServerOptions{
			Handler: app.WebSocketHandler, ApplicationHandler: app.Handler,
			DirectIngressAliases: func() []string {
				if alias := webIngress.Load(); alias != nil {
					return []string{*alias}
				}
				return []string{endpoint}
			},
			BindDirectRequest: app.BindDirectRequest,
			ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute,
			TLSConfig: serverTLS,
		})
		if err != nil {
			return err
		}
		defer server.Close()
		err = server.Serve(listener)

		if errors.Is(err, http.ErrServerClosed) || errors.Is(err, net.ErrClosed) {
			return nil
		}
		return err
	}); err != nil {
		return err
	}
	return handlers.Serve(ctx, session)
}
