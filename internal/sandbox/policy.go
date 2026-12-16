// Package sandbox applies Flower workspace permissions to a single process tree.
package sandbox

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"time"
)

type Root struct {
	Path  string
	Write bool
}
type Policy struct {
	Route   *Route `json:"-"`
	Roots   []Root
	Scratch string
	Connect []string
}

// Protections apply at each granted root, including additional directories.
var privateNames = []string{".env", ".env.local", ".env.production", ".env.development", ".npmrc", ".netrc", ".pypirc", ".git-credentials", ".ssh", ".gnupg", ".aws", ".kube", ".docker", ".config", ".redeven", ".git/config", ".git/hooks"}
var readOnlyNames = []string{".mcp-owner", ".git", ".agents", ".codex", ".claude", ".vscode", ".idea"}

func (p Policy) Protected() (hidden, readonly []string) {
	for _, root := range p.Roots {
		for _, name := range privateNames {
			hidden = append(hidden, filepath.Join(root.Path, name))
		}
		for _, name := range readOnlyNames {
			readonly = append(readonly, filepath.Join(root.Path, name))
		}
	}
	return hidden, readonly
}

func within(path, root string) bool {
	rel, err := filepath.Rel(root, path)
	return err == nil && filepath.IsLocal(rel)
}

func (p Policy) Validate(cwd string) error {
	var scratch, working bool
	if len(p.Roots) > 64 {
		return errors.New("too many workspace roots")
	}
	for _, root := range p.Roots {
		real, err := filepath.EvalSymlinks(root.Path)
		if err != nil || !filepath.IsAbs(root.Path) || real != root.Path || root.Path == "/" || strings.ContainsAny(root.Path, "\x00\r\n") {
			return errors.New("workspace root unavailable or changed")
		}
		st, err := os.Stat(real)
		if err != nil || !st.IsDir() {
			return errors.New("workspace directory unavailable")
		}
		if real == p.Scratch && root.Write {
			scratch = true
		}
		if within(cwd, real) {
			working = true
		}
	}
	if !scratch || !working {
		return errors.New("workspace requires an authorized directory and private scratch")
	}
	for _, host := range p.Connect {
		if err := ValidateDestination(host); err != nil {
			return err
		}
	}
	return nil
}

// Launch owns the setup descriptors and the lifetime of the outbound proxy.
// The caller closes descriptors after Start, and closes the launch after Wait.
type Launch struct {
	failure atomic.Pointer[NetworkError]
	Cmd     *exec.Cmd
	close   func()
}

func (l *Launch) NetworkError() NetworkError {
	if l != nil {
		if code := l.failure.Load(); code != nil {
			return *code
		}
	}
	return ""
}

func (l *Launch) Started() {
	if l != nil {
		for _, f := range l.Cmd.ExtraFiles {
			_ = f.Close()
		}
		l.Cmd.ExtraFiles = nil
	}
}
func (l *Launch) Close() {
	if l != nil {
		l.Started()
		if l.close != nil {
			l.close()
			l.close = nil
		}
	}
}

func (p Policy) Prepare(cwd string, argv []string) (*Launch, error) {
	return p.PrepareWithEnv(cwd, argv, nil)
}

var variableName = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]*$`)

// Apply explicitly configured MCP variables only after isolation. The launcher
// sees inert variable names. Values never appear in arguments or shell text.
func (p Policy) PrepareWithEnv(cwd string, argv []string, variables map[string]string) (*Launch, error) {
	if err := p.Validate(cwd); err != nil {
		return nil, err
	}
	if len(argv) == 0 || !filepath.IsAbs(argv[0]) {
		return nil, errors.New("workspace executable must be absolute")
	}
	// Never load a login shell or inherit the runtime's environment, sockets or tokens.
	env := []string{"PATH=/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin", "LANG=en_US.UTF-8", "TERM=xterm-256color", "HOME=" + p.Scratch, "TMPDIR=" + p.Scratch, "TMP=" + p.Scratch, "TEMP=" + p.Scratch, "XDG_CACHE_HOME=" + filepath.Join(p.Scratch, ".cache"), "FLOWER_SCRATCH_DIR=" + p.Scratch, "GIT_TERMINAL_PROMPT=0", "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null", "GIT_OPTIONAL_LOCKS=0"}
	if len(variables) != 0 {
		var script strings.Builder
		for name, value := range variables {
			if !variableName.MatchString(name) || strings.HasPrefix(name, "FLOWER_") || slices.ContainsFunc(env, func(item string) bool { return strings.HasPrefix(item, name+"=") }) {
				return nil, errors.New("invalid or reserved workspace environment variable")
			}
			slot := fmt.Sprintf("FLOWER_VAR_%d", len(env))
			env = append(env, slot+"="+value)
			fmt.Fprintf(&script, "export %s=\"$%s\"\nunset %s\n", name, slot, slot)
		}
		script.WriteString(`exec "$@"`)
		argv = append([]string{"/bin/sh", "-ec", script.String(), "flower-mcp"}, argv...)
	}
	dial := dialPublic
	if p.Route != nil {
		dial = p.Route.dial
	}
	l, err := prepare(p, cwd, argv, env, dial)
	if err != nil {
		return nil, fmt.Errorf("workspace sandbox unavailable: %w", err)
	}
	return l, nil
}

// Probe only a fixed command with the actual policy. Never probe by running a
// user's command, or infer whether it ran from an exit code or stderr.
func (p Policy) Probe(ctx context.Context, cwd string) error {
	l, err := p.Prepare(cwd, []string{"/usr/bin/true"})
	if err != nil {
		return err
	}
	defer l.Close()
	if err = ctx.Err(); err != nil {
		return err
	}
	if err = l.Cmd.Start(); err != nil {
		return err
	}
	l.Started()
	stop := context.AfterFunc(ctx, func() { _ = l.Cmd.Process.Kill() })
	defer stop()
	timer := time.AfterFunc(5*time.Second, func() { _ = l.Cmd.Process.Kill() })
	defer timer.Stop()
	if err = l.Cmd.Wait(); err != nil {
		return fmt.Errorf("workspace sandbox unavailable on this runtime (%w)", err)
	}
	return nil
}

func orderedRoots(p Policy) []Root {
	roots := slices.Clone(p.Roots)
	slices.SortStableFunc(roots, func(a, b Root) int { return len(a.Path) - len(b.Path) })
	return roots
}
