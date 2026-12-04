package redevpluginintegration

import (
	"crypto/tls"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/pluginorigin"
)

type cloudSurfaceIngress struct {
	parent    string
	authority string
	listener  net.Listener
	server    *http.Server
}

type cloudSurfaceDeployment struct {
	ParentOrigin string `json:"parent_origin"`
	Listen       string `json:"listen"`
	PublicPort   int    `json:"public_port,omitempty"`
}

func openCloudSurfaceIngress(directory string) (*cloudSurfaceIngress, error) {
	data, err := os.ReadFile(filepath.Join(directory, "ingress.json"))
	if err != nil {
		return nil, err
	}
	var deployment cloudSurfaceDeployment
	if err := json.Unmarshal(data, &deployment); err != nil {
		return nil, err
	}
	parent, err := url.Parse(deployment.ParentOrigin)
	if err != nil || parent.Scheme != "https" || !strings.HasPrefix(parent.Hostname(), "env-") || deployment.PublicPort < 0 || deployment.PublicPort > 65535 {
		return nil, errors.New("invalid Cloud plugin ingress deployment")
	}
	if _, err := pluginorigin.Child(deployment.ParentOrigin, strings.Repeat("0", 48)); err != nil {
		return nil, err
	}
	identity, err := os.ReadFile(filepath.Join(directory, "identity.pem"))
	if err != nil {
		return nil, err
	}
	certificate, err := tls.X509KeyPair(identity, identity)
	if err != nil {
		return nil, err
	}
	namespace := "rdp-" + strings.TrimPrefix(parent.Hostname(), "env-")
	leaf := certificate.Leaf
	if leaf == nil || leaf.IsCA || len(leaf.DNSNames) != 1 || leaf.DNSNames[0] != "*."+namespace || len(leaf.IPAddresses) != 0 || time.Now().Before(leaf.NotBefore) || !time.Now().Before(leaf.NotAfter) {
		return nil, errors.New("Cloud plugin ingress requires a current certificate for this environment's resource namespace")
	}
	address, err := netip.ParseAddrPort(deployment.Listen)
	if err != nil {
		return nil, errors.New("Cloud plugin ingress requires an explicit listener address")
	}
	listener, err := net.ListenTCP("tcp", net.TCPAddrFromAddrPort(address))
	if err != nil {
		return nil, err
	}
	port := deployment.PublicPort
	if port == 0 {
		port = listener.Addr().(*net.TCPAddr).Port
	}
	host := namespace
	if port != 443 {
		host = net.JoinHostPort(host, strconv.Itoa(port))
	}
	ingress := &cloudSurfaceIngress{parent: deployment.ParentOrigin, authority: host, listener: listener}
	ingress.server = &http.Server{ReadHeaderTimeout: 10 * time.Second, IdleTimeout: time.Minute, MaxHeaderBytes: 32 << 10, TLSConfig: &tls.Config{
		MinVersion: tls.VersionTLS13,
		GetCertificate: func(hello *tls.ClientHelloInfo) (*tls.Certificate, error) {
			label, suffix, _ := strings.Cut(hello.ServerName, ".")
			if suffix != namespace || !pluginorigin.IsKey(label) {
				return nil, errors.New("unknown plugin resource name")
			}
			return &certificate, nil
		},
	}}
	return ingress, nil
}

func (ingress *cloudSurfaceIngress) serve(resources http.Handler) {
	ingress.server.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key, authority, _ := strings.Cut(r.Host, ".")
		if !pluginorigin.IsKey(key) || authority != ingress.authority || r.TLS == nil || r.TLS.ServerName != strings.Split(r.Host, ":")[0] {
			http.Error(w, "Plugin origin required", http.StatusMisdirectedRequest)
			return
		}
		bound, err := WithTrustedOrigin(r, "https://"+r.Host)
		if err != nil {
			http.Error(w, "Invalid plugin origin", http.StatusForbidden)
			return
		}
		resources.ServeHTTP(w, bound)
	})
	go func() {
		if err := ingress.server.ServeTLS(ingress.listener, "", ""); err != nil && !errors.Is(err, http.ErrServerClosed) && !errors.Is(err, net.ErrClosed) {
			slog.Warn("Cloud plugin resource listener stopped", "error", err)
		}
	}()
}

func (ingress *cloudSurfaceIngress) close() error {
	_ = ingress.listener.Close()
	return ingress.server.Close()
}
