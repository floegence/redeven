package terminal

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"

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

type terminalViewPutReq struct {
	Home         string `json:"home,omitempty"`
	ID           string `json:"id"`
	Name         string `json:"name"`
	LayoutJSON   string `json:"layout_json"`
	BaseRevision uint64 `json:"base_revision"`
}
type terminalViewsUpdateReq struct {
	Changes []terminalViewChange `json:"changes"`
}

type terminalViewDeleteReq struct {
	ID           string `json:"id"`
	BaseRevision uint64 `json:"base_revision"`
}

func IsViewConflict(err error) bool { return errors.Is(err, errViewConflict) }
func IsInvalidView(err error) bool  { return errors.Is(err, errInvalidView) }

func (m *Manager) updateSessionViews(changes []terminalViewChange) (TerminalViewSnapshot, error) {
	catalog := m.viewCatalog
	catalog.mu.Lock()
	defer catalog.mu.Unlock()
	return catalog.updateLocked(changes, func(id string) bool {
		return m.sessionAvailableForInteraction(id) && !m.isContainerExecSession(id)
	})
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
	accessgate.RegisterTyped[struct{}, TerminalViewSnapshot](r, TypeID_TERMINAL_VIEW_LIST, gate, meta, accessgate.RPCAccessProtected, func(context.Context, *struct{}) (*TerminalViewSnapshot, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		snapshot := m.viewCatalog.Snapshot()
		return &snapshot, nil
	})
	accessgate.RegisterTyped[terminalViewsUpdateReq, TerminalViewSnapshot](r, TypeID_TERMINAL_VIEWS_UPDATE, gate, meta, accessgate.RPCAccessProtected, func(_ context.Context, req *terminalViewsUpdateReq) (*TerminalViewSnapshot, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		if req == nil {
			return nil, viewRPCError(errInvalidView)
		}
		snapshot, err := m.updateSessionViews(req.Changes)
		if err != nil {
			return nil, viewRPCError(err)
		}
		m.broadcastTerminalMetadata(TypeID_TERMINAL_VIEWS_CHANGED, snapshot)
		return &snapshot, nil
	})

	accessgate.RegisterTyped[terminalViewPutReq, TerminalViewSnapshot](r, TypeID_TERMINAL_VIEW_PUT, gate, meta, accessgate.RPCAccessProtected, func(_ context.Context, req *terminalViewPutReq) (*TerminalViewSnapshot, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		if req == nil {
			return nil, viewRPCError(errInvalidView)
		}
		snapshot, err := m.updateSessionViews([]terminalViewChange{{ID: req.ID, Name: req.Name, Home: req.Home, LayoutJSON: req.LayoutJSON, BaseRevision: req.BaseRevision}})
		if err != nil {
			return nil, viewRPCError(err)
		}
		m.broadcastTerminalMetadata(TypeID_TERMINAL_VIEWS_CHANGED, snapshot)
		return &snapshot, nil
	})
	accessgate.RegisterTyped[terminalViewDeleteReq, TerminalViewSnapshot](r, TypeID_TERMINAL_VIEW_DELETE, gate, meta, accessgate.RPCAccessProtected, func(_ context.Context, req *terminalViewDeleteReq) (*TerminalViewSnapshot, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		if req == nil {
			return nil, viewRPCError(errInvalidView)
		}
		if err := m.viewCatalog.Delete(req.ID, req.BaseRevision); err != nil {
			return nil, viewRPCError(err)
		}
		snapshot := m.viewCatalog.Snapshot()
		m.broadcastTerminalMetadata(TypeID_TERMINAL_VIEWS_CHANGED, snapshot)
		return &snapshot, nil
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
		raw, err := json.Marshal(next)
		if err != nil {
			return TerminalViewSnapshot{}, false, err
		}
		changes = append(changes, terminalViewChange{ID: view.ID, Name: view.Name, LayoutJSON: string(raw), BaseRevision: view.Revision})
	}
	if len(changes) == 0 {
		return c.snapshotLocked(), false, nil
	}
	snapshot, err := c.updateLocked(changes, nil)
	return snapshot, err == nil, err
}
