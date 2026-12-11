package workbenchlayout

import (
	"database/sql"
	"encoding/json"
	"errors"
)

func migrateToV7(tx *sql.Tx) error {
	if err := verifyWorkbenchSchema(tx, 6); err != nil {
		return err
	}
	for {
		var id string
		var payload []byte
		err := tx.QueryRow(`SELECT widget_id,state_json FROM workbench_widget_states WHERE widget_type='redeven.plugin' ORDER BY widget_id LIMIT 1`).Scan(&id, &payload)
		if errors.Is(err, sql.ErrNoRows) {
			break
		}
		if err != nil {
			return err
		}
		updated, err := upgradeAppLayoutState(payload)
		if err == nil {
			_, err = tx.Exec(`UPDATE workbench_widget_states SET widget_type=?,state_json=? WHERE widget_id=?`, WidgetTypeApp, string(updated), id)
		}
		if err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`UPDATE workbench_layout_widgets SET widget_type=? WHERE widget_type='redeven.plugin'`, WidgetTypeApp); err != nil {
		return err
	}
	var seq int64
	for {
		var event string
		var payload []byte
		err := tx.QueryRow(`SELECT seq,event_type,payload_json FROM workbench_layout_events WHERE seq>? ORDER BY seq LIMIT 1`, seq).Scan(&seq, &event, &payload)
		if errors.Is(err, sql.ErrNoRows) {
			break
		}
		if err != nil {
			return err
		}
		updated, changed, err := upgradeAppLayoutEvent(event, payload)
		if err != nil {
			return err
		}
		if changed {
			if _, err := tx.Exec(`UPDATE workbench_layout_events SET payload_json=? WHERE seq=?`, string(updated), seq); err != nil {
				return err
			}
		}
	}
	return verifyWorkbenchSchema(tx, 7)
}

func upgradeAppLayoutState(raw json.RawMessage) (json.RawMessage, error) {
	var state map[string]json.RawMessage
	if err := json.Unmarshal(raw, &state); err != nil {
		return nil, err
	}
	if string(state["kind"]) != `"plugin"` || state["app_id"] != nil || state["app_instance_id"] != nil || state["plugin_id"] == nil || state["plugin_instance_id"] == nil {
		return nil, errors.New("invalid prior workbench app state")
	}
	state["kind"] = json.RawMessage(`"app"`)
	state["app_id"], state["app_instance_id"] = state["plugin_id"], state["plugin_instance_id"]
	delete(state, "plugin_id")
	delete(state, "plugin_instance_id")
	updated, err := json.Marshal(state)
	if err != nil {
		return nil, err
	}
	var candidate WidgetStateData
	if err := json.Unmarshal(updated, &candidate); err != nil {
		return nil, err
	}
	_, err = normalizeWidgetStateData(WidgetTypeApp, candidate)
	return updated, err
}

func upgradeAppLayoutItem(item map[string]json.RawMessage, withState bool) (bool, error) {
	if string(item["widget_type"]) != `"redeven.plugin"` {
		return false, nil
	}
	if withState {
		state, err := upgradeAppLayoutState(item["state"])
		if err != nil {
			return false, err
		}
		item["state"] = state
	}
	item["widget_type"] = json.RawMessage(`"redeven.app"`)
	return true, nil
}

func upgradeAppLayoutEvent(event string, raw []byte) ([]byte, bool, error) {
	if event != EventTypeLayoutReplaced && event != EventTypeWidgetStateUpserted {
		return raw, false, nil
	}
	var payload map[string]json.RawMessage
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, false, err
	}
	changed := false
	if event == EventTypeWidgetStateUpserted {
		var err error
		changed, err = upgradeAppLayoutItem(payload, true)
		if err != nil {
			return nil, false, err
		}
	} else {
		for _, field := range []string{"widgets", "widget_states"} {
			if payload[field] == nil {
				continue
			}
			var items []map[string]json.RawMessage
			if err := json.Unmarshal(payload[field], &items); err != nil {
				return nil, false, err
			}
			fieldChanged := false
			for _, item := range items {
				updated, err := upgradeAppLayoutItem(item, field == "widget_states")
				if err != nil {
					return nil, false, err
				}
				fieldChanged = fieldChanged || updated
			}
			if fieldChanged {
				encoded, err := json.Marshal(items)
				if err != nil {
					return nil, false, err
				}
				payload[field], changed = encoded, true
			}
		}
	}
	if !changed {
		return raw, false, nil
	}
	updated, err := json.Marshal(payload)
	return updated, true, err
}
