package sandbox

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strings"

	"golang.org/x/net/dns/dnsmessage"
)

var benchmark = []netip.Prefix{netip.MustParsePrefix("198.18.0.0/15"), netip.MustParsePrefix("2001:2::/48")}
var excluded = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("192.0.2.0/24"), netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"), netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("2001::/23"),
	netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("2002::/16"), netip.MustParsePrefix("3fff::/20"),
}
var globalIPv6 = netip.MustParsePrefix("2000::/3")

func inPrefixes(ip netip.Addr, prefixes []netip.Prefix) bool {
	return slices.ContainsFunc(prefixes, func(prefix netip.Prefix) bool { return prefix.Contains(ip.Unmap()) })
}
func publicIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	return ip.Zone() == "" && ip.IsGlobalUnicast() && !ip.IsPrivate() && (!ip.Is6() || globalIPv6.Contains(ip)) && !inPrefixes(ip, excluded) && !inPrefixes(ip, benchmark)
}
func (r *Route) isFake(ip netip.Addr) bool {
	return inPrefixes(ip, benchmark) || inPrefixes(ip, r.fake)
}

// Only a homogeneous pool response may trigger an explicitly configured
// replacement lookup. A mixed answer is never filtered into an allowed set.
func (r *Route) check(ips []netip.Addr) error {
	if len(ips) == 0 {
		return DNSFailed
	}
	fake := 0
	for _, ip := range ips {
		if ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() || ip.IsMulticast() || ip.IsPrivate() || ip.Zone() != "" {
			return NonPublic
		}
		if r.isFake(ip) {
			fake++
			continue
		}
		if !publicIP(ip) {
			return NonPublic
		}
	}
	if fake == len(ips) {
		return FakeIP
	}
	if fake > 0 {
		return NonPublic
	}
	return nil
}

type lookupIP func(context.Context, string, string) ([]netip.Addr, error)

func (r *Route) resolve(ctx context.Context, host string, system lookupIP, dial connectDialer) ([]netip.Addr, error) {
	eligible := r.resolver != nil && (len(r.domains) == 0 || slices.Contains(r.domains, host))
	if !eligible || r.view.DNS != "doh" {
		ips, err := system(ctx, "ip", host+".")
		if err != nil {
			return nil, DNSFailed
		}
		err = r.check(ips)
		if r.diagnostic != nil && err == FakeIP {
			r.diagnostic.fake.Store(true)
		}
		if err != FakeIP || !eligible {
			if err != nil {
				return nil, err
			}
			return ips, nil
		}
	}
	ips, err := r.lookupHTTPS(ctx, host, dial)
	if err != nil {
		return nil, err
	}
	if err := r.check(ips); err != nil {
		return nil, err
	}
	return ips, nil
}

// The TLS identity comes from the configured URL. Bootstrap is numeric and
// follows the same mandatory transport as the requested public destination.
func (r *Route) lookupHTTPS(ctx context.Context, host string, dial connectDialer) ([]netip.Addr, error) {
	endpoint := r.resolver
	ip, port := r.view.Bootstrap, endpoint.Port()
	if ip == "" {
		ip = endpoint.Hostname()
	}
	if port == "" {
		port = "443"
	}
	transport := &http.Transport{
		DialContext:            func(_ context.Context, _, _ string) (net.Conn, error) { return dial(ctx, net.JoinHostPort(ip, port)) },
		TLSClientConfig:        &tls.Config{ServerName: endpoint.Hostname(), MinVersion: tls.VersionTLS12},
		MaxResponseHeaderBytes: 16384, DisableCompression: true,
	}
	defer transport.CloseIdleConnections()
	var ips []netip.Addr
	for _, kind := range []dnsmessage.Type{dnsmessage.TypeA, dnsmessage.TypeAAAA} {
		question := dnsmessage.Question{Name: dnsmessage.MustNewName(host + "."), Type: kind, Class: dnsmessage.ClassINET}
		message := dnsmessage.Message{Header: dnsmessage.Header{RecursionDesired: true}, Questions: []dnsmessage.Question{question}}
		packet, err := message.Pack()
		if err != nil {
			return nil, DNSFailed
		}
		query := *endpoint
		query.RawQuery = "dns=" + base64.RawURLEncoding.EncodeToString(packet)
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, query.String(), nil)
		if err != nil {
			return nil, ResolverUnavailable
		}
		req.Header.Set("Accept", "application/dns-message")
		// RoundTrip never follows redirects or consults the ambient proxy.
		resp, err := transport.RoundTrip(req)
		if err != nil {
			var code NetworkError
			if errors.As(err, &code) {
				return nil, code
			}
			return nil, ResolverUnavailable
		}
		data, err := io.ReadAll(io.LimitReader(resp.Body, 65536))
		resp.Body.Close()
		media, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type"))
		if err != nil || len(data) > 65535 || resp.StatusCode != 200 || media != "application/dns-message" {
			return nil, ResolverUnavailable
		}
		answers, err := parseDNS(data, question)
		if err != nil {
			return nil, err
		}
		ips = append(ips, answers...)
	}
	return ips, nil
}

func parseDNS(data []byte, q dnsmessage.Question) ([]netip.Addr, error) {
	var m dnsmessage.Message
	if m.Unpack(data) != nil || !m.Response || m.ID != 0 || m.OpCode != 0 || m.Truncated || m.RCode != dnsmessage.RCodeSuccess || len(m.Questions) != 1 || m.Questions[0] != q || len(m.Answers) > 128 {
		return nil, DNSFailed
	}
	aliases := make(map[string]string)
	for _, answer := range m.Answers {
		if answer.Header.Class != dnsmessage.ClassINET {
			return nil, DNSFailed
		}
		if cname, ok := answer.Body.(*dnsmessage.CNAMEResource); ok {
			owner := strings.ToLower(answer.Header.Name.String())
			if aliases[owner] != "" {
				return nil, DNSFailed
			}
			aliases[owner] = strings.ToLower(cname.CNAME.String())
		}
	}
	name := strings.ToLower(q.Name.String())
	for depth := 0; aliases[name] != ""; depth++ {
		if depth >= 16 {
			return nil, DNSFailed
		}
		name = aliases[name]
	}
	var ips []netip.Addr
	for _, answer := range m.Answers {
		if answer.Header.Type == dnsmessage.TypeCNAME {
			continue
		}
		if answer.Header.Type != q.Type || !strings.EqualFold(name, answer.Header.Name.String()) {
			return nil, DNSFailed
		}
		switch address := answer.Body.(type) {
		case *dnsmessage.AResource:
			ips = append(ips, netip.AddrFrom4(address.A))
		case *dnsmessage.AAAAResource:
			ips = append(ips, netip.AddrFrom16(address.AAAA))
		default:
			return nil, DNSFailed
		}
	}
	return ips, nil
}
