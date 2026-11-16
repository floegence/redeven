package cachecleanup

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestClearPinsOnlyOwnedCacheAndRejectsLinksBeforeRemovingFiles(t *testing.T) {
	state, outside := t.TempDir(), t.TempDir()
	os.MkdirAll(filepath.Join(state, "cache", "nested"), 0700)
	os.WriteFile(filepath.Join(state, "cache", "nested", "cache"), []byte("disposable"), 0600)
	os.WriteFile(filepath.Join(outside, "secret"), []byte("keep"), 0600)
	base, err := os.OpenRoot(state)
	if err != nil {
		t.Fatal(err)
	}
	defer base.Close()
	root, err := Open(base, "cache")
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	os.Symlink(outside, filepath.Join(state, "cache", "escape"))
	if _, err := Clear(t.Context(), root); !errors.Is(err, ErrUnsafe) {
		t.Fatalf("link accepted: %v", err)
	}
	if _, err := os.Stat(filepath.Join(state, "cache", "nested", "cache")); err != nil {
		t.Fatal("validation removed data")
	}
	os.Remove(filepath.Join(state, "cache", "escape"))
	result, err := Clear(t.Context(), root)
	if err != nil || result.Bytes != 10 || result.Files != 1 {
		t.Fatalf("%+v %v", result, err)
	}
	if body, _ := os.ReadFile(filepath.Join(outside, "secret")); string(body) != "keep" {
		t.Fatal("external data removed")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := Clear(ctx, root); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	os.Symlink(outside, filepath.Join(state, "redirect"))
	if _, err := Open(base, "redirect"); !errors.Is(err, ErrUnsafe) {
		t.Fatal("linked cache root accepted")
	}
}
