package threadstore

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"reflect"
	"testing"
)

func TestWorkspaceOwnerUpgradeAndReopen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "threads.sqlite")
	createReviewedVersionDatabaseForTest(t, path, 17)
	seed, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = seed.Exec(`INSERT INTO ai_thread_settings(thread_id,endpoint_id,namespace_public_id,model_id,settings_created_at_unix_ms,settings_updated_at_unix_ms) VALUES('original','env_local','ns_local','fixture/model',1,1),('cloud','env_cloud','ns_cloud','fixture/model',2,2),('old','env_old','ns_old','fixture/model',3,3)`)
	if closeErr := seed.Close(); err != nil || closeErr != nil {
		t.Fatal(err, closeErr)
	}
	before, err := InspectScopeInventory(t.Context(), path)
	if err != nil || len(before) != 3 {
		t.Fatalf("read-only inventory before upgrade: %+v %v", before, err)
	}
	probe, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	var version int
	err = probe.QueryRow(`PRAGMA user_version`).Scan(&version)
	if closeErr := probe.Close(); err != nil || closeErr != nil || version != 17 {
		t.Fatalf("preflight changed version: %d, %v, %v", version, err, closeErr)
	}
	owner := WorkspaceOwner{RuntimePublicID: "runtime-a", EndpointID: "env_local", NamespacePublicID: "ns_local"}
	for pass := range 2 {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		if pass == 0 {
			stopped, cancel := context.WithCancel(t.Context())
			cancel()
			if err := store.BindWorkspaceOwner(stopped, owner); !errors.Is(err, context.Canceled) {
				t.Fatalf("cancelled binding: %v", err)
			}
		}
		if err := store.BindWorkspaceOwner(t.Context(), owner); err != nil {
			t.Fatal(err)
		}
		for _, conflict := range []WorkspaceOwner{{"runtime-b", "env_local", "ns_local"}, {"runtime-a", "env_cloud", "ns_cloud"}} {
			if err := store.BindWorkspaceOwner(t.Context(), conflict); !errors.Is(err, ErrWorkspaceOwnerMismatch) {
				t.Fatalf("conflicting binding: %v", err)
			}
		}
		for _, row := range []struct{ endpoint, namespace, thread string }{{"env_local", "ns_local", "original"}, {"env_cloud", "ns_cloud", "cloud"}, {"env_old", "ns_old", "old"}} {
			ids, _, err := store.RootWindow(t.Context(), []RootScope{{row.endpoint, row.namespace}}, RootClock{}, RootPosition{}, 2)
			if err != nil || len(ids) != 1 || ids[0].ThreadID != row.thread {
				t.Fatalf("legacy partition changed: %v, %v", ids, err)
			}
		}
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
		after, err := InspectScopeInventory(t.Context(), path)
		if err != nil || !reflect.DeepEqual(before, after) {
			t.Fatalf("post-upgrade inventory: %+v, %v", after, err)
		}
	}
}

func TestWorkspaceOwnerUpgradePreservesIndexedRootAfterIntermediateRemoval(t *testing.T) {
	path := filepath.Join(t.TempDir(), "threads.sqlite")
	createReviewedVersionDatabaseForTest(t, path, 18)
	seed, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = seed.Exec(`INSERT INTO ai_thread_settings(thread_id,parent_thread_id,owner_root_id,endpoint_id,namespace_public_id,settings_created_at_unix_ms,settings_updated_at_unix_ms) VALUES ('root','','root','env_local','ns_local',1,1),('child','removed','root','env_local','ns_local',2,2)`)
	if closeErr := seed.Close(); err != nil || closeErr != nil {
		t.Fatal(err, closeErr)
	}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := store.BindWorkspaceOwner(t.Context(), WorkspaceOwner{"runtime-a", "env_local", "ns_local"}); err != nil {
		t.Fatal(err)
	}
	if root, err := store.OwnerRoot(t.Context(), "child"); err != nil || root != "root" {
		t.Fatalf("stored owner root = %q, %v", root, err)
	}
}
