package redevpluginintegration

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/marketstats"
	"github.com/floegence/redevplugin/v3/pkg/observability"
)

func TestPluginAdoptionCollectsReleasedAuditAfterRestartWithoutGatingInstall(t *testing.T) {
	root := t.TempDir()
	primary, err := observability.NewSQLiteStore(t.Context(), filepath.Join(root, "audit.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	adapter := newObservabilityAdapter(primary, nil, nil)
	at := time.Now().UnixMilli()
	for i, tc := range []struct{ id, action, source, outcome string }{
		{"failed", "install", "github_repository", "not_committed"},
		{"unknown", "install", "github_repository", "unknown"},
		{"updated", "update", "github_repository", "committed"},
		{"uploaded", "install", "package_upload", "committed"},
		{"url", "install", "package_url", "committed"},
		{"local", "install", "local_package", "committed"},
		{"missing-action", "", "github_repository", "committed"},
		{"missing-source", "install", "", "committed"},
		{"missing-completion", "install", "github_repository", "committed"},
		{"failed-receipt", "install", "github_repository", "committed"},
		{"success", "install", "github_repository", "committed"},
		{"success", "install", "github_repository", "committed"},
	} {
		e := observability.AuditEvent{EventID: fmt.Sprintf("audit_%d", i), Type: "plugin.external_package.installed", PluginID: "github.repo.123." + tc.id, OccurredAt: time.UnixMilli(at - 1000), Details: map[string]any{"installation_action": tc.action, "package_source_kind": tc.source, "mutation_outcome": tc.outcome, "status": "committed", "completed_at_unix_ms": at}}
		if tc.action == "" {
			delete(e.Details, "installation_action")
		}
		if tc.source == "" {
			delete(e.Details, "package_source_kind")
		}
		if tc.id == "missing-completion" {
			delete(e.Details, "completed_at_unix_ms")
		}
		if tc.id == "failed-receipt" {
			e.Details["failure"] = observability.FailureFromError(observability.FailureAdapter, observability.FailureComponentExecution, observability.FailureOperationExecutionFail, errors.New("test failure"))
		}
		if err := adapter.AppendPluginAudit(t.Context(), e); err != nil {
			t.Fatal(err)
		}
	}
	if err := primary.Close(); err != nil {
		t.Fatal(err)
	}
	primary, err = observability.NewSQLiteStore(t.Context(), filepath.Join(root, "audit.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer primary.Close()
	var received []marketstats.Event
	var receiptsMu sync.Mutex
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var e marketstats.Event
		if err := json.NewDecoder(r.Body).Decode(&e); err != nil {
			t.Error(err)
		}
		receiptsMu.Lock()
		received = append(received, e)
		receiptsMu.Unlock()
		json.NewEncoder(w).Encode(map[string]bool{"accepted": true})
	}))
	defer server.Close()
	path := filepath.Join(root, "adoptions.sqlite")
	reporter := marketstats.Reporter{Path: path, Origin: server.URL, Collect: newPluginAdoptionCollector(primary)}
	if err := reporter.Flush(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := reporter.Close(); err != nil {
		t.Fatal(err)
	}
	reporter = marketstats.Reporter{Path: path, Origin: server.URL, Collect: newPluginAdoptionCollector(primary)}
	defer reporter.Close()
	if err := reporter.Flush(t.Context()); err != nil {
		t.Fatal(err)
	}
	receiptsMu.Lock()
	defer receiptsMu.Unlock()
	if len(received) != 1 || received[0].ItemID != "github.repo.123.success" || received[0].OccurredAt != at {
		t.Fatalf("wrong first adoption: %+v", received)
	}
}

func TestPluginAdoptionStorageFailureDoesNotGateHostStartup(t *testing.T) {
	stateDir := t.TempDir()
	path := filepath.Join(stateDir, "apps", "plugins", "market-adoptions")
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	original := []byte("occupied statistics path")
	if err := os.WriteFile(path, original, 0600); err != nil {
		t.Fatal(err)
	}
	integration, err := New(t.Context(), ownerScopeTestOptions(t, stateDir))
	if err != nil {
		t.Fatal("optional statistics blocked Host startup:", err)
	}
	defer integration.Close()
	if integration.host == nil || integration.adoptionReporter == nil {
		t.Fatal("Host or background reporter missing")
	}
	if err := integration.adoptionReporter.Flush(t.Context()); err == nil {
		t.Fatal("occupied statistics path unexpectedly accepted")
	}
	got, err := os.ReadFile(path)
	if err != nil || string(got) != string(original) {
		t.Fatalf("unknown file was changed: %q %v", got, err)
	}
}

func TestPluginAdoptionCollectionRetriesFailedStorageAndDrainsAuditPages(t *testing.T) {
	root := t.TempDir()
	audit, err := observability.NewSQLiteStore(t.Context(), filepath.Join(root, "audit.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer audit.Close()
	at := time.Now().UnixMilli()
	for index := 0; index < 101; index++ {
		err := audit.AppendPluginAudit(t.Context(), observability.AuditEvent{
			EventID: fmt.Sprintf("audit_%d", index), Type: "plugin.external_package.installed",
			PluginID: fmt.Sprintf("github.repo.123.item-%d", index), OccurredAt: time.UnixMilli(at),
			Details: map[string]any{"installation_action": "install", "package_source_kind": "github_repository", "mutation_outcome": "committed", "status": "committed", "completed_at_unix_ms": at},
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	path := filepath.Join(root, "adoptions.sqlite")
	store, err := marketstats.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	collect := newPluginAdoptionCollector(audit)
	if err := collect(t.Context(), store); err == nil {
		t.Fatal("closed outbox unexpectedly accepted audit evidence")
	}
	var mu sync.Mutex
	received := make(map[string]int)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var event marketstats.Event
		if err := json.NewDecoder(r.Body).Decode(&event); err != nil {
			t.Error(err)
		}
		mu.Lock()
		received[event.ItemID]++
		mu.Unlock()
		json.NewEncoder(w).Encode(map[string]bool{"accepted": true})
	}))
	defer server.Close()
	reporter := marketstats.Reporter{Path: path, Origin: server.URL, Collect: collect}
	defer reporter.Close()
	for range 4 {
		if err := reporter.Flush(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	// Rereading retained upstream evidence after a collector restart cannot add
	// receipts or lose the first event whose initial outbox write failed.
	reporter.Collect = newPluginAdoptionCollector(audit)
	if err := reporter.Flush(t.Context()); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(received) != 101 {
		t.Fatalf("audit page or failed-write cursor lost receipts: %d", len(received))
	}
	for id, count := range received {
		if count != 1 {
			t.Fatalf("duplicate receipt for %s: %d", id, count)
		}
	}
}
