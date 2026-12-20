package terminal

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"time"
)

type WidgetSessionMove struct {
	SessionID           string          `json:"session_id"`
	Source              string          `json:"source_widget_id"`
	Destination         string          `json:"destination_widget_id"`
	SourceRevision      int64           `json:"source_revision"`
	DestinationRevision int64           `json:"destination_revision"`
	SourceView          string          `json:"source_view"`
	SourceViewRevision  uint64          `json:"source_view_revision"`
	TargetView          string          `json:"target_view"`
	TargetRevision      uint64          `json:"target_revision"`
	TargetSlot          string          `json:"target_slot"`
	TargetLayout        json.RawMessage `json:"target_layout,omitempty"`
}

type WidgetMoveCommit func(path string, writeViews func(*sql.Tx, []string) error) error

func (m *Manager) MoveWidgetSession(req WidgetSessionMove, commit WidgetMoveCommit) error {
	if req.SessionID == "" || req.Destination == "" || ((req.Source == "" || req.Source == req.Destination) && req.TargetView == "") {
		return errInvalidView
	}
	catalog := m.viewCatalog
	catalog.mu.Lock()
	defer catalog.mu.Unlock()
	if !m.sessionAvailableForInteraction(req.SessionID) || m.isContainerExecSession(req.SessionID) || m.requireSessionProjectScope(req.SessionID, "") != nil {
		return errViewConflict
	}
	if catalog.path == "" {
		return errors.New("terminal view store unavailable")
	}
	changed := make(map[string]TerminalView)
	stage := func(view TerminalView, layout *viewLayoutNode) error {
		raw, err := json.Marshal(layout)
		if err != nil {
			return err
		}
		view.LayoutJSON = string(raw)
		view.Revision = catalog.revision + 1
		view.UpdatedAtMs = max(view.UpdatedAtMs, time.Now().UnixMilli())
		if err = validateView(view); err != nil {
			return err
		}
		changed[view.ID] = view
		return nil
	}
	var sourceID string
	for _, view := range catalog.views {
		if !slices.Contains(viewSessionIDs(view.LayoutJSON), req.SessionID) {
			continue
		}
		sourceID = view.ID
		if viewProjectID(view.Home) != "" || view.ID != req.SourceView || view.Revision != req.SourceViewRevision {
			return errViewConflict
		}
		var root viewLayoutNode
		if err := json.Unmarshal([]byte(view.LayoutJSON), &root); err != nil {
			return err
		}
		result := mapViewPanes(&root, func(node *viewLayoutNode) *viewLayoutNode {
			if node.RediFor == req.SessionID {
				return nil
			}
			if !node.Empty && node.ID == req.SessionID {
				return &viewLayoutNode{Type: "pane", ID: "vacant-" + rand.Text(), Empty: true}
			}
			return node
		})
		if err := stage(view, result); err != nil {
			return err
		}
	}
	if sourceID != req.SourceView {
		return errViewConflict
	}
	var targetMembers []string
	if req.TargetView != "" {
		view, ok := catalog.views[req.TargetView]
		if !ok || viewProjectID(view.Home) != "" || view.Revision != req.TargetRevision || view.ID == sourceID || (view.Home != "" && view.Home != "widget:"+req.Destination) {
			return errViewConflict
		}
		targetMembers = viewSessionIDs(view.LayoutJSON)
		if view.Home == "" && len(targetMembers) == 0 {
			return errViewConflict
		}
		var root viewLayoutNode
		if err := json.Unmarshal([]byte(view.LayoutJSON), &root); err != nil {
			return err
		}
		found := false
		result := mapViewPanes(&root, func(node *viewLayoutNode) *viewLayoutNode {
			if node.Empty && node.ID == req.TargetSlot {
				found = true
				return &viewLayoutNode{Type: "pane", ID: req.SessionID}
			}
			return node
		})
		if len(req.TargetLayout) > 0 {
			proposal := view
			proposal.LayoutJSON = string(req.TargetLayout)
			if found || !slices.Contains(targetMembers, req.TargetSlot) || validateView(proposal) != nil {
				return errInvalidView
			}
			var proposed, original viewLayoutNode
			if err := json.Unmarshal(req.TargetLayout, &proposed); err != nil {
				return err
			}
			if err := json.Unmarshal([]byte(view.LayoutJSON), &original); err != nil {
				return err
			}
			if !isExactPaneDrop(&original, &proposed, req.TargetSlot, req.SessionID) {
				return errInvalidView
			}
			result = &proposed
		} else if !found {
			return errViewConflict
		}
		if err := stage(view, result); err != nil {
			return err
		}
	} else if req.TargetSlot != "" || req.TargetRevision != 0 || len(req.TargetLayout) > 0 {
		return errInvalidView
	}
	err := commit(catalog.path, func(tx *sql.Tx, destinationMembers []string) error {
		for _, id := range targetMembers {
			if !slices.Contains(destinationMembers, id) {
				return errViewConflict
			}
		}
		var revision uint64
		if err := tx.QueryRow("SELECT revision FROM placement_views.terminal_view_catalog WHERE singleton_id=1").Scan(&revision); err != nil {
			return err
		}
		if revision != catalog.revision {
			return errViewConflict
		}
		if len(changed) == 0 {
			return nil
		}
		for _, view := range changed {
			if _, err := tx.Exec("UPDATE placement_views.terminal_views SET layout_json=?, revision=?, updated_at_ms=? WHERE id=?", view.LayoutJSON, view.Revision, view.UpdatedAtMs, view.ID); err != nil {
				return err
			}
		}
		_, err := tx.Exec("UPDATE placement_views.terminal_view_catalog SET revision=? WHERE singleton_id=1", revision+1)
		return err
	})
	if err != nil {
		return err
	}
	if len(changed) > 0 {
		catalog.revision++
		for id, view := range changed {
			catalog.views[id] = view
		}
		m.broadcastTerminalMetadata(TypeID_TERMINAL_VIEWS_CHANGED, catalog.snapshotLocked().forProject(""))
	}
	return nil
}

func isExactPaneDrop(original, next *viewLayoutNode, target, session string) bool {
	if original.Type == "pane" {
		if original.ID != target || original.Empty {
			return false
		}
		inserted := &viewLayoutNode{Type: "pane", ID: session}
		if next.Type == "pane" {
			return reflect.DeepEqual(next, inserted)
		}
		return reflect.DeepEqual(next.First, original) && reflect.DeepEqual(next.Second, inserted) || reflect.DeepEqual(next.Second, original) && reflect.DeepEqual(next.First, inserted)
	}
	if next.Type != "split" || original.ID != next.ID || original.Axis != next.Axis || original.Ratio != next.Ratio {
		return false
	}
	return reflect.DeepEqual(original.First, next.First) && isExactPaneDrop(original.Second, next.Second, target, session) || reflect.DeepEqual(original.Second, next.Second) && isExactPaneDrop(original.First, next.First, target, session)
}
