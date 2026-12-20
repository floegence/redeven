package terminal

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"strings"

	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
)

const (
	TypeID_TERMINAL_VIEW_LIST     uint32 = 2024
	TypeID_TERMINAL_VIEW_PUT      uint32 = 2025
	TypeID_TERMINAL_VIEW_DELETE   uint32 = 2026
	TypeID_TERMINAL_VIEWS_CHANGED uint32 = 2027
	TypeID_TERMINAL_VIEWS_UPDATE  uint32 = 2028
)

func (m *Manager) EnablePersistentViews(path string) error {
	catalog, err := openViewCatalog(path)
	if err != nil {
		return err
	}
	_, _, err = catalog.releaseSessionPanes(func(id string) bool {
		_, exists := m.term.GetSession(id)
		return !exists
	}, false)
	if err != nil {
		_ = catalog.Close()
		return err
	}
	previous := m.viewCatalog
	m.viewCatalog = catalog
	return previous.Close()
}

type terminalViewListReq struct {
	ProjectID string `json:"project_id,omitempty"`
}

type terminalViewPutReq struct {
	ProjectID    string `json:"project_id,omitempty"`
	Home         string `json:"home,omitempty"`
	ID           string `json:"id"`
	Name         string `json:"name"`
	LayoutJSON   string `json:"layout_json"`
	BaseRevision uint64 `json:"base_revision"`
}
type terminalViewsUpdateReq struct {
	ProjectID string               `json:"project_id,omitempty"`
	Changes   []terminalViewChange `json:"changes"`
}

type terminalViewDeleteReq struct {
	ProjectID    string `json:"project_id,omitempty"`
	ID           string `json:"id"`
	BaseRevision uint64 `json:"base_revision"`
}

func IsViewConflict(err error) bool { return errors.Is(err, errViewConflict) }
func IsInvalidView(err error) bool  { return errors.Is(err, errInvalidView) }

func (m *Manager) updateSessionViews(projectID string, changes []terminalViewChange) (TerminalViewSnapshot, error) {
	catalog := m.viewCatalog
	catalog.mu.Lock()
	defer catalog.mu.Unlock()
	if len(changes) > terminalViewLimit {
		return TerminalViewSnapshot{}, errInvalidView
	}
	for _, change := range changes {
		home := change.Home
		if previous, exists := catalog.views[change.ID]; exists {
			home = previous.Home
		}
		if viewProjectID(home) != projectID {
			return TerminalViewSnapshot{}, errViewConflict
		}
	}
	snapshot, err := catalog.updateLocked(changes, func(id string) bool {
		return m.sessionAvailableForInteraction(id) && !m.isContainerExecSession(id) && m.requireSessionProjectScope(id, projectID) == nil
	})
	if err != nil {
		return TerminalViewSnapshot{}, err
	}
	return snapshot.forProject(projectID), nil
}

func viewRPCError(err error) error {
	code := uint32(500)
	message := "terminal view operation failed"
	switch {
	case errors.Is(err, errInvalidView):
		code = 400
		message = err.Error()
	case errors.Is(err, errViewConflict):
		code = 409
		message = err.Error()
	case errors.Is(err, errViewNotFound):
		code = 404
		message = err.Error()
	}
	return &sessionrpc.Error{Code: code, Message: message}
}
func registerTerminalViewRPCs(m *Manager, r *sessionrpc.Router, meta *session.Meta, gate *accessgate.Gate) {
	authorize := func(ctx context.Context, projectID string, read bool) error {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return err
		}
		if strings.TrimSpace(projectID) != projectID || !m.projectScopeAllowed(ctx, meta, projectID, read) {
			return &sessionrpc.Error{Code: 404, Message: "project terminal scope not found"}
		}
		return nil
	}
	update := func(ctx context.Context, projectID string, changes []terminalViewChange) (*TerminalViewSnapshot, error) {
		if err := authorize(ctx, projectID, false); err != nil {
			return nil, err
		}
		snapshot, err := m.updateSessionViews(projectID, changes)
		if err != nil {
			return nil, viewRPCError(err)
		}
		m.broadcastTerminalMetadata(TypeID_TERMINAL_VIEWS_CHANGED, snapshot)
		return &snapshot, nil
	}
	accessgate.RegisterTyped[terminalViewListReq, TerminalViewSnapshot](r, TypeID_TERMINAL_VIEW_LIST, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalViewListReq) (*TerminalViewSnapshot, error) {
		projectID := ""
		if req != nil {
			projectID = req.ProjectID
		}
		if err := authorize(ctx, projectID, true); err != nil {
			return nil, err
		}
		snapshot := m.viewCatalog.Snapshot().forProject(projectID)
		return &snapshot, nil
	})
	accessgate.RegisterTyped[terminalViewsUpdateReq, TerminalViewSnapshot](r, TypeID_TERMINAL_VIEWS_UPDATE, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalViewsUpdateReq) (*TerminalViewSnapshot, error) {
		if req == nil {
			return nil, viewRPCError(errInvalidView)
		}
		return update(ctx, req.ProjectID, req.Changes)
	})
	accessgate.RegisterTyped[terminalViewPutReq, TerminalViewSnapshot](r, TypeID_TERMINAL_VIEW_PUT, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalViewPutReq) (*TerminalViewSnapshot, error) {
		if req == nil {
			return nil, viewRPCError(errInvalidView)
		}
		return update(ctx, req.ProjectID, []terminalViewChange{{ID: req.ID, Name: req.Name, Home: req.Home, LayoutJSON: req.LayoutJSON, BaseRevision: req.BaseRevision}})
	})
	accessgate.RegisterTyped[terminalViewDeleteReq, TerminalViewSnapshot](r, TypeID_TERMINAL_VIEW_DELETE, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalViewDeleteReq) (*TerminalViewSnapshot, error) {
		if req == nil {
			return nil, viewRPCError(errInvalidView)
		}
		return update(ctx, req.ProjectID, []terminalViewChange{{ID: req.ID, BaseRevision: req.BaseRevision, Delete: true}})
	})
}

func (c *viewCatalog) closeSessionPane(sessionID string, removeSplit bool) (TerminalViewSnapshot, bool, error) {
	return c.releaseSessionPanes(func(id string) bool { return id == sessionID }, removeSplit)
}

func (c *viewCatalog) releaseSessionPanes(shouldRelease func(string) bool, removeSplit bool) (TerminalViewSnapshot, bool, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	var changes []terminalViewChange
	for _, view := range c.views {
		var root viewLayoutNode
		if err := json.Unmarshal([]byte(view.LayoutJSON), &root); err != nil {
			return TerminalViewSnapshot{}, false, err
		}
		changed := false
		next := mapViewPanes(&root, func(pane *viewLayoutNode) *viewLayoutNode {
			if pane.RediFor != "" {
				if shouldRelease(pane.RediFor) {
					return nil
				}
				return pane
			}
			if pane.Empty || !shouldRelease(pane.ID) {
				return pane
			}
			changed = true
			if removeSplit && root.Type == "split" {
				return nil
			}
			return &viewLayoutNode{Type: "pane", ID: "vacant-" + rand.Text(), Empty: true}
		})
		if !changed {
			continue
		}
		if next == nil {
			next = &viewLayoutNode{Type: "pane", ID: "vacant-" + rand.Text(), Empty: true}
		}
		raw, err := json.Marshal(next)
		if err != nil {
			return TerminalViewSnapshot{}, false, err
		}
		changes = append(changes, terminalViewChange{ID: view.ID, Name: view.Name, LayoutJSON: string(raw), BaseRevision: view.Revision})
	}
	if len(changes) == 0 {
		return c.snapshotLocked().forProject(""), false, nil
	}
	snapshot, err := c.updateLocked(changes, nil)
	if err != nil {
		return TerminalViewSnapshot{}, false, err
	}
	// A live close touches exactly one owning view, even for its last pane.
	// Only startup reconciliation can touch several, before any subscribers.
	if len(changes) != 1 {
		return TerminalViewSnapshot{}, true, nil
	}
	owner := c.views[changes[0].ID]
	return snapshot.forProject(viewProjectID(owner.Home)), true, nil
}
