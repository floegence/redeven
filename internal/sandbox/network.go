package sandbox

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/floegence/redeven/internal/settings"
)

type NetworkConfig struct {
	DNS        string `json:"dns"`
	Resolver   string `json:"resolver,omitempty"`
	Bootstrap  string `json:"bootstrap,omitempty"`
	FakeRanges string `json:"fake_ranges,omitempty"`
	Domains    string `json:"domains,omitempty"`
	Egress     string `json:"egress"`
	Proxy      string `json:"proxy,omitempty"`
	Username   string `json:"username,omitempty"`
}

type NetworkView struct {
	NetworkConfig
	Revision    string `json:"revision"`
	PasswordSet bool   `json:"password_set"`
}

type NetworkChange struct {
	NetworkConfig
	Revision string  `json:"revision"`
	Password *string `json:"password,omitempty"`
}

type NetworkError string

func (e NetworkError) Error() string { return string(e) }

const (
	InvalidConfig       NetworkError = "network_invalid_config"
	Changed             NetworkError = "network_settings_changed"
	Unavailable         NetworkError = "network_settings_unavailable"
	NotGranted          NetworkError = "network_not_granted"
	FakeIP              NetworkError = "network_fake_ip_detected"
	NonPublic           NetworkError = "network_non_public_address"
	DNSFailed           NetworkError = "network_dns_failed"
	ResolverUnavailable NetworkError = "network_resolver_unavailable"
	ProxyUnavailable    NetworkError = "network_proxy_unavailable"
	ProxyAuth           NetworkError = "network_proxy_auth_required"
	Unverified          NetworkError = "network_destination_unverified"
	Timeout             NetworkError = "network_connect_timeout"
	Unreachable         NetworkError = "network_connect_failed"
)

func networkCode(err error) NetworkError {
	var code NetworkError
	if errors.As(err, &code) {
		return code
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return Timeout
	}
	return Unreachable
}

// A launch captures one immutable route. Retiring it also cancels already
// established tunnels and prevents an old process using replacement settings.
type Route struct {
	view       NetworkView
	password   string
	resolver   *url.URL
	proxy      *url.URL
	fake       []netip.Prefix
	domains    []string
	lifetime   context.Context
	retire     context.CancelFunc
	invalid    bool
	diagnostic *diagnosticState
}

type Network struct {
	store   *settings.SecretsStore
	mu      sync.Mutex
	current atomic.Pointer[Route]
}

func OpenNetwork(store *settings.SecretsStore) *Network {
	n := &Network{store: store}
	config := NetworkConfig{DNS: "system", Egress: "host"}
	saved, err := store.SandboxNetwork()
	var password, revision string
	if err == nil && saved != nil {
		password, revision = saved.Password, saved.Revision
		config = NetworkConfig{}
		d := json.NewDecoder(bytes.NewReader(saved.Configuration))
		d.DisallowUnknownFields()
		if d.Decode(&config) != nil || revision == "" {
			err = InvalidConfig
		}
	}
	route, validation := newRoute(config, password)
	if err != nil || validation != nil {
		// A broken profile must never silently select a direct connection.
		route = &Route{invalid: true}
	}
	route.activate(revision)
	n.current.Store(route)
	return n
}

func (r *Route) activate(revision string) {
	r.view.Revision = revision
	r.lifetime, r.retire = context.WithCancel(context.Background())
}
func (n *Network) Route() *Route {
	if n == nil {
		return nil
	}
	return n.current.Load()
}
func (r *Route) Revision() string {
	if r == nil {
		return ""
	}
	return r.view.Revision
}
func (n *Network) View() (NetworkView, error) {
	route := n.Route()
	if route == nil || route.invalid {
		return NetworkView{}, Unavailable
	}
	return route.view, nil
}

func (n *Network) candidate(input NetworkChange) (*Route, error) {
	current := n.Route()
	if current == nil || current.invalid {
		return nil, Unavailable
	}
	if current.Revision() != input.Revision {
		return nil, Changed
	}
	password := ""
	if input.Password != nil {
		password = *input.Password
	} else if input.Proxy == current.view.Proxy && input.Username == current.view.Username && input.Egress == current.view.Egress {
		password = current.password
	}
	return newRoute(input.NetworkConfig, password)
}

func (n *Network) Save(ctx context.Context, input NetworkChange) (NetworkView, error) {
	if n == nil {
		return NetworkView{}, Unavailable
	}
	n.mu.Lock()
	defer n.mu.Unlock()
	next, err := n.candidate(input)
	if err != nil {
		return NetworkView{}, err
	}
	config, err := json.Marshal(next.view.NetworkConfig)
	if err != nil {
		return NetworkView{}, InvalidConfig
	}
	revision := rand.Text()
	profile := settings.SandboxNetworkProfile{Revision: revision, Configuration: config, Password: next.password}
	if err := n.store.SaveSandboxNetwork(ctx, input.Revision, profile); err != nil {
		return NetworkView{}, Unavailable
	}
	next.activate(revision)
	old := n.current.Swap(next)
	old.retire()
	return next.view, nil
}

func newRoute(c NetworkConfig, password string) (*Route, error) {
	r := &Route{view: NetworkView{NetworkConfig: c, PasswordSet: password != ""}, password: password}
	if len(c.FakeRanges) > 1024 || len(c.Domains) > 4096 || len(c.Resolver) > 1024 || len(c.Proxy) > 512 {
		return nil, InvalidConfig
	}
	ranges := listFields(c.FakeRanges)
	r.domains = listFields(c.Domains)
	if c.Domains != "" && len(r.domains) == 0 || c.FakeRanges != "" && len(ranges) == 0 {
		return nil, InvalidConfig
	}
	for _, field := range ranges {
		prefix, err := netip.ParsePrefix(field)
		if err != nil || prefix != prefix.Masked() || prefix.Addr().Is4In6() || prefix.Bits() == 0 {
			return nil, InvalidConfig
		}
		r.fake = append(r.fake, prefix)
	}
	for _, host := range r.domains {
		if ValidateDestination(host+":443") != nil {
			return nil, InvalidConfig
		}
	}
	switch c.DNS {
	case "system":
		if c.Resolver != "" || c.Bootstrap != "" || c.Domains != "" {
			return nil, InvalidConfig
		}
	case "compatible", "doh":
		u, err := url.Parse(c.Resolver)
		if err != nil || u.Scheme != "https" || u.User != nil || u.Hostname() == "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Path == "" || u.Path == "/" || strings.HasSuffix(u.Host, ":") {
			return nil, InvalidConfig
		}
		if u.Port() != "" && !validPort(u.Port()) {
			return nil, InvalidConfig
		}
		ip, err := netip.ParseAddr(u.Hostname())
		if err != nil {
			if ValidateDestination(u.Hostname()+":443") != nil {
				return nil, InvalidConfig
			}
			ip, err = netip.ParseAddr(c.Bootstrap)
		} else if c.Bootstrap != "" {
			return nil, InvalidConfig
		}
		if err != nil || !publicIP(ip) || r.isFake(ip) {
			return nil, InvalidConfig
		}
		r.resolver = u
	default:
		return nil, InvalidConfig
	}
	switch c.Egress {
	case "host", "system":
		if c.Proxy != "" || c.Username != "" || password != "" {
			return nil, InvalidConfig
		}
	case "proxy":
		u, err := parseProxy(c.Proxy)
		if err != nil || (c.Username == "") != (password == "") || len(c.Username) > 255 || len(password) > 255 || strings.ContainsAny(c.Username, ":\r\n\x00") {
			return nil, InvalidConfig
		}
		if password != "" && u.Scheme != "https" && u.Hostname() != "localhost" && !net.ParseIP(u.Hostname()).IsLoopback() {
			return nil, InvalidConfig
		}
		r.proxy = u
	default:
		return nil, InvalidConfig
	}
	return r, nil
}

func validPort(s string) bool {
	n, err := strconv.ParseUint(s, 10, 16)
	return err == nil && n > 0 && strconv.Itoa(int(n)) == s
}
func listFields(s string) []string { return strings.Fields(strings.ReplaceAll(s, ",", " ")) }

func parseProxy(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https" && u.Scheme != "socks5") || u.User != nil || !validPort(u.Port()) || u.Hostname() == "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return nil, InvalidConfig
	}
	if ip, err := netip.ParseAddr(u.Hostname()); err == nil {
		if ip.Zone() != "" || ip.IsUnspecified() || ip.IsMulticast() || ip.IsLinkLocalUnicast() {
			return nil, InvalidConfig
		}
	} else if u.Hostname() != "localhost" && ValidateDestination(u.Host) != nil {
		return nil, InvalidConfig
	}
	return u, nil
}
