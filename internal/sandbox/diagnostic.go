package sandbox

import (
	"context"
	"os"
	"path/filepath"
	"sync/atomic"
	"time"
)

type Diagnostic struct {
	Isolated  bool         `json:"isolated"`
	FakeIP    bool         `json:"fake_ip"`
	Resolved  bool         `json:"resolved"`
	Connected bool         `json:"connected"`
	HTTPS     bool         `json:"https"`
	Error     NetworkError `json:"error,omitempty"`
}

type diagnosticState struct{ fake, resolved, connected atomic.Bool }

// Run the same launcher and CONNECT proxy as terminal_exec. This isolated
// control has a fixed destination, no user command, and no conversation grant.
func (n *Network) Diagnose(ctx context.Context, stateDir string, change NetworkChange) (Diagnostic, error) {
	var result Diagnostic
	current := n.Route()
	route, err := n.candidate(change)
	if err != nil {
		return result, err
	}
	if current != n.Route() {
		return result, Changed
	}
	ctx, cancel := context.WithTimeout(ctx, 22*time.Second)
	defer cancel()
	stop := context.AfterFunc(current.lifetime, cancel)
	defer stop()
	route.lifetime = ctx
	route.diagnostic = &diagnosticState{}
	scratch, err := os.MkdirTemp(stateDir, ".network-check-")
	if err != nil {
		return result, Unavailable
	}
	defer os.RemoveAll(scratch)
	dir, err := filepath.EvalSymlinks(scratch)
	if err != nil {
		return result, Unavailable
	}
	p := Policy{Roots: []Root{{Path: dir, Write: true}}, Scratch: dir, Connect: []string{"example.com:443"}, Route: route}
	if p.Probe(ctx, dir) != nil {
		result.Error = "network_isolation_unavailable"
		return result, nil
	}
	result.Isolated = true
	launch, err := p.Prepare(dir, []string{"/usr/bin/curl", "-q", "--head", "--silent", "--fail", "--max-time", "15", "https://example.com/"})
	if err != nil {
		return result, Unavailable
	}
	defer launch.Close()
	if launch.Cmd.Start() != nil {
		result.Error = "network_test_unavailable"
		return result, nil
	}
	launch.Started()
	kill := context.AfterFunc(ctx, func() { _ = launch.Cmd.Process.Kill() })
	defer kill()
	err = launch.Cmd.Wait()
	result.FakeIP = route.diagnostic.fake.Load()
	result.Resolved = route.diagnostic.resolved.Load()
	result.Connected = route.diagnostic.connected.Load()
	result.Error = launch.NetworkError()
	result.HTTPS = err == nil && result.Connected && result.Error == ""
	if current != n.Route() {
		return Diagnostic{}, Changed
	}
	if !result.HTTPS && result.Error == "" {
		result.Error = Unreachable
	}
	return result, nil
}
