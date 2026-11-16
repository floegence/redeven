package storagecontract

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestInventoryCompletesLargeOwnersWithoutStarvingLaterLocations(t *testing.T) {
	root := t.TempDir()
	owner := filepath.Join(root, PluginRelative)
	if err := os.MkdirAll(owner, 0700); err != nil {
		t.Fatal(err)
	}
	for i := range 20010 {
		if err := os.WriteFile(filepath.Join(owner, fmt.Sprintf("%05d", i)), []byte("abc"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(filepath.Join(root, "audit"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "audit", "event"), []byte("audit"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, entry := range Inventory(t.Context(), root) {
		if !entry.Complete {
			t.Fatalf("owner was truncated: %+v", entry)
		}
		if entry.ID == "plugins" && entry.Bytes != 60030 {
			t.Fatalf("plugin size: %+v", entry)
		}
		if entry.ID == "audit" && entry.Bytes != 5 {
			t.Fatalf("later owner: %+v", entry)
		}
	}
}

func TestInventoryCountsNestedLinksWithoutReadingTheirTargets(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "ai"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "ai", "threads.sqlite"), []byte("opaque"), 0600); err != nil {
		t.Fatal(err)
	}
	external := t.TempDir()
	if err := os.WriteFile(filepath.Join(external, "private"), []byte("outside the measured location"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(external, filepath.Join(root, "ai", "external")); err != nil {
		t.Fatal(err)
	}
	for _, entry := range Inventory(context.Background(), root) {
		if entry.ID == "flower" && (entry.Bytes != int64(6+len(external)) || !entry.Complete || !entry.Present) {
			t.Fatalf("%+v", entry)
		}
		if entry.ID == "notes" && (!entry.Complete || entry.Present) {
			t.Fatalf("%+v", entry)
		}
	}
}
func TestInventoryNeverFollowsSymlinkedAncestor(t *testing.T) {
	root, external := t.TempDir(), t.TempDir()
	os.MkdirAll(filepath.Join(external, "notes"), 0700)
	os.WriteFile(filepath.Join(external, "notes", "private"), []byte("secret"), 0600)
	os.Symlink(external, filepath.Join(root, "apps"))
	for _, entry := range Inventory(context.Background(), root) {
		if entry.ID == "notes" && (entry.Bytes != 0 || entry.Complete) {
			t.Fatalf("escaped root: %+v", entry)
		}
	}
}

func TestInventoryCanceledRequestCannotClaimCompletedStatistics(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	for _, entry := range Inventory(ctx, t.TempDir()) {
		if entry.Complete || entry.Bytes != 0 {
			t.Fatalf("canceled inventory: %+v", entry)
		}
	}
}

func TestInventoryUnreadableLocationHasNoPartialBytes(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root bypasses filesystem permissions")
	}
	root := t.TempDir()
	owner := filepath.Join(root, "ai")
	blocked := filepath.Join(owner, "blocked")
	if err := os.MkdirAll(blocked, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(owner, "visible"), []byte("visible bytes"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(blocked, 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(blocked, 0700) })
	for _, entry := range Inventory(t.Context(), root) {
		if entry.ID == "flower" && (entry.Complete || entry.Bytes != 0 || entry.Files != 0 || len(entry.Parts) != 0 || !entry.Present) {
			t.Fatalf("unreadable location exposed a partial size: %+v", entry)
		}
		if entry.ID == "notes" && !entry.Complete {
			t.Fatalf("unreadable location starved a later owner: %+v", entry)
		}
	}
}

func TestInventoryBreakdownAccountsForAllChildrenWithoutAnotherScan(t *testing.T) {
	root := t.TempDir()
	owner := filepath.Join(root, "ai")
	if err := os.MkdirAll(filepath.Join(owner, "nested"), 0700); err != nil {
		t.Fatal(err)
	}
	var total int64
	for i := range 20 {
		size := i + 1
		if err := os.WriteFile(filepath.Join(owner, fmt.Sprintf("file-%02d", i)), make([]byte, size), 0600); err != nil {
			t.Fatal(err)
		}
		total += int64(size)
	}
	if err := os.WriteFile(filepath.Join(owner, "nested", "large"), make([]byte, 100), 0600); err != nil {
		t.Fatal(err)
	}
	for _, entry := range Inventory(t.Context(), root) {
		if entry.ID != "flower" {
			continue
		}
		if !entry.Complete || entry.Bytes != total+100 || entry.Files != 21 || entry.Directories != 1 || len(entry.Parts) != 12 || entry.OtherCount != 9 {
			t.Fatalf("breakdown: %+v", entry)
		}
		accounted := entry.OtherBytes
		for _, part := range entry.Parts {
			accounted += part.Bytes
		}
		if accounted != entry.Bytes || entry.Parts[0].Name != "nested" || entry.Parts[0].Files != 1 {
			t.Fatalf("unreconciled breakdown: %+v", entry)
		}
	}
}
