package workbenchlayout

import (
	"context"
	"database/sql"
	"slices"
	"time"
)

func otherTerminalMembers(ctx context.Context, tx *sql.Tx, widget string) (map[string]bool, error) {
	rows, err := tx.QueryContext(ctx, `SELECT DISTINCT session.value FROM workbench_widget_states AS widget, json_each(widget.state_json, '$.session_ids') AS session WHERE widget.widget_type=? AND widget.widget_id<>?`, WidgetTypeTerminal, widget)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	members := make(map[string]bool)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		members[id] = true
	}
	return members, rows.Err()
}

func (s *Service) MoveTerminalSession(ctx context.Context, source, destination, session string, sourceRevision, destinationRevision int64, viewPath string, writeViews func(*sql.Tx, []string) error) ([]WidgetState, error) {
	if destination == "" || session == "" || (source == "" && sourceRevision != 0) {
		return nil, &ValidationError{Message: "invalid terminal move"}
	}
	conn, err := s.store.db.Conn(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	if _, err = conn.ExecContext(ctx, "ATTACH DATABASE ? AS placement_views", viewPath); err != nil {
		return nil, err
	}
	defer conn.ExecContext(context.Background(), "DETACH DATABASE placement_views")
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var events []Event
	var states []WidgetState
	widgets := []string{destination}
	if source != "" && source != destination {
		widgets = []string{source, destination}
	}
	for _, widget := range widgets {
		kind, err := loadWidgetTypeByIDTx(ctx, tx, widget)
		if err != nil {
			return nil, err
		}
		if kind != WidgetTypeTerminal {
			return nil, &WidgetTypeMismatchError{WidgetID: widget, ExpectedType: WidgetTypeTerminal, ActualType: kind}
		}
		state, err := loadWidgetStateByIDTx(ctx, tx, widget)
		if err != nil {
			return nil, err
		}
		if state == nil {
			state = &WidgetState{WidgetID: widget, WidgetType: kind}
		}
		ids := slices.Clone(state.State.SessionIDs)
		index := slices.Index(ids, session)
		conflict := &WidgetStateRevisionConflictError{WidgetID: widget, CurrentRevision: state.Revision}
		if widget == source || source == "" {
			others, err := otherTerminalMembers(ctx, tx, source)
			if err != nil {
				return nil, err
			}
			if others[session] || (widget == source && (sourceRevision != state.Revision || index < 0)) {
				return nil, conflict
			}
		}
		if widget != destination {
			ids = slices.Delete(ids, index, index+1)
		} else {
			if destinationRevision != state.Revision || (index >= 0 && source != destination) {
				return nil, conflict
			}
			if err = writeViews(tx, ids); err != nil {
				return nil, err
			}
			if source == destination {
				states = append(states, *state)
				continue
			}
			ids = append(ids, session)
		}
		state.State = terminalStateData(ids, &state.State)
		state.Revision++
		state.UpdatedAtUnixMs = time.Now().UnixMilli()
		event, err := upsertWidgetStateTx(ctx, tx, *state)
		if err != nil {
			return nil, err
		}
		events = append(events, event)
		states = append(states, *state)
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	s.broadcastEvents(events)
	return states, nil
}
