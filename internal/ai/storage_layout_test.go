package ai

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestFlowerStorageLayoutDoesNotReplayMaintenance(t *testing.T) {
	state := t.TempDir()
	if err := checkFlowerStorageLayout(t.Context(), state); err != nil {
		t.Fatal(err)
	}
	files, err := os.ReadDir(state)
	if err != nil || len(files) != 0 {
		t.Fatal("inspection initialized storage", err)
	}
	maintenance := filepath.Join(state, flowerMaintenanceDir)
	if err := os.Mkdir(maintenance, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(maintenance, "restore.json")
	marker := []byte("must remain untouched")
	if err := os.WriteFile(path, marker, 0600); err != nil {
		t.Fatal(err)
	}
	if err := checkFlowerStorageLayout(t.Context(), state); !errors.Is(err, errUnsettledFlowerReplacement) {
		t.Fatal(err)
	}
	actual, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(actual, marker) {
		t.Fatal("modified retired operation", err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := checkFlowerStorageLayout(ctx, state); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestFlowerStorageLayoutRejectsLinkedMemberTree(t *testing.T) {
	state := t.TempDir()
	external := t.TempDir()
	if err := os.Mkdir(filepath.Join(state, "ai"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(external, filepath.Join(state, "ai", "floret_threads.sqlite.d")); err != nil {
		t.Fatal(err)
	}
	if err := checkFlowerStorageLayout(t.Context(), state); err == nil {
		t.Fatal("admitted linked member tree")
	}
	files, err := os.ReadDir(external)
	if err != nil || len(files) != 0 {
		t.Fatal("touched external destination", err)
	}
}
