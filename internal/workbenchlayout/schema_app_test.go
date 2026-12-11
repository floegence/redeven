package workbenchlayout

import (
	"database/sql"
	"encoding/json"
	"strings"
	"testing"
)

func TestAppLayoutUpgradePreservesPlacementAndEventIdentity(t *testing.T) {
	for _, conflicting := range []bool{false, true} {
		t.Run(map[bool]string{false: "upgrade", true: "mixed event rolls back"}[conflicting], func(t *testing.T) {
			path := createCompositionV5Database(t)
			db, err := sql.Open("sqlite", path)
			if err != nil {
				t.Fatal(err)
			}
			tx, err := db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			if err := migrateToV6(tx); err != nil {
				t.Fatal(err)
			}
			const state = `{"kind":"plugin","plugin_instance_id":"instance-one","plugin_id":"example.app","surface_id":"main","display_name":"redeven.plugin","expected_management_revision":9}`
			const widget = `{"widget_type":"redeven.plugin","widget_id":"existing"}`
			item := `{"widget_type":"redeven.plugin","widget_id":"existing","revision":3,"state":` + state + `}`
			if conflicting {
				item = strings.Replace(item, `"kind":"plugin"`, `"kind":"plugin","app_id":"another"`, 1)
			}
			_, err = tx.Exec(`UPDATE __redeven_db_meta SET last_migrated_from_version=5,last_migrated_to_version=6; PRAGMA user_version=6;
INSERT INTO workbench_layout_widgets VALUES('existing','redeven.plugin',1,2,600,500,8,1);`)
			if err != nil {
				t.Fatal(err)
			}
			_, err = tx.Exec(`INSERT INTO workbench_widget_states(widget_id,widget_type,revision,state_json,updated_at_unix_ms) VALUES('existing','redeven.plugin',3,?,1)`, state)
			if err != nil {
				t.Fatal(err)
			}
			_, err = tx.Exec(`INSERT INTO workbench_layout_events(seq,event_type,payload_json,created_at_unix_ms) VALUES(1000,'widget_state.upserted',?,8),(1001,'layout.replaced',?,9)`, item, `{"widgets":[`+widget+`],"widget_states":[`+item+`]}`)
			if err != nil {
				t.Fatal(err)
			}
			if err := tx.Commit(); err != nil {
				t.Fatal(err)
			}
			if err := db.Close(); err != nil {
				t.Fatal(err)
			}
			service, err := Open(path)
			if conflicting {
				if err == nil {
					service.Close()
					t.Fatal("accepted a mixed identity")
				}
				db, err = sql.Open("sqlite", path)
				if err != nil {
					t.Fatal(err)
				}
				defer db.Close()
				assertCompositionVersion(t, db, 6, 6)
				var stored string
				if err := db.QueryRow(`SELECT state_json FROM workbench_widget_states WHERE widget_id='existing' AND widget_type='redeven.plugin'`).Scan(&stored); err != nil || stored != state {
					t.Fatalf("partial migration: %s %v", stored, err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if err := service.Close(); err != nil {
				t.Fatal(err)
			}
			service, err = Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer service.Close()
			var data, event, snapshot string
			err = service.store.db.QueryRow(`SELECT s.state_json,e.payload_json,l.payload_json FROM workbench_widget_states s JOIN workbench_layout_widgets w USING(widget_id),workbench_layout_events e,workbench_layout_events l WHERE w.widget_id='existing' AND w.widget_type='redeven.app' AND w.width=600 AND w.height=500 AND s.widget_type=w.widget_type AND s.revision=3 AND e.seq=1000 AND l.seq=1001`).Scan(&data, &event, &snapshot)
			if err != nil {
				t.Fatal(err)
			}
			for _, payload := range []string{data, event, snapshot} {
				if !json.Valid([]byte(payload)) || !strings.Contains(payload, `"app_id":"example.app"`) || !strings.Contains(payload, `"app_instance_id":"instance-one"`) || !strings.Contains(payload, `"display_name":"redeven.plugin"`) || strings.Contains(payload, `"plugin_id"`) {
					t.Fatal(payload)
				}
			}
		})
	}
}
