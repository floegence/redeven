package sandbox

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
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
func proxyEnv(env []string, addr string) []string {
	return append(env, "HTTPS_PROXY=http://"+addr, "https_proxy=http://"+addr)
}

type acceptor interface {
	Accept() (net.Conn, error)
	Close() error
}

type connectDialer func(context.Context, string) (net.Conn, error)

func (l *Launch) serveProxy(listener acceptor, p Policy, dial connectDialer) func() {
	lifetime := context.Background()
	if p.Route != nil && p.Route.lifetime != nil {
		lifetime = p.Route.lifetime
	}
	ctx, cancel := context.WithCancel(lifetime)
	slots := make(chan struct{}, 32)
	go func() {
		for {
			c, err := listener.Accept()
			if err != nil {
				return
			}
			// Reserve the launch's local endpoint until the process exits.
			// A retired route cannot accept new tunnels.
			if ctx.Err() != nil {
				l.failure.Store(new(Changed))
				c.Close()
				continue
			}
			select {
			case slots <- struct{}{}:
				go func() { defer func() { <-slots }(); l.proxyConnect(ctx, c, p.Connect, dial) }()
			default:
				c.Close()
			}
		}
	}()
	return func() {
		cancel()
		_ = listener.Close()
	}
}
func (l *Launch) proxyConnect(ctx context.Context, c net.Conn, allow []string, dial connectDialer) {
	defer c.Close()
	stop := context.AfterFunc(ctx, func() { _ = c.Close() })
	defer stop()
	_ = c.SetDeadline(time.Now().Add(15 * time.Second))
	limit := &io.LimitedReader{R: c, N: 16384}
	reader := bufio.NewReader(limit)
	req, err := http.ReadRequest(reader)
	if err != nil || req.Method != "CONNECT" || req.RequestURI != req.Host || !slices.Contains(allow, req.Host) || req.ContentLength != 0 || len(req.TransferEncoding) > 0 {
		l.failure.Store(new(NotGranted))
		_, _ = io.WriteString(c, "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
		return
	}
	if ctx.Err() != nil {
		return
	}
	upstream, err := dial(ctx, req.Host)
	if err != nil {
		code := networkCode(err)
		l.failure.Store(&code)
		_, _ = io.WriteString(c, "HTTP/1.1 502 "+string(code)+"\r\nConnection: close\r\n\r\n")
		return
	}
	defer upstream.Close()
	stopUpstream := context.AfterFunc(ctx, func() { _ = upstream.Close() })
	defer stopUpstream()
	if ctx.Err() != nil {
		return
	}
	limit.N = 1 << 62
	if _, err = io.WriteString(c, "HTTP/1.1 200 Connection Established\r\n\r\n"); err != nil {
		return
	}
	_ = c.SetDeadline(time.Time{})
	bridge(c, reader, upstream)
}

var systemRoute = &Route{view: NetworkView{NetworkConfig: NetworkConfig{DNS: "system", Egress: "host"}}}

func dialPublic(ctx context.Context, target string) (net.Conn, error) {
	return systemRoute.dial(ctx, target)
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
