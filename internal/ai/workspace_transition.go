package ai

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"sync"
	"sync/atomic"
)

var ErrWorkspaceProcesses = errors.New("workspace_processes_running")

type launchRouteKey struct{}
type releaseLaunchBoundaryKey struct{}

const sandboxRevisionKey = "flower_sandbox_revision"

// Only active effects hold the read lock. A pending human or model decision
// has no lock and expires on any successful change, even a change back.
type workspaceBoundary struct {
	sync.RWMutex
	revision atomic.Uint64
}

func (g *workspaceGrants) boundary(thread string) *workspaceBoundary {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.boundaries == nil {
		g.boundaries = make(map[string]*workspaceBoundary)
	}
	if g.boundaries[thread] == nil {
		g.boundaries[thread] = &workspaceBoundary{}
	}
	return g.boundaries[thread]
}

func (g *workspaceGrants) stamp(b *workspaceBoundary) string {
	return strconv.FormatUint(b.revision.Load(), 10) + "/" + g.network.Route().Revision()
}

func (r *run) workspaceAuthority() string {
	if r.parentPermissionThread != "" {
		return r.parentPermissionThread
	}
	return r.threadID
}

// A process keeps its launch policy until its entire process group has exited.
// Callers hold the boundary lock, so a new launch cannot race this check.
func (s *Service) settleWorkspaceProcesses(ctx context.Context, thread string, owner *workspaceOwner, grants []WorkspaceGrant, stop bool) error {
	manager := s.terminalProcessManager()
	if manager == nil {
		return nil
	}
	var pending []*terminalProcess
	manager.mu.Lock()
	for _, p := range manager.processes {
		if p.threadID != thread && p.permissionThread != thread {
			continue
		}
		if owner != nil && p.owner != *owner {
			continue
		}
		if p.sandboxed && !p.oneShot && !slices.ContainsFunc(p.grants, func(g WorkspaceGrant) bool { return !slices.Contains(grants, g) }) {
			continue
		}
		pending = append(pending, p)
	}
	manager.mu.Unlock()
	for _, p := range pending {
		p.mu.Lock()
		done, err := p.reaped, p.settlementErr
		p.mu.Unlock()
		if err != nil {
			return err
		}
		if done {
			continue
		}
		if !stop {
			return ErrWorkspaceProcesses
		}
		if _, err := p.Terminate(ctx); err != nil {
			return err
		}
	}
	return nil
}
