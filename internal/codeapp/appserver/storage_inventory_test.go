package appserver

import (
	"context"
	"encoding/json"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/storagecontract"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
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

func TestStorageInventorySharesReadsAndRejectsCanceledRequests(t *testing.T) {
	provider := &controlledAIServiceProvider{snapshot: AIReadinessSnapshot{State: AIReadinessBlocked}}
	srv, origin := newAIReadinessTestServer(t, provider, session.Meta{CanRead: true, CanAdmin: true})
	srv.stateDir = t.TempDir()
	for range 3 {
		response := serveAIReadinessTestRequest(srv, origin, http.MethodGet, "/_redeven_proxy/api/storage", nil)
		if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `"scanning":`) || !strings.Contains(response.Body.String(), `"volume":{`) {
			t.Fatalf("snapshot must be readable during scanning: %d %s", response.Code, response.Body.String())
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	req := httptest.NewRequest(http.MethodGet, "/_redeven_proxy/api/storage", nil).WithContext(ctx)
	req.Header.Set("Origin", origin)
	canceled := httptest.NewRecorder()
	srv.serveHTTP(canceled, req)
	if canceled.Code != http.StatusRequestTimeout || strings.Contains(canceled.Body.String(), "entries") {
		t.Fatalf("canceled request must not publish measurements: %d %s", canceled.Code, canceled.Body.String())
	}
}

func TestStorageInventoryPublishesBreakdownAndRetainsCachedValues(t *testing.T) {
	provider := &controlledAIServiceProvider{snapshot: AIReadinessSnapshot{State: AIReadinessBlocked}}
	srv, origin := newAIReadinessTestServer(t, provider, session.Meta{CanRead: true, CanAdmin: true})
	srv.stateDir = t.TempDir()
	owner := filepath.Join(srv.stateDir, "ai", "media")
	if err := os.MkdirAll(owner, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(owner, "asset")
	if err := os.WriteFile(file, []byte("private-media"), 0600); err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string]string{"computer/keyframes/image": "image", "computer/browser/program": "browser"} {
		path := filepath.Join(srv.stateDir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	read := func(refresh bool) storagecontract.Snapshot {
		t.Helper()
		target := "/_redeven_proxy/api/storage"
		if refresh {
			target += "?refresh=1"
		}
		response := serveAIReadinessTestRequest(srv, origin, http.MethodGet, target, nil)
		var result struct {
			Data storagecontract.Snapshot `json:"data"`
		}
		if response.Code != http.StatusOK || json.Unmarshal(response.Body.Bytes(), &result) != nil {
			t.Fatalf("read: %d %s", response.Code, response.Body.String())
		}
		return result.Data
	}
	wait := func() storagecontract.Snapshot {
		t.Helper()
		deadline := time.Now().Add(3 * time.Second)
		for {
			snapshot := read(false)
			if !snapshot.Scanning {
				return snapshot
			}
			if time.Now().After(deadline) {
				t.Fatal("inspection did not finish")
			}
			time.Sleep(time.Millisecond)
		}
	}
	completed := wait()
	flower := completed.Entries[2]
	if flower.ID != "flower" || !flower.Complete || flower.Bytes != 13 || flower.Files != 1 || len(flower.Parts) != 1 || flower.Parts[0].Name != "media" {
		t.Fatalf("wire breakdown: %+v", flower)
	}
	locations := map[string]storagecontract.Entry{}
	for _, entry := range completed.Entries {
		locations[entry.ID] = entry
	}
	if media := locations["flower_media"]; !media.Complete || media.Bytes != 5 || media.Path != filepath.Join(srv.stateDir, "computer", "keyframes") {
		t.Fatalf("wire Flower image ownership: %+v", media)
	}
	if computer := locations["computer"]; !computer.Complete || computer.Bytes != 7 || len(computer.Parts) != 1 || computer.Parts[0].Name != "browser" {
		t.Fatalf("wire browser statistics overlap Flower: %+v", computer)
	}
	if err := os.WriteFile(file, []byte("changed"), 0600); err != nil {
		t.Fatal(err)
	}
	if cached := read(false); cached.Scanning || cached.Entries[2].Bytes != 13 {
		t.Fatal("warm request rescanned")
	}
	if refreshing := read(true); !refreshing.Scanning || refreshing.Entries[2].Bytes != 13 {
		t.Fatal("refresh discarded measured result")
	}
	if updated := wait(); updated.Entries[2].Bytes != 7 {
		t.Fatal("refresh failed to publish changes")
	}
}

func TestStorageLocationsRequireAdminAndDoNotOpenFlowerForOtherOwners(t *testing.T) {
	provider := &controlledAIServiceProvider{snapshot: AIReadinessSnapshot{State: AIReadinessBlocked}}
	admin, origin := newAIReadinessTestServer(t, provider, session.Meta{CanRead: true, CanAdmin: true})
	response := serveAIReadinessTestRequest(admin, origin, http.MethodGet, "/_redeven_proxy/api/storage/locations?source=installation", nil)
	if response.Code != 200 || response.Header().Get("Cache-Control") != "no-store" || !strings.Contains(response.Body.String(), `"role":"installation"`) {
		t.Fatal(response.Code, response.Body.String())
	}
	denied, deniedOrigin := newAIReadinessTestServer(t, provider, session.Meta{CanRead: true})
	response = serveAIReadinessTestRequest(denied, deniedOrigin, http.MethodGet, "/_redeven_proxy/api/storage/locations?source=installation", nil)
	if response.Code != 403 {
		t.Fatal(response.Code)
	}
	if acquires, _, _ := provider.counts(); acquires != 0 {
		t.Fatal("opened Flower", acquires)
	}
}
