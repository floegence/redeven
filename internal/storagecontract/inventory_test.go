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
		if entry.ID == "workbench" && (!entry.Complete || entry.Present) {
			t.Fatalf("%+v", entry)
		}
	}
}
func TestInventoryNeverFollowsSymlinkedAncestor(t *testing.T) {
	root, external := t.TempDir(), t.TempDir()
	os.MkdirAll(filepath.Join(external, "workbench"), 0700)
	os.WriteFile(filepath.Join(external, "workbench", "private"), []byte("secret"), 0600)
	os.Symlink(external, filepath.Join(root, "apps"))
	for _, entry := range Inventory(context.Background(), root) {
		if entry.ID == "workbench" && (entry.Bytes != 0 || entry.Complete) {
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
		if entry.ID == "workbench" && !entry.Complete {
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

func TestInventoryAssignsRetainedImagesToFlowerWithoutDuplicateComputerBytes(t *testing.T) {
	root := t.TempDir()
	for name, size := range map[string]int{
		"ai/threads.sqlite": 10, "task-files/thread-a/output": 20,
		"computer/keyframes/image.png": 100, "computer/keyframes/crops/crop.png": 50,
		"computer/browser/chrome": 30, "computer/profiles/keyframes": 7, "computer/keyframes-extra/keep": 3,
	} {
		path := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, make([]byte, size), 0600); err != nil {
			t.Fatal(err)
		}
	}
	entries := map[string]Entry{}
	var total int64
	for _, entry := range Inventory(t.Context(), root) {
		entries[entry.ID] = entry
		total += entry.Bytes
	}
	media, ok := entries["flower_media"]
	if !ok || !media.Complete || !media.Present || media.Bytes != 150 || media.Files != 2 || media.Directories != 1 || media.Path != filepath.Join(root, "computer", "keyframes") {
		t.Fatalf("missing Flower-owned image measurement: %+v", media)
	}
	computer := entries["computer"]
	if !computer.Complete || computer.Bytes != 40 || computer.Files != 3 || computer.Directories != 3 || len(computer.Parts) != 3 {
		t.Fatalf("computer counted another owner's images: %+v", computer)
	}
	for _, part := range computer.Parts {
		if part.Name == "keyframes" {
			t.Fatalf("media leaked into browser breakdown: %+v", part)
		}
	}
	if total != 220 {
		t.Fatalf("duplicated or lost bytes: %d", total)
	}
}

func TestInventoryKeepsComputerIndependentOfUnavailableFlowerMedia(t *testing.T) {
	for _, state := range []string{"missing", "symlink", "unreadable"} {
		t.Run(state, func(t *testing.T) {
			if state == "unreadable" && os.Geteuid() == 0 {
				t.Skip("root bypasses filesystem permissions")
			}
			root := t.TempDir()
			computer := filepath.Join(root, "computer")
			if err := os.MkdirAll(computer, 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(computer, "browser.sqlite"), []byte("legacy"), 0600); err != nil {
				t.Fatal(err)
			}
			media := filepath.Join(computer, "keyframes")
			if state == "symlink" {
				if err := os.Symlink(t.TempDir(), media); err != nil {
					t.Fatal(err)
				}
			}
			if state == "unreadable" {
				if err := os.Mkdir(media, 0000); err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { os.Chmod(media, 0700) })
			}
			found := false
			for _, entry := range Inventory(t.Context(), root) {
				if entry.ID == "computer" && (!entry.Complete || entry.Bytes != 6 || entry.Files != 1 || len(entry.Parts) != 1) {
					t.Fatalf("media blocked browser statistics: %+v", entry)
				}
				if entry.ID == "flower_media" {
					found = true
					if entry.Complete != (state == "missing") || entry.Bytes != 0 || entry.Files != 0 {
						t.Fatalf("unsafe media measurement: %+v", entry)
					}
				}
			}
			if !found {
				t.Fatal("Flower media location is missing")
			}
		})
	}
}

func TestInventoryIncludesIdentityCompanionsAndDeviceExcludesEnvironment(t *testing.T) {
	root := t.TempDir()
	state := filepath.Join(root, "shared", "environment")
	for _, name := range []string{"access-auth.sqlite", "access-auth.key", "access-auth.sqlite-wal", "access-identity.key", "local-ui-tls/server.pem", "web-entry/identity", "apps/containers/state"} {
		path := filepath.Join(state, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("1234"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	entries := Inventory(t.Context(), state)
	for _, entry := range entries {
		if entry.ID == "access" && (!entry.Complete || entry.Bytes != 12 || entry.Files != 3) {
			t.Fatalf("credential companions: %+v", entry)
		}
	}
	device := DeviceEntries(root)
	InspectEntries(t.Context(), root, device, []string{state}, func(_ int, entry Entry) {
		if entry.Bytes != 0 {
			t.Fatalf("device counted Environment data: %+v", entry)
		}
	})
}

func TestDeviceInventoryExcludesExactEnvironmentLocation(t *testing.T) {
	root := t.TempDir()
	inspector := NewDeviceInspector(root, filepath.Join(root, "shared"))
	defer inspector.Close()
	for _, entry := range inspector.Read(false).Entries {
		if entry.ID == "shared" {
			t.Fatal("counted Environment as device storage")
		}
	}
}
