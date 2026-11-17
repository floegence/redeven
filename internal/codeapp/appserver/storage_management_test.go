package appserver

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/storagecontract"
)

func TestStorageCacheAPIEnforcesAuthorityAndRetainsNonCacheData(t *testing.T) {
	state := t.TempDir()
	path := filepath.Join(state, "cache", "flower-source-icons")
	os.MkdirAll(path, 0700)
	os.WriteFile(filepath.Join(path, "cached.json"), []byte("cached"), 0600)
	os.WriteFile(filepath.Join(state, "secrets.json"), []byte("keep"), 0600)
	for _, missing := range []string{"admin", "read", "write", "execute", "none"} {
		t.Run(missing, func(t *testing.T) {
			meta := session.Meta{CanAdmin: missing != "admin", CanRead: missing != "read", CanWrite: missing != "write", CanExecute: missing != "execute"}
			provider := &controlledAIServiceProvider{snapshot: AIReadinessSnapshot{State: AIReadinessBlocked}}
			srv, origin := newAIReadinessTestServer(t, provider, meta)
			srv.stateDir = state
			for _, body := range []string{`{"id":"source-icons","path":"/tmp"}`, `{"id":"../../secrets.json"}`} {
				response := serveAIReadinessTestRequest(srv, origin, http.MethodPost, "/_redeven_proxy/api/storage/caches", []byte(body))
				if response.Code == http.StatusOK {
					t.Fatal("untrusted request accepted")
				}
			}
			response := serveAIReadinessTestRequest(srv, origin, http.MethodPost, "/_redeven_proxy/api/storage/caches", []byte(`{"id":"source-icons"}`))
			if missing != "none" {
				if response.Code != http.StatusForbidden {
					t.Fatalf("%d %s", response.Code, response.Body.String())
				}
				return
			}
			if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `"bytes":6`) {
				t.Fatalf("%d %s", response.Code, response.Body.String())
			}
			if body, _ := os.ReadFile(filepath.Join(state, "secrets.json")); string(body) != "keep" {
				t.Fatal("credentials changed")
			}
			if files, _ := os.ReadDir(path); len(files) != 0 {
				t.Fatal("cache was not cleared")
			}
			if n, _, _ := provider.counts(); n != 0 {
				t.Fatal("cache action acquired AI")
			}
		})
	}
}
func TestStorageIconsRejectsLinkedCacheAndActiveFetch(t *testing.T) {
	state, outside := t.TempDir(), t.TempDir()
	os.WriteFile(filepath.Join(outside, "keep"), []byte("keep"), 0600)
	os.Symlink(outside, filepath.Join(state, "cache"))
	cache := newFlowerIconCache(state)
	if _, err := cache.cacheContents(t.Context(), true); err == nil {
		t.Fatal("symlink cache cleared")
	}
	os.Remove(filepath.Join(state, "cache"))
	cache.flights["https://example.com"] = &flowerIconFlight{}
	if _, err := cache.cacheContents(t.Context(), true); err != errSourceIconsBusy {
		t.Fatal(err)
	}
	if body, _ := os.ReadFile(filepath.Join(outside, "keep")); string(body) != "keep" {
		t.Fatal("linked data removed")
	}
}
func TestStorageTaskHTTPResolvesTitlesAndScopedLinks(t *testing.T) {
	state, home := t.TempDir(), t.TempDir()
	svc, err := ai.NewService(ai.Options{StateDir: state, AgentHomeDir: home, Shell: "/bin/sh", Config: appserverTestAIConfig()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { svc.Close() })
	meta := session.Meta{EndpointID: "storage-env", NamespacePublicID: "namespace", UserPublicID: "user", CanAdmin: true, CanRead: true, CanWrite: true, CanExecute: true}
	thread, err := svc.CreateThread(t.Context(), &meta, "A useful conversation", "", "full_access", home)
	if err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(state, "task-files", thread.ThreadID, "scratch")
	os.MkdirAll(dir, 0700)
	os.WriteFile(filepath.Join(dir, "temporary"), []byte("scratch"), 0600)
	for _, foreign := range []bool{false, true} {
		current := meta
		if foreign {
			current.NamespacePublicID = "foreign"
		}
		srv, origin := newAIReadinessTestServer(t, newStaticAIServiceProvider(svc), current)
		srv.stateDir = state
		response := serveAIReadinessTestRequest(srv, origin, http.MethodGet, "/_redeven_proxy/api/storage/tasks", nil)
		if response.Code != http.StatusOK {
			t.Fatalf("%d %s", response.Code, response.Body.String())
		}
		var out struct {
			Data struct {
				Entries []storageTask `json:"entries"`
			}
		}
		if err := json.Unmarshal(response.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		if len(out.Data.Entries) != 1 {
			t.Fatal(response.Body.String())
		}
		item := out.Data.Entries[0]
		if item.Available == foreign || item.CanClean == foreign || item.ID != thread.ThreadID || item.Bytes != int64(7+len(thread.ThreadID)) {
			t.Fatalf("%+v", item)
		}
		if foreign && item.Title != "" {
			t.Fatal("foreign title disclosed")
		}
		if !foreign && item.Title != "A useful conversation" {
			t.Fatal("title missing")
		}
	}
}
func TestStorageTaskCleanupInvalidatesCompletedInventory(t *testing.T) {
	state, home := t.TempDir(), t.TempDir()
	svc, err := ai.NewService(ai.Options{StateDir: state, AgentHomeDir: home, Shell: "/bin/sh", Config: appserverTestAIConfig()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { svc.Close() })
	meta := session.Meta{EndpointID: "storage-env", NamespacePublicID: "namespace", UserPublicID: "user", CanAdmin: true, CanRead: true, CanWrite: true, CanExecute: true}
	thread, err := svc.CreateThread(t.Context(), &meta, "Clean", "", "full_access", home)
	if err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(state, "task-files", thread.ThreadID, "scratch")
	os.MkdirAll(dir, 0700)
	os.WriteFile(filepath.Join(dir, "temporary"), []byte("scratch"), 0600)
	srv, origin := newAIReadinessTestServer(t, newStaticAIServiceProvider(svc), meta)
	srv.stateDir = state
	srv.storageInspector = storagecontract.NewInspector(state)
	response := serveAIReadinessTestRequest(srv, origin, http.MethodDelete, "/_redeven_proxy/api/ai/threads/"+thread.ThreadID+"/task-files", nil)
	if response.Code != 200 {
		t.Fatalf("%d %s", response.Code, response.Body.String())
	}
	if files, err := os.ReadDir(dir); err != nil || len(files) != 0 {
		t.Fatal("working directory must remain empty and usable", err)
	}
	if !srv.storageInspector.Read(false).Scanning {
		t.Fatal("cleanup left snapshot fresh")
	}
}
