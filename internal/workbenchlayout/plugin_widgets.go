package workbenchlayout

import (
	"context"
	"errors"
	"strings"
	"time"
)

// OpenAppRequest persists product placement only. ReDevPlugin independently
// authorizes every live surface opened from this target.
type OpenAppRequest struct {
	State    WidgetStateData         `json:"state"`
	Viewport OpenPreviewViewportHint `json:"viewport,omitempty"`
}

type OpenAppResponse struct {
	WidgetID    string      `json:"widget_id"`
	Created     bool        `json:"created"`
	Snapshot    Snapshot    `json:"snapshot"`
	WidgetState WidgetState `json:"widget_state"`
}

func (s *Service) OpenApp(ctx context.Context, req OpenAppRequest) (OpenAppResponse, error) {
	if s == nil || s.store == nil {
		return OpenAppResponse{}, errors.New("workbench layout service not initialized")
	}
	result, event, err := s.store.openApp(ctx, req)
	if err == nil {
		s.broadcast(event)
	}
	return result, err
}

func (s *Service) RemoveAppWidgets(ctx context.Context, appInstanceID string) (Snapshot, error) {
	if s == nil || s.store == nil {
		return Snapshot{}, errors.New("workbench layout service not initialized")
	}
	appInstanceID = strings.TrimSpace(appInstanceID)
	if appInstanceID == "" {
		return Snapshot{}, &ValidationError{Message: "app_instance_id is required"}
	}
	snapshot, event, err := s.store.removeAppWidgets(ctx, appInstanceID)
	if err == nil {
		s.broadcast(event)
	}
	return snapshot, err
}

func (s *Store) openApp(ctx context.Context, req OpenAppRequest) (OpenAppResponse, Event, error) {
	state, err := normalizeWidgetStateData(WidgetTypeApp, req.State)
	if err != nil {
		return OpenAppResponse{}, Event{}, err
	}
	now := time.Now().UnixMilli()
	if req.Viewport.DefaultWidth == 0 {
		req.Viewport.DefaultWidth = 1120
	}
	if req.Viewport.DefaultHeight == 0 {
		req.Viewport.DefaultHeight = 760
	}
	hint, err := normalizeOpenPreviewViewportHint(req.Viewport, now)
	if err != nil {
		return OpenAppResponse{}, Event{}, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return OpenAppResponse{}, Event{}, err
	}
	defer func() { _ = tx.Rollback() }()
	current, err := snapshotTx(ctx, tx)
	if err != nil {
		return OpenAppResponse{}, Event{}, err
	}
	for _, existing := range current.WidgetStates {
		if existing.WidgetType != WidgetTypeApp || existing.State.AppInstanceID != state.AppInstanceID || existing.State.SurfaceID != state.SurfaceID {
			continue
		}
		if existing.State.AppID != state.AppID {
			return OpenAppResponse{}, Event{}, &ValidationError{Message: "app target identity does not match the placed component"}
		}
		// A delayed launch must never roll a newer saved revision backwards.
		if existing.State.ExpectedManagementRevision > state.ExpectedManagementRevision || widgetStateDataEqual(existing.State, state) {
			if err := tx.Commit(); err != nil {
				return OpenAppResponse{}, Event{}, err
			}
			return OpenAppResponse{WidgetID: existing.WidgetID, Snapshot: current, WidgetState: existing}, Event{}, nil
		}
		existing.State, existing.Revision, existing.UpdatedAtUnixMs = state, existing.Revision+1, now
		event, err := upsertWidgetStateTx(ctx, tx, existing)
		if err != nil {
			return OpenAppResponse{}, Event{}, err
		}
		snapshot, err := snapshotTx(ctx, tx)
		if err != nil {
			return OpenAppResponse{}, Event{}, err
		}
		if err := tx.Commit(); err != nil {
			return OpenAppResponse{}, Event{}, err
		}
		return OpenAppResponse{WidgetID: existing.WidgetID, Snapshot: snapshot, WidgetState: existing}, event, nil
	}
	widget, err := newWorkbenchWidget(current.Widgets, hint, now, WidgetTypeApp)
	if err != nil {
		return OpenAppResponse{}, Event{}, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO workbench_layout_widgets(widget_id, widget_type, x, y, width, height, z_index, created_at_unix_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, widget.WidgetID, widget.WidgetType, widget.X, widget.Y, widget.Width, widget.Height, widget.ZIndex, widget.CreatedAtUnixMs)
	if err != nil {
		return OpenAppResponse{}, Event{}, err
	}
	widgetState := WidgetState{WidgetID: widget.WidgetID, WidgetType: WidgetTypeApp, Revision: 1, UpdatedAtUnixMs: now, State: state}
	if err := upsertWidgetStateRowTx(ctx, tx, widgetState); err != nil {
		return OpenAppResponse{}, Event{}, err
	}
	snapshot, event, err := commitWidgetLayoutTx(ctx, tx, current.Revision, now)
	if err != nil {
		return OpenAppResponse{}, Event{}, err
	}
	return OpenAppResponse{WidgetID: widget.WidgetID, Created: true, Snapshot: snapshot, WidgetState: widgetState}, event, nil
}

func (s *Store) removeAppWidgets(ctx context.Context, appInstanceID string) (Snapshot, Event, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Snapshot{}, Event{}, err
	}
	defer func() { _ = tx.Rollback() }()
	current, err := snapshotTx(ctx, tx)
	if err != nil {
		return Snapshot{}, Event{}, err
	}
	var ids []string
	for _, state := range current.WidgetStates {
		if state.WidgetType == WidgetTypeApp && state.State.AppInstanceID == appInstanceID {
			ids = append(ids, state.WidgetID)
		}
	}
	if len(ids) == 0 {
		if err := tx.Commit(); err != nil {
			return Snapshot{}, Event{}, err
		}
		return current, Event{}, nil
	}
	for _, id := range ids {
		if _, err := tx.ExecContext(ctx, `DELETE FROM workbench_layout_widgets WHERE widget_id = ?`, id); err != nil {
			return Snapshot{}, Event{}, err
		}
	}
	if err := deleteWidgetStatesTx(ctx, tx, ids); err != nil {
		return Snapshot{}, Event{}, err
	}
	return commitWidgetLayoutTx(ctx, tx, current.Revision, time.Now().UnixMilli())
}
