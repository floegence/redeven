package threadstore

import (
	"database/sql"
	"errors"
	"path/filepath"
	"slices"
	"testing"
)

func TestSideThreadMembershipSurvivesRestartWithoutRootVisibility(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "threads.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = store.Close() }()
	parent := ThreadSettings{ThreadID: "parent", EndpointID: "endpoint", NamespacePublicID: "namespace", ModelID: "model", PermissionType: "approval_required"}
	if err := store.AdoptCanonicalRootSettings(ctx, parent); err != nil {
		t.Fatal(err)
	}
	child := parent
	child.ThreadID, child.SideOfThreadID = "child", parent.ThreadID
	if err := store.AdoptCanonicalFork(ctx, child, child.SideOfThreadID, []ForkUpload{{ID: "missing"}}); err == nil {
		t.Fatal("accepted missing upload")
	}
	if got, err := store.GetThreadSettingsByCanonicalThreadID(ctx, child.ThreadID); got != nil || err != nil {
		t.Fatalf("partial publication: %+v %v", got, err)
	}
	for _, mutate := range []func(*ThreadSettings){func(s *ThreadSettings) { s.EndpointID = "other" }, func(s *ThreadSettings) { s.NamespacePublicID = "other" }, func(s *ThreadSettings) { s.SideOfThreadID = s.ThreadID }} {
		bad := child
		mutate(&bad)
		if err := store.AdoptCanonicalFork(ctx, bad, bad.SideOfThreadID, nil); err == nil {
			t.Fatal("accepted invalid relation", bad)
		}
	}
	if err := store.AdoptCanonicalFork(ctx, child, child.SideOfThreadID, nil); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.AdoptCanonicalFork(ctx, child, child.SideOfThreadID, nil); err != nil {
		t.Fatal(err)
	}
	grandchild := child
	grandchild.ThreadID, grandchild.SideOfThreadID = "grandchild", child.ThreadID
	if err := store.AdoptCanonicalFork(ctx, grandchild, grandchild.SideOfThreadID, nil); err == nil {
		t.Fatal("accepted nested side conversation")
	}
	root := child
	root.SideOfThreadID = ""
	if err := store.AdoptCanonicalRootSettings(ctx, root); !errors.Is(err, ErrCanonicalThreadSettingsConflict) {
		t.Fatalf("orphan adoption: %v", err)
	}
	if got, err := store.GetThreadSettings(ctx, parent.EndpointID, child.ThreadID); got != nil || err != nil {
		t.Fatalf("bare read: %+v %v", got, err)
	}
	if err := store.RequireThreadSettingsWritable(ctx, parent.EndpointID, child.ThreadID); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("bare write: %v", err)
	}
	for _, scope := range [][]string{{"other", parent.NamespacePublicID, parent.ThreadID}, {parent.EndpointID, "other", parent.ThreadID}, {parent.EndpointID, parent.NamespacePublicID, "other"}} {
		if _, err := store.BindSideThread(ctx, scope[0], scope[1], scope[2], child.ThreadID); !errors.Is(err, sql.ErrNoRows) {
			t.Fatal("wrong parent scope", err)
		}
	}
	bound, err := store.BindSideThread(ctx, parent.EndpointID, parent.NamespacePublicID, parent.ThreadID, child.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := store.GetThreadSettings(bound, parent.EndpointID, child.ThreadID); got == nil || got.SideOfThreadID != parent.ThreadID || err != nil {
		t.Fatalf("bound read: %+v %v", got, err)
	}
	ids, err := store.ReadableThreadIDs(bound, parent.EndpointID, parent.NamespacePublicID)
	if !slices.Equal(ids, []string{parent.ThreadID}) || err != nil {
		t.Fatalf("search: %v %v", ids, err)
	}
	keys, _, err := store.RootWindow(bound, []RootScope{{parent.EndpointID, parent.NamespacePublicID}}, RootClock{}, RootPosition{}, 20)
	ids = nil
	for _, key := range keys {
		ids = append(ids, key.ThreadID)
	}
	if !slices.Equal(ids, []string{parent.ThreadID}) || err != nil {
		t.Fatalf("sidebar: %v %v", ids, err)
	}
	if _, _, err := store.ListReadableRootSettings(bound, parent.EndpointID, parent.NamespacePublicID, 1, ThreadsCursor{SettingsCreatedAtUnixMs: 1, ThreadID: child.ThreadID}); err == nil {
		t.Fatal("accepted hidden cursor anchor")
	}
	if _, err := store.SetThreadPinned(bound, parent.EndpointID, child.ThreadID, true); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("pin", err)
	}
	if err := store.DeleteThreadProductData(ctx, parent.EndpointID, parent.ThreadID); err == nil {
		t.Fatal("removed parent ownership while child exists")
	}
}
