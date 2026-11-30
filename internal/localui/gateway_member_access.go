package localui

import (
	"context"
	"net/http"
	"net/url"
	"strings"

	"github.com/floegence/redeven/internal/gatewaymembership"
	"github.com/floegence/redeven/internal/pluginorigin"
	"github.com/floegence/redeven/internal/webbinding"
)

type gatewayMemberOriginKey struct{}

// StartGatewayOnly serves the same public application over member-initiated
// streams without opening public or trusted Desktop TCP listeners.
func (s *Server) StartGatewayOnly(ctx context.Context) error {
	if err := s.configureAcceptor(); err != nil {
		return err
	}
	control, err := newRuntimeControlServer(s.a, s.appServer, s.log, nil)
	if err != nil {
		return err
	}
	s.runtimeControl = control
	if err := s.startRuntimeStatusServer(ctx); err != nil {
		_ = s.Close()
		return err
	}
	if err := s.a.StartGatewayAttachment(ctx, s.gatewayMemberApplication); err != nil {
		_ = s.Close()
		return err
	}
	go s.sweepLoop(ctx)
	go func() { <-ctx.Done(); _ = s.Close() }()
	return nil
}

func gatewayMemberOrigin(r *http.Request) string {
	if r == nil {
		return ""
	}
	origin, _ := r.Context().Value(gatewayMemberOriginKey{}).(string)
	return origin
}

// gatewayMemberApplication is the public access chain on the fixed logical
// Runtime origin. It never marks requests as trusted Desktop management traffic.
func (s *Server) gatewayMemberApplication(origin string) gatewaymembership.RuntimeApplication {
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Scheme != "https" {
		return gatewaymembership.RuntimeApplication{Handler: http.NotFoundHandler()}
	}
	application := s.handler()
	bindOrigin := func(r *http.Request) bool {
		if r == nil || r.TLS == nil {
			return false
		}
		if r.Host != parsed.Host {
			if strings.HasPrefix(r.TLS.ServerName, "web-") {
				issued, binding := s.issuedWebCarrier(origin, r.TLS.ServerName)
				return issued == "https://"+r.Host && s.bindWebEntryHost(r, origin, strings.TrimPrefix(binding.Origin, "https://"))
			}
			return s.bindWebEntry(r, origin)
		}
		*r = *r.WithContext(context.WithValue(r.Context(), gatewayMemberOriginKey{}, origin))
		return true
	}
	return gatewaymembership.RuntimeApplication{
		WebCarrierOrigin: func(name string) string {
			issued, _ := s.issuedWebCarrier(origin, name)
			return issued
		},
		RequestClientCertificate: s.webBindings != nil,
		WebSocketHandler:         s.acceptor.Handler(),
		BindDirectRequest: func(admission context.Context, request *http.Request) (context.Context, func(), error) {
			if err := admission.Err(); err != nil {
				return nil, nil, err
			}
			r := request.Clone(request.Context())
			if !bindOrigin(r) {
				return nil, nil, webbinding.ErrDenied
			}
			lease := webEntry(r)
			if !bindWebApplicationCarrier(r) {
				lease.Close()
				return nil, nil, webbinding.ErrDenied
			}
			if lease == nil {
				return r.Context(), nil, nil
			}
			id, _, active := s.activeLocalAccessSession(r)
			if !active || id == "" {
				lease.Close()
				return nil, nil, webbinding.ErrDenied
			}
			return context.WithValue(r.Context(), webAdmissionKey{}, id), lease.Close, nil
		},
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.TLS != nil && pluginorigin.IsChild(origin, "https://"+r.Host) {
				s.servePluginWebSurface(w, r, "https://"+r.Host)
				return
			}
			w.Header().Set("X-Redeven-Web-Entry", "center-v1")
			if !bindOrigin(r) {
				http.Error(w, "Invalid member authority", http.StatusMisdirectedRequest)
				return
			}
			if lease := webEntry(r); lease != nil {
				defer lease.Close()
			}
			if !strictSameOriginWSRequest(r, r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions) {
				http.Error(w, "Invalid member origin", http.StatusForbidden)
				return
			}
			if r.Body != nil {
				r.Body = http.MaxBytesReader(w, r.Body, localUIBodyLimit)
			}
			application.ServeHTTP(w, r)
		})}
}
