package threadstore

import (
	"fmt"
	"path/filepath"
	"slices"
	"testing"
)

func TestRootWindowPreservesSharedOrderAcrossChanges(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "settings.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := t.Context()
	_, err = store.db.Exec(`INSERT INTO ai_thread_settings(thread_id,endpoint_id,namespace_public_id,model_id,settings_created_at_unix_ms,settings_updated_at_unix_ms) VALUES('a','local','ns','m',1,1),('b','remote','ns','m',1,1),('c','local','ns','m',1,1),('d','remote','other','m',99,99)`)
	if err != nil {
		t.Fatal(err)
	}
	scopes := []RootScope{{"local", "ns"}, {"remote", "ns"}}
	first, clock, err := store.RootWindow(ctx, scopes, RootClock{}, RootPosition{}, 1)
	if err != nil || len(first) != 1 || first[0].ThreadID != "a" {
		t.Fatalf("first = %+v, %v", first, err)
	}
	_, err = store.db.Exec(`UPDATE ai_thread_settings SET pin_rank=5 WHERE thread_id='c'; UPDATE ai_thread_settings SET interaction_at_unix_ms=15 WHERE thread_id='b'; INSERT INTO ai_thread_settings(thread_id,endpoint_id,namespace_public_id,model_id,settings_created_at_unix_ms,settings_updated_at_unix_ms) VALUES('e','local','ns','m',1,1)`)
	if err != nil {
		t.Fatal(err)
	}
	second, _, err := store.RootWindow(ctx, scopes, clock, first[0], 3)
	if err != nil || !slices.Equal(second, []RootPosition{{"b", 0, 1}, {"c", 0, 1}}) {
		t.Fatalf("frozen continuation = %+v, %v", second, err)
	}
	fresh, _, err := store.RootWindow(ctx, scopes, RootClock{}, RootPosition{}, 2)
	if err != nil || !slices.Equal(fresh, []RootPosition{{"c", 5, 1}, {"b", 0, 15}}) {
		t.Fatalf("fresh = %+v, %v", fresh, err)
	}
}

func BenchmarkMillionRootsDeepWindow(b *testing.B) {
	store, err := Open(filepath.Join(b.TempDir(), "settings.sqlite"))
	if err != nil {
		b.Fatal(err)
	}
	defer store.Close()
	_, err = store.db.Exec(`WITH RECURSIVE roots(value) AS (SELECT 1 UNION ALL SELECT value+1 FROM roots WHERE value<1000000) INSERT INTO ai_thread_settings(thread_id,endpoint_id,namespace_public_id,model_id,settings_created_at_unix_ms,settings_updated_at_unix_ms) SELECT printf('thread-%032x',value),'local','ns','m',1,1 FROM roots`)
	if err != nil {
		b.Fatal(err)
	}
	after := RootPosition{fmt.Sprintf("thread-%032x", 999960), 0, 1}
	for b.Loop() {
		page, _, err := store.RootWindow(b.Context(), []RootScope{{"local", "ns"}}, RootClock{}, after, 41)
		if err != nil || len(page) != 40 || page[39].ThreadID != fmt.Sprintf("thread-%032x", 1000000) {
			b.Fatalf("deep tied root window: rows=%d error=%v", len(page), err)
		}
	}
}
