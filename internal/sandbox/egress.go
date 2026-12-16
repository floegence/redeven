package sandbox

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/base64"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"

	"golang.org/x/net/proxy"
)

// Only explicit static proxies can enforce this transport contract. PAC,
// automatic discovery and ambient bypass lists cannot select a direct route.
func systemProxy(ctx context.Context) (*url.URL, error) {
	if runtime.GOOS == "darwin" {
		cmd := exec.CommandContext(ctx, "/usr/sbin/scutil", "--proxy")
		cmd.Env = []string{"PATH=/usr/bin:/bin"}
		out, err := cmd.Output()
		if err != nil {
			return nil, ProxyUnavailable
		}
		fields := map[string]string{}
		for _, line := range strings.Split(string(out), "\n") {
			key, val, ok := strings.Cut(strings.TrimSpace(line), " : ")
			if ok {
				fields[key] = val
			}
		}
		if fields["ProxyAutoConfigEnable"] == "1" || fields["ProxyAutoDiscoveryEnable"] == "1" {
			return nil, ProxyUnavailable
		}
		for _, kind := range []string{"HTTPS", "SOCKS"} {
			if fields[kind+"Enable"] != "1" {
				continue
			}
			protocol := "http"
			if kind == "SOCKS" {
				protocol = "socks5"
			}
			return parseProxy(protocol + "://" + net.JoinHostPort(fields[kind+"Proxy"], fields[kind+"Port"]))
		}
	} else {
		for _, key := range []string{"HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"} {
			if value := os.Getenv(key); value != "" {
				return parseProxy(value)
			}
		}
	}
	return nil, ProxyUnavailable
}

func (r *Route) transport(ctx context.Context) (connectDialer, error) {
	if r.view.Egress == "host" {
		return dialNumeric, nil
	}
	endpoint := r.proxy
	if r.view.Egress == "system" {
		var err error
		endpoint, err = systemProxy(ctx)
		if err != nil {
			return nil, ProxyUnavailable
		}
	}
	if endpoint == nil {
		return nil, ProxyUnavailable
	}
	host := endpoint.Hostname()
	ip, err := netip.ParseAddr(host)
	if host == "localhost" {
		ip = netip.MustParseAddr("127.0.0.1")
	} else if err != nil {
		addresses, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host+".")
		if err != nil || r.check(addresses) != nil {
			return nil, ProxyUnavailable
		}
		ip = addresses[0]
	}
	if r.isFake(ip) {
		return nil, ProxyUnavailable
	}
	address := net.JoinHostPort(ip.Unmap().String(), endpoint.Port())
	return func(ctx context.Context, target string) (net.Conn, error) {
		addr, err := netip.ParseAddrPort(target)
		if err != nil || addr.Port() == 0 || !publicIP(addr.Addr()) || r.isFake(addr.Addr()) {
			return nil, Unverified
		}
		if endpoint.Scheme == "socks5" {
			var auth *proxy.Auth
			if r.password != "" {
				auth = &proxy.Auth{User: r.view.Username, Password: r.password}
			}
			d, err := proxy.SOCKS5("tcp", address, auth, &net.Dialer{})
			if err != nil {
				return nil, ProxyUnavailable
			}
			conn, err := d.(proxy.ContextDialer).DialContext(ctx, "tcp", target)
			if err != nil {
				// The SOCKS dialer has no typed authentication failure. A
				// configured username alone cannot distinguish it from an outage.
				return nil, ProxyUnavailable
			}
			return conn, nil
		}
		conn, err := dialNumeric(ctx, address)
		if err != nil {
			return nil, ProxyUnavailable
		}
		if endpoint.Scheme == "https" {
			conn = tls.Client(conn, &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
		}
		return connectHTTP(ctx, conn, target, r.view.Username, r.password)
	}, nil
}

func dialNumeric(ctx context.Context, target string) (net.Conn, error) {
	if _, err := netip.ParseAddrPort(target); err != nil {
		return nil, Unverified
	}
	return (&net.Dialer{}).DialContext(ctx, "tcp", target)
}

// Generate a fresh CONNECT. No client headers, domain or proxy credentials
// from the workspace cross the upstream authentication boundary.
func connectHTTP(ctx context.Context, c net.Conn, target, user, password string) (net.Conn, error) {
	stop := context.AfterFunc(ctx, func() { c.Close() })
	defer stop()
	if deadline, ok := ctx.Deadline(); ok {
		_ = c.SetDeadline(deadline)
	}
	auth := ""
	if password != "" {
		auth = "Proxy-Authorization: Basic " + base64.StdEncoding.EncodeToString([]byte(user+":"+password)) + "\r\n"
	}
	if _, err := fmt.Fprintf(c, "CONNECT %s HTTP/1.1\r\nHost: %s\r\n%s\r\n", target, target, auth); err != nil {
		c.Close()
		return nil, ProxyUnavailable
	}
	limit := &io.LimitedReader{R: c, N: 16384}
	reader := bufio.NewReader(limit)
	resp, err := http.ReadResponse(reader, &http.Request{Method: http.MethodConnect})
	if err != nil || resp.StatusCode != http.StatusOK || limit.N == 0 {
		c.Close()
		if resp != nil && resp.StatusCode == http.StatusProxyAuthRequired {
			return nil, ProxyAuth
		}
		return nil, ProxyUnavailable
	}
	_ = c.SetDeadline(time.Time{})
	if reader.Buffered() != 0 {
		limit.N = 1 << 62
		return &bufferedTunnel{Conn: c, reader: reader}, nil
	}
	return c, nil
}

type bufferedTunnel struct {
	net.Conn
	reader *bufio.Reader
}

func (t *bufferedTunnel) Read(buf []byte) (int, error) { return t.reader.Read(buf) }

func (r *Route) dial(ctx context.Context, target string) (net.Conn, error) {
	if r.invalid {
		return nil, Unavailable
	}
	if ValidateDestination(target) != nil {
		return nil, Unverified
	}
	host, port, _ := net.SplitHostPort(target)
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	dial, err := r.transport(ctx)
	if err != nil {
		return nil, err
	}
	ips, err := r.resolve(ctx, host, net.DefaultResolver.LookupNetIP, dial)
	if err != nil {
		return nil, err
	}
	if r.diagnostic != nil {
		r.diagnostic.resolved.Store(true)
	}
	for _, ip := range ips {
		var conn net.Conn
		conn, err = dial(ctx, net.JoinHostPort(ip.Unmap().String(), port))
		if err == nil {
			if r.diagnostic != nil {
				r.diagnostic.connected.Store(true)
			}
			return conn, nil
		}
		if ctx.Err() != nil {
			return nil, Timeout
		}
		if networkCode(err) == ProxyAuth {
			return nil, ProxyAuth
		}
	}
	return nil, networkCode(err)
}
