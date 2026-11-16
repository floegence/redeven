package storagecontract

import (
	"context"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func TestInspectorReadsNeverWaitForTraversalAndRefreshesCoalesce(t *testing.T) {
	s := NewInspector(t.TempDir())
	started, release := make(chan struct{}), make(chan struct{})
	var scans atomic.Int32
	s.inspect = func(ctx context.Context, root string, publish func(int, Entry)) {
		if scans.Add(1) == 1 {
			close(started)
		}
		first := Entries(root)[0]
		first.Complete, first.Present, first.Bytes, first.SampledAt = true, true, 17, 42
		publish(0, first)
		select {
		case <-ctx.Done():
			return
		case <-release:
		}
	}
	t.Cleanup(s.Close)
	first := s.Read(false)
	if !first.Scanning || first.Completed != 0 {
		t.Fatalf("cold snapshot: %+v", first)
	}
	<-started
	deadline := time.Now().Add(time.Second)
	for s.Read(false).Completed == 0 {
		if time.Now().After(deadline) {
			t.Fatal("completed location was withheld")
		}
	}
	for range 50 {
		current := s.Read(true)
		if !current.Scanning || current.Entries[0].Bytes != 17 {
			t.Fatalf("pending scan blocked completed measurements: %+v", current)
		}
	}
	if scans.Load() != 1 {
		t.Fatalf("duplicate scans: %d", scans.Load())
	}
	if first.Entries[0].Bytes != 0 {
		t.Fatal("published snapshot mutated")
	}
	close(release)
	s.Close()
	if s.Read(false).Scanning {
		t.Fatal("close did not retire scan")
	}
}

func TestInspectorCachesCompletedSnapshotAndRefreshRetainsMeasurements(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "config.json"), []byte("first"), 0600); err != nil {
		t.Fatal(err)
	}
	s := NewInspector(root)
	t.Cleanup(s.Close)
	wait := func() Snapshot {
		t.Helper()
		deadline := time.Now().Add(3 * time.Second)
		for {
			snapshot := s.Read(false)
			if !snapshot.Scanning {
				return snapshot
			}
			if time.Now().After(deadline) {
				t.Fatal("scan did not complete")
			}
			time.Sleep(time.Millisecond)
		}
	}
	completed := wait()
	if completed.Completed != len(completed.Entries) || completed.Entries[0].Bytes != 5 {
		t.Fatalf("incomplete snapshot: %+v", completed)
	}
	if err := os.WriteFile(filepath.Join(root, "config.json"), []byte("updated"), 0600); err != nil {
		t.Fatal(err)
	}
	cached := s.Read(false)
	if cached.Scanning || cached.Entries[0].Bytes != 5 {
		t.Fatal("warm read started another traversal")
	}
	refreshing := s.Read(true)
	if !refreshing.Scanning || refreshing.Entries[0].Bytes != 5 {
		t.Fatal("refresh discarded prior measurement")
	}
	if got := wait().Entries[0].Bytes; got != 7 {
		t.Fatalf("refresh bytes: %d", got)
	}
}

func TestInspectorCloseCancelsTraversal(t *testing.T) {
	s := NewInspector(t.TempDir())
	started := make(chan struct{})
	s.inspect = func(ctx context.Context, _ string, _ func(int, Entry)) { close(started); <-ctx.Done() }
	s.Read(false)
	<-started
	s.Close()
	if snapshot := s.Read(true); snapshot.Scanning || snapshot.SampledAt != 0 {
		t.Fatal("canceled scan claimed completion or restarted")
	}
}

func TestInspectorInvalidationDuringScanRequiresFreshPass(t *testing.T) {
	s := NewInspector(t.TempDir())
	t.Cleanup(s.Close)
	started, release := make(chan struct{}), make(chan struct{})
	s.inspect = func(ctx context.Context, _ string, _ func(int, Entry)) {
		close(started)
		select {
		case <-ctx.Done():
		case <-release:
		}
	}
	s.Read(false)
	<-started
	s.Invalidate()
	close(release)
	<-s.done
	s.inspect = func(context.Context, string, func(int, Entry)) {}
	if !s.Read(false).Scanning {
		t.Fatal("cleanup invalidation was lost to an older scan")
	}
}
