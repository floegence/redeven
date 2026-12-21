package terminal

import (
	"context"
	"errors"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/floegence/redeven/internal/session"
)

// SharedShell returns exactly the live shell in the authorized catalog scope.
// A program session (including a group agent) must never be treated as a shell.
func (m *Manager) SharedShell(ctx context.Context, meta *session.Meta, project, id string) (*termgo.Session, error) {
	s, writable, err := m.SharedTerminal(ctx, meta, project, id)
	if err != nil || !writable {
		return nil, ErrSessionNotFound
	}
	if pid, _ := s.ProgramObservation(); pid != 0 {
		return nil, ErrSessionNotFound
	}
	return s, nil
}

// SharedTerminal accepts ordinary shells and registered group launchers only.
// Terminal titles and screen contents never establish this authority.
func (m *Manager) SharedTerminal(ctx context.Context, meta *session.Meta, project, id string) (*termgo.Session, bool, error) {
	if meta == nil || !meta.CanRead || !session.AllowsProcessLaunch(meta) {
		return nil, false, ErrSessionNotFound
	}
	if exec, err := m.authorizeSessionInteraction(meta, id); err != nil || exec {
		return nil, false, ErrSessionNotFound
	}
	if project != "" && !m.projectScopeAllowed(ctx, meta, project, false) {
		return nil, false, ErrSessionNotFound
	}
	if err := m.requireSessionProjectScope(id, project); err != nil {
		return nil, false, ErrSessionNotFound
	}
	s, ok := m.term.GetSession(id)
	if !ok || !s.IsActive() || m.sessionHidden(id) {
		return nil, false, ErrSessionNotFound
	}
	m.mu.Lock()
	registered := m.agentSessions[id] != nil && m.agentSessions[id].launched
	m.mu.Unlock()
	if registered {
		return s, true, nil
	}
	if pid, _ := s.ProgramObservation(); pid != 0 {
		return nil, false, ErrSessionNotFound
	}
	return s, true, nil
}

// CreateSharedShell uses the ordinary workload, directory and lifecycle paths.
// No UI attachment is created and no model-provided geometry is accepted.
func (m *Manager) CreateSharedShell(ctx context.Context, meta *session.Meta, project, title, cwd string) (*termgo.Session, error) {
	if meta == nil || !meta.CanRead || !session.AllowsProcessLaunch(meta) {
		return nil, ErrSessionNotFound
	}
	group := DefaultTerminalGroupID
	if project != "" {
		if !m.projectScopeAllowed(ctx, meta, project, false) {
			return nil, ErrSessionNotFound
		}
		groups := m.GroupCatalogSnapshotForProject(project).Groups
		if len(groups) == 0 {
			return nil, errors.New("create a terminal group in this project first")
		}
		group = groups[0].ID
	}
	s, err := m.createGroupTerminalForProject(ctx, meta, project, group, title, cwd, false)
	if err != nil {
		return nil, err
	}
	geometry := s.CanonicalGeometry()
	if err = m.term.ActivateSessionContext(ctx, s.ID, geometry.Cols, geometry.Rows); err != nil {
		return nil, errors.Join(err, m.DeleteSession(s.ID))
	}
	return s, nil
}

// SharedTerminalCandidate is display metadata, never an access handle.
type SharedTerminalCandidate struct {
	ID, Title string
	Keyboard  bool
}

// SharedTerminalCandidates lists only live, visible sessions in the caller's scope.
// Each selection still goes through SharedTerminal at reservation and grant.
func (m *Manager) SharedTerminalCandidates(ctx context.Context, meta *session.Meta, project string) []SharedTerminalCandidate {
	var targets []SharedTerminalCandidate
	for _, candidate := range m.term.ListSessions() {
		if ctx.Err() != nil {
			return nil
		}
		if candidate == nil || m.sessionHidden(candidate.ID) {
			continue
		}
		if shell, keyboard, err := m.SharedTerminal(ctx, meta, project, candidate.ID); err == nil && shell == candidate {
			targets = append(targets, SharedTerminalCandidate{ID: shell.ID, Title: shell.GetName(), Keyboard: keyboard})
		}
	}
	return targets
}
