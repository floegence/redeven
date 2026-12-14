package threadstore

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestWorkspacePermissionMigrationPreservesAdmissions(t *testing.T) {
	path := filepath.Join(t.TempDir(), "threads.sqlite")
	createReviewedVersionDatabaseForTest(t, path, 21)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	for _, mode := range []string{"readonly", "approval_required", "full_access"} {
		if _, err = db.Exec(`INSERT INTO ai_flower_execution_authority(request_key,thread_id,turn_id,endpoint_id,user_public_id,permission_type,created_at_unix_ms,execution_config_json) VALUES(?, 'thread', ?, 'env','user',?,100,'{"frozen":true}')`, mode, mode, mode); err != nil {
			t.Fatal(err)
		}
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			err = store.PutExecutionAuthority(t.Context(), ExecutionAuthority{RequestKey: "workspace", ThreadID: "thread", TurnID: "workspace", EndpointID: "env", UserPublicID: "user", PermissionType: "workspace"})
			if err != nil {
				t.Fatal(err)
			}
		}
		for _, mode := range []string{"readonly", "approval_required", "full_access", "workspace"} {
			a, err := store.GetExecutionAuthorityByTurn(t.Context(), "thread", mode)
			if err != nil || a == nil || a.PermissionType != mode || mode != "workspace" && (a.ExecutionConfigJSON != `{"frozen":true}` || a.CreatedAtUnixMs != 100) {
				t.Fatalf("%s changed after open %d: %+v %v", mode, i, a, err)
			}
		}
		if err = store.Close(); err != nil {
			t.Fatal(err)
		}
	}
}
