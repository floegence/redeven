package storagecontract

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func BenchmarkInventoryTree(b *testing.B) {
	root := b.TempDir()
	// Dependency-like trees exercise path resolution cost without reading content.
	for directory := range 100 {
		parent := filepath.Join(root, "apps", "plugins", fmt.Sprintf("package-%03d", directory), "a", "b", "c", "d", "e")
		if err := os.MkdirAll(parent, 0700); err != nil {
			b.Fatal(err)
		}
		for file := range 200 {
			if err := os.WriteFile(filepath.Join(parent, fmt.Sprintf("file-%03d", file)), []byte("measurement"), 0600); err != nil {
				b.Fatal(err)
			}
		}
	}
	b.ResetTimer()
	for b.Loop() {
		entries := Inventory(context.Background(), root)
		for _, entry := range entries {
			if entry.ID == "plugins" && (!entry.Complete || entry.Bytes != 220000) {
				b.Fatalf("incomplete benchmark: %+v", entry)
			}
		}
	}
}

func BenchmarkInspectorCached(b *testing.B) {
	inspector := NewInspector(b.TempDir())
	inspector.Read(false)
	<-inspector.done
	b.Cleanup(inspector.Close)
	b.ResetTimer()
	for b.Loop() {
		inspector.Read(false)
	}
}
