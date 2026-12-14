package sandbox

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"syscall"

	yamux "github.com/libp2p/go-yamux/v5"
	"golang.org/x/sys/unix"
)

// The private network namespace only has loopback. The in-namespace proxy
// relays byte streams over one inherited socket; policy and DNS stay outside.
const bridgePath = "/run/flower/proxy"

func init() {
	if len(os.Args) < 3 || os.Args[0] != bridgePath || os.Args[1] != "--flower-connect" {
		return
	}
	if err := runBridge(os.Args[2:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(125)
	}
	os.Exit(0)
}
func runBridge(argv []string) error {
	file := os.NewFile(3, "proxy")
	conn, err := net.FileConn(file)
	file.Close()
	if err != nil {
		return err
	}
	client, err := yamux.Client(conn, nil, nil)
	if err != nil {
		return err
	}
	defer client.Close()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer listener.Close()
	go func() {
		for {
			c, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer c.Close()
				stream, err := client.Open(context.Background())
				if err != nil {
					return
				}
				defer stream.Close()
				bridge(c, c, stream)
			}()
		}
	}()
	cmd := exec.Command(argv[0], argv[1:]...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	cmd.Env = proxyEnv(os.Environ(), listener.Addr().String())
	err = cmd.Run()
	var exit *exec.ExitError
	if errors.As(err, &exit) && exit.ExitCode() >= 0 {
		os.Exit(exit.ExitCode())
	}
	return err
}

func prepare(p Policy, cwd string, argv, env []string, dial connectDialer) (launch *Launch, err error) {
	const bwrap = "/usr/bin/bwrap"
	if _, err := os.Stat(bwrap); err != nil {
		return nil, errors.New("install bubblewrap and enable unprivileged user namespaces")
	}
	cmd := exec.Command(bwrap)
	l := &Launch{Cmd: cmd}
	defer func() {
		if err != nil {
			l.Close()
		}
	}()
	cmd.Env = env
	cmd.Dir = "/"
	args := []string{"--die-with-parent", "--unshare-all", "--unshare-user", "--disable-userns", "--cap-drop", "ALL", "--proc", "/proc", "--dev", "/dev", "--dir", "/tmp", "--dir", "/run"}
	for _, path := range []string{"/usr", "/bin", "/sbin", "/lib", "/lib64", "/etc/ld.so.cache", "/etc/localtime", "/etc/ssl/certs", "/etc/alternatives", "/etc/passwd", "/etc/group"} {
		info, statErr := os.Lstat(path)
		if os.IsNotExist(statErr) {
			continue
		}
		if statErr != nil {
			return nil, statErr
		}
		if info.Mode()&os.ModeSymlink != 0 {
			target, e := os.Readlink(path)
			if e != nil {
				return nil, e
			}
			args = append(args, "--symlink", target, path)
		} else {
			args = append(args, "--ro-bind", path, path)
		}
	}
	if len(p.Connect) > 0 {
		self, e := os.Executable()
		if e != nil {
			return nil, e
		}
		pair, e := unix.Socketpair(unix.AF_UNIX, unix.SOCK_STREAM|unix.SOCK_CLOEXEC, 0)
		if e != nil {
			return nil, e
		}
		cmd.ExtraFiles = append(cmd.ExtraFiles, os.NewFile(uintptr(pair[1]), "relay"))
		f := os.NewFile(uintptr(pair[0]), "host")
		conn, e := net.FileConn(f)
		f.Close()
		if e != nil {
			return nil, e
		}
		server, e := yamux.Server(conn, nil, nil)
		if e != nil {
			conn.Close()
			return nil, e
		}
		l.close = serveProxy(server, p.Connect, dial)
		args = append(args, "--ro-bind", self, bridgePath)
		argv = append([]string{bridgePath, "--flower-connect"}, argv...)
	}
	// Pin every user-controlled mount source, including read-only overlays.
	bind := func(path string, writable, directory bool) error {
		flags := unix.O_PATH | unix.O_NOFOLLOW | unix.O_CLOEXEC
		if directory {
			flags |= unix.O_DIRECTORY
		}
		fd, err := unix.Open(path, flags, 0)
		if err != nil {
			return err
		}
		f := os.NewFile(uintptr(fd), path)
		cmd.ExtraFiles = append(cmd.ExtraFiles, f)
		info, err := f.Stat()
		if err != nil || (!info.IsDir() && !info.Mode().IsRegular()) {
			return errors.New("invalid workspace mount")
		}
		if real, err := os.Readlink(fmt.Sprintf("/proc/self/fd/%d", fd)); err != nil || real != path {
			return errors.New("workspace mount changed")
		}
		flag := "--ro-bind-fd"
		if writable {
			flag = "--bind-fd"
		}
		args = append(args, flag, strconv.Itoa(len(cmd.ExtraFiles)+2), path)
		return nil
	}
	for _, root := range orderedRoots(p) {
		if err := bind(root.Path, root.Write, true); err != nil {
			return nil, err
		}
	}
	hidden, readonly := p.Protected()
	for _, path := range readonly {
		info, e := os.Lstat(path)
		if os.IsNotExist(e) {
			continue
		}
		if e != nil {
			return nil, e
		}
		if err := bind(path, false, info.IsDir()); err != nil {
			return nil, err
		}
	}
	for _, path := range hidden {
		info, e := os.Lstat(path)
		if os.IsNotExist(e) || errors.Is(e, syscall.ENOTDIR) {
			continue
		}
		if e != nil {
			return nil, e
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return nil, errors.New("private workspace entry cannot be a symlink")
		}
		if info.IsDir() {
			args = append(args, "--tmpfs", path, "--remount-ro", path)
		} else {
			args = append(args, "--ro-bind", "/dev/null", path)
		}
	}
	filter, e := seccompFilter()
	if e != nil {
		return nil, e
	}
	cmd.ExtraFiles = append(cmd.ExtraFiles, filter)
	args = append(args, "--remount-ro", "/", "--seccomp", strconv.Itoa(len(cmd.ExtraFiles)+2), "--chdir", cwd, "--")
	cmd.Args = append(append(cmd.Args, args...), argv...)
	return l, nil
}

// Classic BPF: check the native ABI, reject privileged process operations
// and host Unix sockets (including filesystem sockets in a mounted project).
func seccompFilter() (*os.File, error) {
	arch := map[string]uint32{"amd64": unix.AUDIT_ARCH_X86_64, "arm64": unix.AUDIT_ARCH_AARCH64}[runtime.GOARCH]
	if arch == 0 {
		return nil, errors.New("unsupported sandbox architecture")
	}
	const load = unix.BPF_LD | unix.BPF_W | unix.BPF_ABS
	const equal = unix.BPF_JMP | unix.BPF_JEQ | unix.BPF_K
	deny := unix.SockFilter{Code: unix.BPF_RET | unix.BPF_K, K: unix.SECCOMP_RET_ERRNO | uint32(unix.EPERM)}
	filter := []unix.SockFilter{{Code: load, K: 4}, {Code: equal, K: arch, Jt: 1}, deny, {Code: load, K: 0}, {Code: unix.BPF_JMP | unix.BPF_JGE | unix.BPF_K, K: 0x40000000, Jf: 1}, deny}
	for _, nr := range []uint32{unix.SYS_PTRACE, unix.SYS_MOUNT, unix.SYS_UMOUNT2, unix.SYS_SETNS, unix.SYS_UNSHARE, unix.SYS_BPF, unix.SYS_PERF_EVENT_OPEN, unix.SYS_KEYCTL, unix.SYS_ADD_KEY, unix.SYS_REQUEST_KEY, unix.SYS_IO_URING_SETUP, unix.SYS_OPEN_BY_HANDLE_AT, unix.SYS_PROCESS_VM_WRITEV} {
		filter = append(filter, unix.SockFilter{Code: equal, K: nr, Jf: 1}, deny)
	}
	filter = append(filter, unix.SockFilter{Code: equal, K: unix.SYS_SOCKET, Jf: 4}, unix.SockFilter{Code: load, K: 16}, unix.SockFilter{Code: equal, K: unix.AF_INET, Jt: 2}, unix.SockFilter{Code: equal, K: unix.AF_INET6, Jt: 1}, deny, unix.SockFilter{Code: unix.BPF_RET | unix.BPF_K, K: unix.SECCOMP_RET_ALLOW})
	var buf bytes.Buffer
	if err := binary.Write(&buf, binary.NativeEndian, filter); err != nil {
		return nil, err
	}
	r, w, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	_, err = w.Write(buf.Bytes())
	w.Close()
	if err != nil {
		r.Close()
		return nil, err
	}
	return r, nil
}
