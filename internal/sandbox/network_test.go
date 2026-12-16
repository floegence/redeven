package sandbox

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/settings"
	"golang.org/x/net/dns/dnsmessage"
)

func TestSandboxNetworkResolution(t *testing.T) {
	cfg := NetworkConfig{DNS: "compatible", Resolver: "https://dns.example.com/dns-query", Bootstrap: "1.1.1.1", FakeRanges: "203.0.113.0/24", Domains: "example.com", Egress: "host"}
	route, err := newRoute(cfg, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, host, ips string
		want            NetworkError
		lookup          bool
	}{
		{"public", "example.com", "1.1.1.1 2606:4700:4700::1111", "", false},
		{"v4", "example.com", "198.18.1.49", ResolverUnavailable, true},
		{"v6", "example.com", "2001:2::1", ResolverUnavailable, true},
		{"custom", "example.com", "203.0.113.7", ResolverUnavailable, true},
		{"out of scope", "other.example.com", "198.18.1.49", FakeIP, false},
		{"empty", "example.com", "", DNSFailed, false},
		{"mixed", "example.com", "1.1.1.1 198.18.0.1", NonPublic, false},
		{"local", "example.com", "198.18.0.1 ::ffff:127.0.0.1", NonPublic, false},
		{"split", "example.com", "1.1.1.1 10.1.1.1", NonPublic, false},
		{"private", "example.com", "fd00::1", NonPublic, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var addresses []netip.Addr
			for _, ip := range strings.Fields(tc.ips) {
				addresses = append(addresses, netip.MustParseAddr(ip))
			}
			var queried atomic.Bool
			got, err := route.resolve(t.Context(), tc.host, func(_ context.Context, network, host string) ([]netip.Addr, error) {
				if network != "ip" || host != tc.host+"." {
					t.Fatal(network, host)
				}
				return addresses, nil
			}, func(_ context.Context, target string) (net.Conn, error) {
				if target != "1.1.1.1:443" {
					t.Error(target)
				}
				queried.Store(true)
				return nil, errors.New("offline fixture")
			})
			if queried.Load() != tc.lookup || (tc.want == "" && (err != nil || !slices.Equal(got, addresses))) || tc.want != "" && err != tc.want {
				t.Fatalf("query=%t, result=%v, error=%v", queried.Load(), got, err)
			}
		})
	}
	for _, ip := range []string{"::ffff:198.18.0.1", "0.0.0.1", "192.0.2.1", "::1", "fd00::1", "64:ff9b::1", "2001:db8::1", "2001:2::1", "3fff::1", "2002::1", "169.254.169.254", "198.51.100.1", "240.0.0.1"} {
		if publicIP(netip.MustParseAddr(ip)) {
			t.Error(ip)
		}
	}
}

func TestSandboxNetworkDNSResponse(t *testing.T) {
	q := dnsmessage.Question{Name: dnsmessage.MustNewName("example.com."), Type: dnsmessage.TypeA, Class: dnsmessage.ClassINET}
	m := dnsmessage.Message{Header: dnsmessage.Header{Response: true}, Questions: []dnsmessage.Question{q}, Answers: []dnsmessage.Resource{{Header: dnsmessage.ResourceHeader{Name: q.Name, Class: q.Class}, Body: &dnsmessage.AResource{A: [4]byte{1, 1, 1, 1}}}}}
	packet, _ := m.Pack()
	got, err := parseDNS(packet, q)
	if err != nil || len(got) != 1 || got[0].String() != "1.1.1.1" {
		t.Fatal(got, err)
	}
	for _, change := range []func(*dnsmessage.Message){
		func(m *dnsmessage.Message) { m.Truncated = true },
		func(m *dnsmessage.Message) { m.Response = false },
		func(m *dnsmessage.Message) { m.ID = 5 },
		func(m *dnsmessage.Message) { m.Questions = nil },
		func(m *dnsmessage.Message) { m.Answers[0].Header.Name = dnsmessage.MustNewName("unrelated.example.") },
	} {
		sample := m
		change(&sample)
		wire, _ := sample.Pack()
		if _, err := parseDNS(wire, q); err == nil {
			t.Fatal("accepted invalid DNS response")
		}
	}
}

func TestSandboxNetworkSave(t *testing.T) {
	path := filepath.Join(t.TempDir(), "secrets.json")
	old := []byte(`{"schema_version":5,"ai":{"provider_api_keys":{"provider":"kept"}}}`)
	if err := os.WriteFile(path, old, 0600); err != nil {
		t.Fatal(err)
	}
	store := settings.NewSecretsStore(path)
	network := OpenNetwork(store)
	before := network.Route()
	if data, err := os.ReadFile(path); err != nil || string(data) != string(old) {
		t.Fatal("read migrated state")
	}
	password := "fixture-password"
	change := NetworkChange{NetworkConfig: NetworkConfig{DNS: "compatible", Resolver: "https://1.1.1.1/dns-query", Egress: "proxy", Proxy: "http://127.0.0.1:1080", Username: "fixture"}, Password: &password}
	view, err := network.Save(t.Context(), change)
	if err != nil || !view.PasswordSet || view.Revision == "" || before.lifetime.Err() == nil {
		t.Fatal(view, err)
	}
	output, _ := json.Marshal(view)
	if strings.Contains(string(output), password) {
		t.Fatal("credential in public view")
	}
	saved, err := OpenNetwork(store).View()
	if err != nil || saved != view {
		t.Fatal(saved, err)
	}
	if key, ok, err := store.GetAIProviderAPIKey("provider"); err != nil || !ok || key != "kept" {
		t.Fatal("provider migration")
	}
	if _, err := network.Save(t.Context(), change); err != Changed {
		t.Fatal("stale update", err)
	}
	change.Revision = view.Revision
	change.Password = nil
	change.Proxy = "http://127.0.0.1:1081"
	if _, err := network.Save(t.Context(), change); err != InvalidConfig {
		t.Fatal("reused password on new endpoint", err)
	}
	change.Proxy = view.Proxy
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := network.Save(ctx, change); err == nil || network.Route().Revision() != view.Revision {
		t.Fatal("canceled write changed route")
	}
	change.Username = ""
	if next, err := network.Save(t.Context(), change); err != nil || next.PasswordSet {
		t.Fatal("could not clear authentication", err)
	}
	if raw, err := os.ReadFile(path); err != nil || strings.Contains(string(raw), password) {
		t.Fatal("password retained")
	}
	if err := os.WriteFile(path, []byte(`{"schema_version":7}`), 0600); err != nil {
		t.Fatal(err)
	}
	invalid := OpenNetwork(store)
	if _, err := invalid.Route().dial(t.Context(), "example.com:443"); err != Unavailable {
		t.Fatal("invalid profile did not block", err)
	}
}

func TestSandboxNetworkProxy(t *testing.T) {
	for _, status := range []int{200, 407, 502} {
		t.Run(fmt.Sprint(status), func(t *testing.T) {
			client, server := net.Pipe()
			defer client.Close()
			done := make(chan struct{})
			go func() {
				defer close(done)
				defer server.Close()
				req, err := http.ReadRequest(bufio.NewReader(server))
				if err != nil || req.Method != "CONNECT" || req.Host != "1.1.1.1:443" || req.RequestURI != req.Host || req.Header.Get("Proxy-Authorization") != "Basic dTpw" {
					t.Error("unexpected proxy request")
					return
				}
				fmt.Fprintf(server, "HTTP/1.1 %d status\r\n\r\nhello", status)
			}()
			ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
			defer cancel()
			tunnel, err := connectHTTP(ctx, client, "1.1.1.1:443", "u", "p")
			if status == 200 {
				if err != nil {
					t.Fatal(err)
				}
				data, err := io.ReadAll(tunnel)
				if err != nil || string(data) != "hello" {
					t.Fatal("lost buffered tunnel data", err)
				}
			} else if status == 407 && err != ProxyAuth || status == 502 && err != ProxyUnavailable {
				t.Fatal(err)
			}
			<-done
		})
	}
	for _, raw := range []string{"file:///proxy", "http://example.org:0", "https://user:password@proxy.example:123", "http://proxy.example:8080/path", "https://proxy.example:443?a=1", "socks5://[::]:8080"} {
		if _, err := parseProxy(raw); err == nil {
			t.Error("invalid proxy accepted")
		}
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := listener.Addr().String()
	listener.Close()
	for _, kind := range []string{"http", "https", "socks5"} {
		r := &Route{view: NetworkView{NetworkConfig: NetworkConfig{Egress: "proxy", Username: "u"}}, password: "p", proxy: &url.URL{Scheme: kind, Host: address}}
		dial, err := r.transport(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		for _, invalid := range []string{"example.com:443", "127.0.0.1:443", "198.18.1.49:443", "1.1.1.1:0"} {
			if _, err := dial(t.Context(), invalid); err != Unverified {
				t.Fatal("unverified proxy destination", kind, err)
			}
		}
		if _, err := dial(t.Context(), "1.1.1.1:443"); err != ProxyUnavailable {
			t.Fatal("missing proxy did not fail closed", kind, err)
		}
	}
}

func TestSandboxNetworkInvalidConfig(t *testing.T) {
	for _, config := range []NetworkConfig{
		{DNS: "doh", Resolver: "https://1.1.1.1/dns-query", Domains: " , ", Egress: "host"},
		{DNS: "doh", Resolver: "https://1.1.1.1/dns-query", Domains: "*.example.org", Egress: "host"},
		{DNS: "compatible", Resolver: "https://resolver.example/dns-query", Egress: "host"},
		{DNS: "compatible", Resolver: "https://resolver.example/dns-query", Bootstrap: "198.18.1.49", Egress: "host"},
		{DNS: "compatible", Resolver: "https://1.1.1.1/dns-query", FakeRanges: "1.1.1.0/24", Egress: "host"},
		{DNS: "system", FakeRanges: "198.18.1.1/15", Egress: "host"},
		{DNS: "system", Egress: "proxy", Proxy: "http://proxy.example:8080", Username: "u"},
		{DNS: "system", Egress: "proxy", Proxy: "socks5://192.168.1.1:1080", Username: "u"},
	} {
		var password string
		if config.Username != "" {
			password = "p"
		}
		if _, err := newRoute(config, password); err != InvalidConfig {
			t.Fatal("accepted invalid network profile", config)
		}
	}
}

func TestSandboxNetworkTLSProxy(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		calls.Add(1)
		if req.TLS == nil || req.Method != "CONNECT" || req.RequestURI != "1.1.1.1:443" || req.Header.Get("Proxy-Authorization") != "Basic dTpw" {
			t.Error("unexpected TLS proxy request")
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	route, err := newRoute(NetworkConfig{DNS: "system", Egress: "proxy", Proxy: server.URL, Username: "u"}, "p")
	if err != nil {
		t.Fatal(err)
	}
	dial, err := route.transport(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = dial(ctx, "1.1.1.1:443"); err != ProxyUnavailable || calls.Load() != 0 {
		t.Fatal("sent a request to an untrusted TLS proxy", err)
	}
	config := server.Client().Transport.(*http.Transport).TLSClientConfig.Clone()
	config.ServerName = route.proxy.Hostname()
	client, err := (&tls.Dialer{Config: config}).DialContext(ctx, "tcp", route.proxy.Host)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	if _, err := connectHTTP(ctx, client, "1.1.1.1:443", "u", "p"); err != nil || calls.Load() != 1 {
		t.Fatal("trusted TLS proxy did not receive CONNECT", err)
	}
}

func TestSandboxNetworkAuthenticatedSOCKS(t *testing.T) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	route, err := newRoute(NetworkConfig{DNS: "system", Egress: "proxy", Proxy: "socks5://" + listener.Addr().String(), Username: "u"}, "p")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	dial, err := route.transport(ctx)
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		conn, err := listener.Accept()
		if err != nil {
			t.Error(err)
			return
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(3 * time.Second))
		for _, step := range []struct{ request, response []byte }{
			{[]byte{5, 2, 0, 2}, []byte{5, 2}},
			{[]byte{1, 1, 'u', 1, 'p'}, []byte{1, 0}},
			{[]byte{5, 1, 0, 1, 1, 1, 1, 1, 1, 187}, []byte{5, 0, 0, 1, 0, 0, 0, 0, 0, 0}},
		} {
			data := make([]byte, len(step.request))
			if _, err := io.ReadFull(conn, data); err != nil || !slices.Equal(data, step.request) {
				t.Error("unexpected SOCKS5 exchange", err)
				return
			}
			if _, err := conn.Write(step.response); err != nil {
				t.Error(err)
				return
			}
		}
	}()
	conn, err := dial(ctx, "1.1.1.1:443")
	if err != nil {
		t.Fatal(err)
	}
	conn.Close()
	<-done
}

func TestSandboxNetworkRetiresActiveTunnels(t *testing.T) {
	network := OpenNetwork(settings.NewSecretsStore(filepath.Join(t.TempDir(), "secrets.json")))
	launch := new(Launch)
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	upstream, peer := net.Pipe()
	defer peer.Close()
	policy := Policy{Connect: []string{"example.com:443"}, Route: network.Route()}
	shutdown := launch.serveProxy(listener, policy, func(ctx context.Context, target string) (net.Conn, error) { return upstream, nil })
	defer shutdown()
	client, err := net.DialTimeout("tcp", listener.Addr().String(), time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	client.SetDeadline(time.Now().Add(3 * time.Second))
	peer.SetDeadline(time.Now().Add(3 * time.Second))
	fmt.Fprint(client, "CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n")
	resp, err := http.ReadResponse(bufio.NewReader(client), &http.Request{Method: http.MethodConnect})
	if err != nil || resp.StatusCode != 200 {
		t.Fatal("tunnel not open", err)
	}
	if _, err := network.Save(t.Context(), NetworkChange{NetworkConfig: NetworkConfig{DNS: "system", Egress: "system"}}); err != nil {
		t.Fatal(err)
	}
	for _, conn := range []net.Conn{client, peer} {
		if _, err := conn.Read(make([]byte, 1)); err != io.EOF {
			t.Fatal("connection not revoked", err)
		}
	}
}
