package sandbox

import (
	"fmt"
	"net"
	"os/exec"
	"strings"
)

func prepare(p Policy, cwd string, argv, env []string, dial connectDialer) (*Launch, error) {
	var policy strings.Builder
	policy.WriteString(`(version 1)
(deny default)
(allow process-exec* process-fork sysctl-read file-read-metadata)
(allow signal (target self))
(allow file-read* file-map-executable
 (literal "/") (subpath "/bin") (subpath "/sbin") (subpath "/usr/bin") (subpath "/usr/sbin")
 (subpath "/usr/lib") (subpath "/usr/libexec") (subpath "/usr/share")
 (subpath "/System/Library") (subpath "/Library/Developer") (subpath "/Applications/Xcode.app/Contents/Developer")
 (subpath "/opt/homebrew/bin") (subpath "/opt/homebrew/opt") (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/lib")
 (subpath "/usr/local/bin") (subpath "/usr/local/lib") (subpath "/usr/local/go")
 (subpath "/private/etc/ssl") (literal "/private/etc/localtime") (subpath "/private/var/db/timezone")
 (literal "/dev/random") (literal "/dev/urandom") (subpath "/dev/fd"))
(allow file-read* file-write-data file-ioctl (literal "/dev/null") (literal "/dev/tty"))
`)
	args := []string{}
	// User paths are parameters, never fragments of Seatbelt syntax.
	rule := func(action, path string) {
		key := fmt.Sprintf("ROOT%d", len(args))
		args = append(args, "-D", key+"="+path)
		fmt.Fprintf(&policy, "(%s (subpath (param \"%s\")))\n", action, key)
	}
	for _, root := range orderedRoots(p) {
		rule("allow file-read* file-map-executable", root.Path)
		if root.Write {
			rule("allow file-write*", root.Path)
		} else {
			rule("deny file-write*", root.Path)
		}
	}
	hidden, readonly := p.Protected()
	for _, path := range readonly {
		rule("deny file-write*", path)
	}
	for _, path := range hidden {
		rule("deny file-read* file-write* file-map-executable", path)
	}
	l := &Launch{}
	if len(p.Connect) > 0 {
		listener, err := net.Listen("tcp4", "127.0.0.1:0")
		if err != nil {
			return nil, err
		}
		l.close = serveProxy(listener, p.Connect, dial)
		fmt.Fprintf(&policy, "(allow network-outbound (remote tcp \"localhost:%d\"))\n", listener.Addr().(*net.TCPAddr).Port)
		env = proxyEnv(env, listener.Addr().String())
	}
	args = append(args, "-p", policy.String())
	args = append(args, argv...)
	l.Cmd = exec.Command("/usr/bin/sandbox-exec", args...)
	l.Cmd.Dir = cwd
	l.Cmd.Env = env
	return l, nil
}
