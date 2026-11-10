package appserver

import (
	"context"
	"github.com/floegence/redeven/internal/session"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStorageInventoryRequiresAdminAndNeverOpensFlower(t *testing.T) {
	provider := &controlledAIServiceProvider{snapshot: AIReadinessSnapshot{State: AIReadinessBlocked}}
	admin, origin := newAIReadinessTestServer(t, provider, session.Meta{CanRead: true, CanAdmin: true})
	admin.stateDir = t.TempDir()
	os.WriteFile(filepath.Join(admin.stateDir, "secrets.json"), []byte("never disclose secret bytes"), 0600)
	response := serveAIReadinessTestRequest(admin, origin, http.MethodGet, "/_redeven_proxy/api/storage", nil)
	if response.Code != http.StatusOK || strings.Contains(response.Body.String(), "never disclose") || response.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %s", response.Code, response.Body.String())
	}
	reader, readerOrigin := newAIReadinessTestServer(t, provider, session.Meta{CanRead: true})
	denied := serveAIReadinessTestRequest(reader, readerOrigin, http.MethodGet, "/_redeven_proxy/api/storage", nil)
	if denied.Code != http.StatusForbidden {
		t.Fatal(denied.Code)
	}
	if acquires, _, _ := provider.counts(); acquires != 0 {
		t.Fatal("storage inspection opened Flower")
	}
}

func TestStorageInventoryRejectsConcurrentScansAndReleasesAdmissionAfterCancellation(t *testing.T) {
	provider := &controlledAIServiceProvider{snapshot: AIReadinessSnapshot{State: AIReadinessBlocked}}
	srv, origin := newAIReadinessTestServer(t, provider, session.Meta{CanRead: true, CanAdmin: true})
	srv.stateDir = t.TempDir()
	srv.storageScanMu.Lock()
	busy := serveAIReadinessTestRequest(srv, origin, http.MethodGet, "/_redeven_proxy/api/storage", nil)
	srv.storageScanMu.Unlock()
	if busy.Code != http.StatusTooManyRequests || busy.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("concurrent admission: %d %s", busy.Code, busy.Body.String())
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	req := httptest.NewRequest(http.MethodGet, "/_redeven_proxy/api/storage", nil).WithContext(ctx)
	req.Header.Set("Origin", origin)
	canceled := httptest.NewRecorder()
	srv.serveHTTP(canceled, req)
	if canceled.Code != http.StatusRequestTimeout || strings.Contains(canceled.Body.String(), "entries") {
		t.Fatalf("canceled scan must not publish partial measurements: %d %s", canceled.Code, canceled.Body.String())
	}
	retry := serveAIReadinessTestRequest(srv, origin, http.MethodGet, "/_redeven_proxy/api/storage", nil)
	if retry.Code != http.StatusOK {
		t.Fatalf("admission was not released: %d %s", retry.Code, retry.Body.String())
	}
}
