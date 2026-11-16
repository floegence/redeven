package ai

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/session"
)

func TestBrowserCacheCleanupPreservesProfileDataAndRejectsLiveOwners(t *testing.T) {
	state := t.TempDir()
	profiles := filepath.Join(state, "computer", "profiles")
	directory := filepath.Join(profiles, "browser-main")
	for _, name := range append(append([]string{}, browserCachePaths...), "Default/Local Storage", "downloads") {
		os.MkdirAll(filepath.Join(directory, name), 0700)
		os.WriteFile(filepath.Join(directory, name, "data"), []byte("keep-or-cache"), 0600)
	}
	for _, name := range []string{"Cookies", "History", "Preferences"} {
		os.WriteFile(filepath.Join(directory, "Default", name), []byte("keep"), 0600)
	}
	r := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"browser-main": NewPlaywrightTargetExecutor("/bin/sh", filepath.Join(state, "helper.mjs"), profiles)}, filepath.Join(state, "media"))
	t.Cleanup(func() { r.Close() })
	meta := &session.Meta{CanRead: true, CanWrite: true, CanExecute: true}
	items, err := r.BrowserCaches(t.Context(), meta)
	if err != nil || len(items) != 1 || items[0].Files != int64(len(browserCachePaths)) {
		t.Fatalf("%+v %v", items, err)
	}
	r.managedProfiles = map[string]*managedBrowserProfile{"browser-main": {}}
	if _, err := r.ClearBrowserCache(t.Context(), meta, "browser-main"); !IsManagedBrowserInUse(err) {
		t.Fatal("running profile accepted")
	}
	delete(r.managedProfiles, "browser-main")
	root, err := os.OpenRoot(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	release, err := lockBrowserCache(root)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := r.ClearBrowserCache(t.Context(), meta, "browser-main"); !IsManagedBrowserInUse(err) {
		t.Fatalf("live lock accepted: %v", err)
	}
	release()
	os.WriteFile(filepath.Join(directory, ".flower-browser-process.json"), []byte("unresolved receipt"), 0600)
	if _, err := r.ClearBrowserCache(t.Context(), meta, "browser-main"); !IsManagedBrowserInUse(err) {
		t.Fatal("unresolved process accepted")
	}
	os.Remove(filepath.Join(directory, ".flower-browser-process.json"))
	for _, id := range []string{"../browser-main", "unknown", "browser-main/Default"} {
		if _, err := r.ClearBrowserCache(t.Context(), meta, id); err == nil {
			t.Fatalf("accepted %s", id)
		}
	}
	denied := *meta
	denied.CanExecute = false
	if _, err := r.ClearBrowserCache(t.Context(), &denied, "browser-main"); err == nil {
		t.Fatal("missing execute authority accepted")
	}
	result, err := r.ClearBrowserCache(t.Context(), meta, "browser-main")
	if err != nil || result.Files != int64(len(browserCachePaths)) {
		t.Fatalf("%+v %v", result, err)
	}
	for _, name := range []string{"Default/Cookies", "Default/History", "Default/Preferences", "Default/Local Storage/data", "downloads/data"} {
		if _, err := os.Stat(filepath.Join(directory, name)); err != nil {
			t.Fatalf("profile data removed: %s", name)
		}
	}
	again, err := r.ClearBrowserCache(t.Context(), meta, "browser-main")
	if err != nil || again.Bytes != 0 {
		t.Fatalf("empty cleanup: %+v %v", again, err)
	}
}
func TestBrowserCacheRejectsSymlinkedProfiles(t *testing.T) {
	state, external := t.TempDir(), t.TempDir()
	os.MkdirAll(filepath.Join(state, "computer"), 0700)
	os.Symlink(external, filepath.Join(state, "computer", "profiles"))
	r := NewComputerUseRuntime(NewTargetRegistry(), map[string]TargetToolExecutor{"browser-main": NewPlaywrightTargetExecutor("/bin/sh", filepath.Join(state, "helper.mjs"), filepath.Join(state, "computer", "profiles"))}, filepath.Join(state, "media"))
	t.Cleanup(func() { r.Close() })
	if _, err := r.ClearBrowserCache(t.Context(), &session.Meta{CanRead: true, CanWrite: true, CanExecute: true}, "browser-main"); err == nil {
		t.Fatal("linked profiles admitted")
	}
}
