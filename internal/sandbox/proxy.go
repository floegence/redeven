package sandbox

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

var dnsLabel = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
var errDestination = errors.New("use a lowercase public DNS name and an explicit port, e.g. registry.npmjs.org:443")

func ValidateDestination(target string) error {
	host, port, err := net.SplitHostPort(target)
	number, e := strconv.Atoi(port)
	if err != nil || e != nil || number < 1 || number > 65535 || strconv.Itoa(number) != port || len(host) > 253 || !strings.Contains(host, ".") || net.ParseIP(host) != nil || net.JoinHostPort(host, port) != target {
		return errDestination
	}
	for _, label := range strings.Split(host, ".") {
		if !dnsLabel.MatchString(label) {
			return errDestination
		}
	}
	return nil
}
func publicIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	return ip.IsGlobalUnicast() && !ip.IsPrivate() && !netip.MustParsePrefix("100.64.0.0/10").Contains(ip) && !netip.MustParsePrefix("198.18.0.0/15").Contains(ip) && !netip.MustParsePrefix("64:ff9b::/96").Contains(ip)
}
func proxyEnv(env []string, addr string) []string {
	return append(env, "HTTPS_PROXY=http://"+addr, "https_proxy=http://"+addr)
}

type acceptor interface {
	Accept() (net.Conn, error)
	Close() error
}

type connectDialer func(context.Context, string) (net.Conn, error)

func serveProxy(listener acceptor, allow []string, dial connectDialer) func() {
	ctx, cancel := context.WithCancel(context.Background())
	slots := make(chan struct{}, 32)
	go func() {
		for {
			c, err := listener.Accept()
			if err != nil {
				return
			}
			select {
			case slots <- struct{}{}:
				go func() { defer func() { <-slots }(); proxyConnect(ctx, c, allow, dial) }()
			default:
				c.Close()
			}
		}
	}()
	return func() { cancel(); _ = listener.Close() }
}
func proxyConnect(ctx context.Context, c net.Conn, allow []string, dial connectDialer) {
	defer c.Close()
	stop := context.AfterFunc(ctx, func() { _ = c.Close() })
	defer stop()
	_ = c.SetDeadline(time.Now().Add(15 * time.Second))
	limit := &io.LimitedReader{R: c, N: 16384}
	reader := bufio.NewReader(limit)
	req, err := http.ReadRequest(reader)
	if err != nil || req.Method != "CONNECT" || req.RequestURI != req.Host || !slices.Contains(allow, req.Host) || req.ContentLength != 0 || len(req.TransferEncoding) > 0 {
		_, _ = io.WriteString(c, "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
		return
	}
	upstream, err := dial(ctx, req.Host)
	if err != nil {
		_, _ = io.WriteString(c, "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n")
		return
	}
	defer upstream.Close()
	limit.N = 1 << 62
	if _, err = io.WriteString(c, "HTTP/1.1 200 Connection Established\r\n\r\n"); err != nil {
		return
	}
	_ = c.SetDeadline(time.Time{})
	bridge(c, reader, upstream)
}

func dialPublic(ctx context.Context, target string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(target)
	if err != nil {
		return nil, err
	}
	dialCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	ips, err := net.DefaultResolver.LookupNetIP(dialCtx, "ip", host+".")
	if err != nil {
		return nil, err
	}
	// Pin the approved public address through connect. Never resolve again in Dial.
	for _, ip := range ips {
		if !publicIP(ip) {
			return nil, errDestination
		}
	}
	for _, ip := range ips {
		upstream, err := (&net.Dialer{}).DialContext(dialCtx, "tcp", net.JoinHostPort(ip.String(), port))
		if err == nil {
			return upstream, nil
		}
	}
	return nil, errors.New("workspace destination unreachable")
}

func bridge(c net.Conn, r io.Reader, upstream net.Conn) {
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = io.Copy(upstream, r)
		_ = upstream.Close()
	}()
	_, _ = io.Copy(c, upstream)
	_ = c.Close()
	<-done
}
