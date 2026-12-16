package sandbox

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestConnectPolicy(t *testing.T) {
	for _, target := range []string{"*", "example.com", "localhost:80", "127.0.0.1:8080", "x..y:443", "a.b:0", "a.b:65536", "https://example.com:443", "user@example.com:80"} {
		if ValidateDestination(target) == nil {
			t.Fatal(target)
		}
	}
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "169.254.169.254", "::1", "::ffff:192.168.0.1", "fc00::1", "100.64.1.2"} {
		if publicIP(netip.MustParseAddr(ip)) {
			t.Fatal(ip)
		}
	}
	if ValidateDestination("example.com:443") != nil || !publicIP(netip.MustParseAddr("1.1.1.1")) {
		t.Fatal("public destination")
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	closeProxy := new(Launch).serveProxy(listener, Policy{Connect: []string{"example.com:443"}}, dialPublic)
	defer closeProxy()
	conn, err := net.DialTimeout("tcp", listener.Addr().String(), time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(time.Second))
	fmt.Fprint(conn, "CONNECT other.example:443 HTTP/1.1\r\nHost: other.example:443\r\n\r\n")
	line, err := bufio.NewReader(conn).ReadString('\n')
	if err != nil || !strings.Contains(line, "403") {
		t.Fatal(line, err)
	}
}

func TestConnectForwarding(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	client, proxy := net.Pipe()
	defer client.Close()
	upstream, server := net.Pipe()
	defer server.Close()
	client.SetDeadline(time.Now().Add(3 * time.Second))
	server.SetDeadline(time.Now().Add(3 * time.Second))
	done := make(chan struct{})
	go func() {
		defer close(done)
		new(Launch).proxyConnect(ctx, proxy, []string{"example.com:443"}, func(_ context.Context, target string) (net.Conn, error) {
			if target != "example.com:443" {
				t.Errorf("unexpected destination %q", target)
			}
			return upstream, nil
		})
	}()
	fmt.Fprint(client, "CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\nping")
	reader := bufio.NewReader(client)
	line, err := reader.ReadString('\n')
	if err != nil || !strings.Contains(line, "200") {
		t.Fatal(line, err)
	}
	_, _ = reader.ReadString('\n')
	data := make([]byte, 4)
	if _, err = io.ReadFull(server, data); err != nil || string(data) != "ping" {
		t.Fatal(err, string(data))
	}
	fmt.Fprint(server, "pong")
	if _, err = io.ReadFull(reader, data); err != nil || string(data) != "pong" {
		t.Fatal(err, string(data))
	}
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("proxy did not stop")
	}
	if _, err = server.Read(data); err != io.EOF {
		t.Fatal("upstream not closed", err)
	}
}

func TestNativeWorkspace(t *testing.T) {
	if os.Getenv("FLOWER_NATIVE_SANDBOX_TEST") != "1" {
		t.Skip("requires a native host with sandbox support")
	}
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	project, scratch, ro := filepath.Join(root, `project ("demo")`), filepath.Join(root, "scratch"), filepath.Join(root, "library")
	for _, dir := range []string{project, scratch, ro, filepath.Join(project, ".git")} {
		if err := os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	for _, file := range []string{"outside", "library/input", filepath.Base(project) + "/.env", filepath.Base(project) + "/.git/config"} {
		if err := os.WriteFile(filepath.Join(root, file), []byte("fixture\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(filepath.Join(root, "outside"), filepath.Join(project, "link")); err != nil {
		t.Fatal(err)
	}
	p := Policy{Roots: []Root{{project, true}, {scratch, true}, {ro, false}}, Scratch: scratch}
	t.Setenv("FLOWER_TEST_PRIVATE", "private")
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	for _, online := range []bool{false, true} {
		if online {
			p.Connect = []string{"example.com:443"}
		}
		cmd := `set -eu
  test -z "${FLOWER_TEST_PRIVATE:-}"
  test "$HOME" = "$FLOWER_SCRATCH_DIR"
  echo ok > result
  echo child | /bin/sh -c 'cat > "$TMPDIR/child"'
  test "$(cat "$1/input")" = fixture
  if (echo no > "$1/output") 2>/dev/null; then exit 41; fi
  if (echo no > ../outside) 2>/dev/null; then exit 42; fi
  if (echo no > .git/config) 2>/dev/null; then exit 43; fi
  for file in ../outside link .env; do if cat "$file" 2>/dev/null | grep fixture; then exit 44; fi; done
  if (echo no > /dev/tcp/127.0.0.1/"$2") 2>/dev/null; then exit 45; fi
  if [ "$3" = true ]; then
   proxy=${HTTPS_PROXY##*:}; exec 5<>"/dev/tcp/127.0.0.1/$proxy"
   printf 'CONNECT other.example:443 HTTP/1.1\r\nHost: other.example:443\r\n\r\n' >&5
   read -r -t 3 line <&5; [[ "$line" = *403* ]]
   if [ "$4" = 1 ]; then
    exec 6<>"/dev/tcp/127.0.0.1/$proxy"
    printf 'CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n' >&6
    read -r -t 15 line <&6; [[ "$line" = *200* ]]
   fi
  fi
  echo verified`
		l, err := p.Prepare(project, []string{"/bin/bash", "-c", cmd, "bash", ro, fmt.Sprint(listener.Addr().(*net.TCPAddr).Port), fmt.Sprint(online), os.Getenv("FLOWER_PUBLIC_CONNECT_TEST")})
		if err != nil {
			t.Fatal(err)
		}
		output, err := l.Cmd.CombinedOutput()
		l.Close()
		if err != nil || !strings.Contains(string(output), "verified") {
			t.Fatalf("online=%t: %v: %s", online, err, output)
		}
		if err = p.Probe(t.Context(), project); err != nil {
			t.Fatal(err)
		}
	}
	for path, want := range map[string]string{"outside": "fixture\n", filepath.Base(project) + "/result": "ok\n", "scratch/child": "child\n"} {
		data, err := os.ReadFile(filepath.Join(root, path))
		if err != nil || string(data) != want {
			t.Fatal(path, err)
		}
	}
}

// Exercise the actual loopback listener and (on Linux) namespace bridge with
// a deterministic upstream. Only the final public TCP dial is substituted.
func TestNativeProxy(t *testing.T) {
	if os.Getenv("FLOWER_NATIVE_SANDBOX_TEST") != "1" {
		t.Skip("requires a native host with sandbox support")
	}
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	p := Policy{Roots: []Root{{dir, true}}, Scratch: dir, Connect: []string{"example.com:443"}}
	dial := func(ctx context.Context, target string) (net.Conn, error) {
		if target != "example.com:443" {
			t.Errorf("unexpected target %q", target)
			return nil, errDestination
		}
		client, server := net.Pipe()
		go func() {
			defer server.Close()
			server.SetDeadline(time.Now().Add(5 * time.Second))
			input, err := bufio.NewReader(server).ReadString('\n')
			if err == nil && input == "ping\n" {
				fmt.Fprintln(server, "pong")
			}
		}()
		return client, nil
	}
	command := `set -eu
 proxy=${HTTPS_PROXY##*:}; exec 5<>"/dev/tcp/127.0.0.1/$proxy"
 printf 'CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\nping\n' >&5
 read -r -t 5 status <&5; [[ "$status" = *200* ]]
 read -r -t 5 header <&5
 read -r -t 5 result <&5; [[ "$result" = pong ]]`
	launch, err := prepare(p, dir, []string{"/bin/bash", "-c", command}, []string{"PATH=/bin:/usr/bin", "HOME=" + dir}, dial)
	if err != nil {
		t.Fatal(err)
	}
	defer launch.Close()
	if output, err := launch.Cmd.CombinedOutput(); err != nil {
		t.Fatalf("proxy: %v %s", err, output)
	}
}
