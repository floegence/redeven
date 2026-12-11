package marketstats

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestDurableFirstAdoptionSurvivesRetryReinstallAndRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "adoptions.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	id := "git_" + strings.Repeat("a", 48)
	at := time.Now().UnixMilli()
	var wg sync.WaitGroup
	for n := 0; n < 12; n++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.Record(ctx, "template", id, at); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	first, _ := s.pending(ctx)
	if len(first) != 1 {
		t.Fatal(first)
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err := s.Record(ctx, "template", id, at+1000); err != nil {
		t.Fatal(err)
	}
	count := 0
	var bodies []Event
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var event Event
		json.NewDecoder(r.Body).Decode(&event)
		bodies = append(bodies, event)
		count++
		if count == 1 {
			w.WriteHeader(503)
			return
		}
		json.NewEncoder(w).Encode(map[string]bool{"accepted": true})
	}))
	defer server.Close()
	reporter := Reporter{Store: s, Origin: server.URL}
	if reporter.Flush(ctx) == nil {
		t.Fatal("network failure swallowed")
	}
	if err := reporter.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	if len(bodies) != 2 || bodies[0] != bodies[1] || bodies[0] != first[0] {
		t.Fatalf("receipt replay changed: %+v", bodies)
	}
	s.Record(ctx, "template", id, at+2000)
	if err := reporter.Flush(ctx); err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatal("reinstall was counted")
	}
}
func TestReceiptIdentityIsPrivateAndScopedToItemAndEnvironment(t *testing.T) {
	var keys []string
	for n := 0; n < 2; n++ {
		s, e := Open(filepath.Join(t.TempDir(), "stats.sqlite"))
		if e != nil {
			t.Fatal(e)
		}
		defer s.Close()
		for _, id := range []string{"github.repo.123.alpha", "github.repo.123.beta"} {
			if e := s.Record(t.Context(), "app", id, time.Now().UnixMilli()); e != nil {
				t.Fatal(e)
			}
		}
		events, _ := s.pending(t.Context())
		for _, event := range events {
			if len(event.EventID) != 64 {
				t.Fatal(event)
			}
			keys = append(keys, event.EventID)
		}
	}
	seen := map[string]bool{}
	for _, key := range keys {
		if seen[key] {
			t.Fatal("identity leaked across items/environments")
		}
		seen[key] = true
	}
}
func TestCoverageRedirectCancellationAndMalformedAcknowledgement(t *testing.T) {
	for _, status := range []int{200, 307, 404, 422, 429} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			s, e := Open(filepath.Join(t.TempDir(), "stats.sqlite"))
			if e != nil {
				t.Fatal(e)
			}
			defer s.Close()
			s.Record(t.Context(), "app", "github.repo.123.alpha", time.Now().UnixMilli())
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Location", "/leak")
				if status == 422 {
					w.Header().Set("Content-Type", "application/problem+json")
				}
				w.WriteHeader(status)
				if status == 422 {
					w.Write([]byte(`{"code":"before_statistics_coverage","status":422}`))
				} else {
					w.Write([]byte(`{"accepted":false}`))
				}
			}))
			defer server.Close()
			reporter := Reporter{Store: s, Origin: server.URL}
			err := reporter.Flush(t.Context())
			pending, _ := s.pending(t.Context())
			if status == 422 {
				if err != nil || len(pending) != 0 {
					t.Fatal(err, pending)
				}
			} else if status == 404 {
				var count int
				if e := s.db.QueryRow("SELECT count(*) FROM adoptions WHERE state='pending'").Scan(&count); e != nil || count != 1 || len(pending) != 0 {
					t.Fatal("unknown receipt lost or not deferred", e, count, pending)
				}
			} else if err == nil || len(pending) != 1 {
				t.Fatal("unconfirmed receipt was consumed", err, pending)
			}
			ctx, cancel := context.WithCancel(context.Background())
			cancel()
			if reporter.Flush(ctx) == nil {
				t.Fatal("cancel ignored")
			}
		})
	}
}
func TestStatisticsSnapshotValidatesIdentityBoundsAndUnknown(t *testing.T) {
	id := "git_" + strings.Repeat("a", 48)
	now := time.Now().UnixMilli()
	body := map[string]any{"data": []any{}, "meta": map[string]any{"started_at": now - 1000, "sampled_at": now, "window_days": 30}}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { json.NewEncoder(w).Encode(body) }))
	defer server.Close()
	stats, err := Fetch(t.Context(), nil, server.URL, "template", []string{id})
	if err != nil || stats[id] != nil {
		t.Fatal("unknown fabricated", stats, err)
	}
	body["data"] = []any{map[string]any{"item_id": id, "total": 8, "recent": 2}}
	stats, err = Fetch(t.Context(), nil, server.URL, "template", []string{id})
	if err != nil || stats[id].Total != 8 {
		t.Fatal(stats, err)
	}
	body["data"] = []any{map[string]any{"item_id": id, "total": 1, "recent": 2}}
	if _, err = Fetch(t.Context(), nil, server.URL, "template", []string{id}); err == nil {
		t.Fatal("invalid count accepted")
	}
}

func TestAppReceiptKeepsStoredIdentityAndSendsOnlyAppKind(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "statistics.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	const id = "github.repo.123.weather"
	at := time.Now().UnixMilli()
	if err := store.Record(t.Context(), "plugin", id, at); err == nil {
		t.Fatal("accepted retired public kind")
	}
	if err := store.Record(t.Context(), "app", id, at); err != nil {
		t.Fatal(err)
	}
	var storedID string
	if err := store.db.QueryRow("SELECT event_id FROM adoptions WHERE kind='plugin' AND item_id=?", id).Scan(&storedID); err != nil {
		t.Fatal(err)
	}
	events, err := store.pending(t.Context())
	if err != nil || len(events) != 1 || events[0].Kind != "app" || events[0].EventID != storedID {
		t.Fatalf("unexpected App receipt: %v, %v", events, err)
	}
}

func TestStoreRejectsSchemaAndRecordDriftWithoutChangingFile(t *testing.T) {
	for _, statement := range []string{
		"ALTER TABLE adoptions ADD COLUMN surprise TEXT",
		"PRAGMA user_version=2",
		"UPDATE __redeven_db_meta SET db_kind='unknown'",
		"CREATE TRIGGER surprise AFTER INSERT ON adoptions BEGIN DELETE FROM adoptions; END",
		"UPDATE adoptions SET item_id='not-canonical'",
		"UPDATE identity SET secret=zeroblob(32)",
	} {
		t.Run(statement, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "statistics.sqlite")
			s, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			if err = s.Record(t.Context(), "app", "github.repo.123.test", time.Now().UnixMilli()); err != nil {
				t.Fatal(err)
			}
			if _, err = s.db.Exec(statement); err != nil {
				t.Fatal(err)
			}
			if err = s.Close(); err != nil {
				t.Fatal(err)
			}
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			reopened, err := Open(path)
			if err == nil {
				reopened.Close()
				t.Fatal("accepted changed database")
			}
			after, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(before, after) {
				t.Fatal("rejection changed database")
			}
		})
	}
}

func TestUnknownDiscoveryAndMalformedCoverageNeverDiscardReceipts(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "statistics.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	now := time.Now().UnixMilli()
	for _, id := range []string{"github.repo.123.unknown", "github.repo.123.known"} {
		if err = s.Record(t.Context(), "app", id, now); err != nil {
			t.Fatal(err)
		}
	}
	known := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var event Event
		json.NewDecoder(r.Body).Decode(&event)
		if strings.HasSuffix(event.ItemID, ".unknown") {
			w.WriteHeader(404)
			return
		}
		known++
		json.NewEncoder(w).Encode(map[string]bool{"accepted": true})
	}))
	defer server.Close()
	reporter := Reporter{Store: s, Origin: server.URL}
	if err = reporter.Flush(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err = reporter.Flush(t.Context()); err != nil {
		t.Fatal(err)
	}
	var count int
	if err = s.db.QueryRow("SELECT count(*) FROM adoptions WHERE state='pending'").Scan(&count); err != nil || count != 1 || known != 1 {
		t.Fatal(err, count, known)
	}
	if _, err = s.db.Exec("UPDATE adoptions SET next_attempt_at=0 WHERE state='pending'"); err != nil {
		t.Fatal(err)
	}
	server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(422)
		w.Write([]byte(`{"code":"unrelated_error"}`))
	})
	if reporter.Flush(t.Context()) == nil {
		t.Fatal("accepted unrelated rejection")
	}
	pending, _ := s.pending(t.Context())
	if len(pending) != 1 {
		t.Fatal("receipt lost")
	}
}

func TestReporterRecoversLazyStoreAndStopsOwnedBackgroundWork(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "blocked", "adoptions.sqlite")
	if err := os.WriteFile(filepath.Dir(path), []byte("occupied"), 0600); err != nil {
		t.Fatal(err)
	}
	var collected atomic.Int32
	reporter := Reporter{Path: path, Collect: func(ctx context.Context, s *Store) error {
		collected.Add(1)
		return s.Record(ctx, "app", "github.repo.123.background", time.Now().UnixMilli())
	}}
	if err := reporter.Flush(t.Context()); err == nil || collected.Load() != 0 {
		t.Fatal("unavailable outbox was used", err)
	}
	if err := os.Remove(filepath.Dir(path)); err != nil {
		t.Fatal(err)
	}
	delivered := make(chan struct{}, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]bool{"accepted": true})
		delivered <- struct{}{}
	}))
	defer server.Close()
	reporter.Origin = server.URL
	reporter.Start()
	select {
	case <-delivered:
	case <-time.After(20 * time.Second):
		t.Fatal("background collection did not run")
	}
	// The server receiving bytes precedes durable acknowledgement. Wait for
	// the in-flight flush before testing a clean shutdown; interrupted replies
	// deliberately remain pending and are safe to retry.
	reporter.mu.Lock()
	reporter.mu.Unlock()
	if err := reporter.Close(); err != nil {
		t.Fatal(err)
	}
	if collected.Load() != 1 {
		t.Fatal("duplicate background owner", collected.Load())
	}
	reopened, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	events, err := reopened.pending(t.Context())
	if err != nil || len(events) != 0 {
		t.Fatal("acknowledged receipt lost across restart", events, err)
	}
}

func TestPluginIdentityUsesReleasedRepositoryAndSlugRules(t *testing.T) {
	for _, id := range []string{"github.repo.123.3d-viewer", "github.repo.9007199254740991." + strings.Repeat("x", 80)} {
		if !ValidID("app", id) {
			t.Fatalf("valid upstream identity rejected: %s", id)
		}
	}
	for _, id := range []string{"github.repo.123.foo.bar", "github.repo.123.under_score", "github.repo.9007199254740992.name", "github.repo.0123.name", "github.repo.123." + strings.Repeat("x", 81)} {
		if ValidID("app", id) {
			t.Fatalf("invalid upstream identity accepted: %s", id)
		}
	}
}
