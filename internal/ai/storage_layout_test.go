package ai

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/config"
)

func TestFlowerStorageOpensThroughSelectedRootAlias(t *testing.T) {
	for _, linked := range []string{"", "local-environment", "local-environment/ai"} {
		t.Run("state/"+linked, func(t *testing.T) {
			root := t.TempDir()
			alias := filepath.Join(t.TempDir(), "chosen")
			if err := os.Symlink(root, alias); err != nil {
				t.Fatal(err)
			}
			layout, err := config.LocalEnvironmentStateLayout(alias)
			if err != nil {
				t.Fatal(err)
			}
			outside := t.TempDir()
			if linked != "" {
				path := filepath.Join(root, linked)
				if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(outside, path); err != nil {
					t.Fatal(err)
				}
			}
			opts := fixtureMaintenanceOptions(t, layout.StateDir)
			opts.StateRoot = layout.StateRoot
			service, err := NewServiceContext(t.Context(), opts)
			if service != nil {
				t.Cleanup(func() {
					if err := service.Close(); err != nil {
						t.Error(err)
					}
				})
			}
			if linked == "" {
				if err != nil {
					t.Fatal(err)
				}
				if _, err := os.Stat(filepath.Join(root, "local-environment", "ai", "floret_threads.sqlite")); err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil {
				t.Fatal("opened a managed directory replaced by a symlink")
			}
			entries, err := os.ReadDir(outside)
			if err != nil || len(entries) != 0 {
				t.Fatalf("linked destination contains %v, err=%v", entries, err)
			}
		})
	}
}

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
