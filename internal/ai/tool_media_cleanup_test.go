package ai

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/runtimeservice"
)

func (store toolMediaStore) sweepUnreferenced(ctx context.Context, retained func(context.Context) ([]string, error)) (int, error) {
	return store.collectCandidates(ctx, func(ctx context.Context, candidates []string) (int, error) {
		refs, err := retained(ctx)
		if err != nil {
			return 0, err
		}
		_, removed, err := store.collectUnreferenced(ctx, candidates, refs)
		return removed, err
	})
}

func TestEmptyToolMediaSweepDoesNotReadCanonicalInventory(t *testing.T) {
	store := newToolMediaStore(t.TempDir())
	if err := os.WriteFile(filepath.Join(store.directory, "unmanaged"), []byte("leave alone"), 0600); err != nil {
		t.Fatal(err)
	}
	removed, err := store.sweepUnreferenced(t.Context(), func(context.Context) ([]string, error) {
		t.Fatal("empty sweep requested every canonical thread")
		return nil, nil
	})
	if err != nil || removed != 0 {
		t.Fatalf("removed=%d err=%v", removed, err)
	}
}

func TestForegroundAdmissionPreemptsMediaSweepAndIdleDrainsBacklog(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	store := newToolMediaStore(t.TempDir())
	dir := filepath.Join(store.directory, "images")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	for index := range 2450 {
		if err := os.WriteFile(filepath.Join(dir, fmt.Sprintf("%064x.png", index)), []byte("fixture"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	entered, interrupted := make(chan struct{}), make(chan struct{})
	reads := 0
	svc := &Service{lifecycleCtx: ctx, toolMedia: store, workloadAdmission: func(runtimeservice.ManagedWorkload) (func(), error) { return func() {}, nil }, workloadLeases: make(map[string]*aiWorkloadLease), mediaSweepWake: make(chan string, 1), floretMediaInventory: func(scan context.Context) (flruntime.MediaInventory, error) {
		reads++
		if reads == 1 {
			close(entered)
			<-scan.Done()
			close(interrupted)
			return flruntime.MediaInventory{}, scan.Err()
		}
		return flruntime.MediaInventory{Idle: true}, nil
	}}
	done := make(chan struct{})
	go func() { defer close(done); svc.runMediaSweeps() }()
	defer func() { cancel(); <-done }()
	svc.requestMediaSweep("startup")
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		t.Fatal("scan did not start")
	}
	for range 100 {
		svc.requestMediaSweep("periodic")
	}
	if len(svc.mediaSweepWake) != 0 {
		t.Fatal("overlapping maintenance ticks queued a second full inventory")
	}
	svc.requestMediaSweep("thread_delete")
	if len(svc.mediaSweepWake) != 1 {
		t.Fatal("deletion during a scan must schedule fresh inventory")
	}
	key, admitted, err := svc.admitAIUserTurn("endpoint", "thread", "request")
	if err != nil || !admitted {
		t.Fatalf("admission=%t %v", admitted, err)
	}
	select {
	case <-interrupted:
	case <-time.After(time.Second):
		t.Fatal("foreground did not preempt maintenance")
	}
	for range 100 {
		svc.requestMediaSweep("periodic")
	}
	if entries, err := os.ReadDir(dir); err != nil || len(entries) != 2450 {
		t.Fatalf("interrupted inventory removed data: count=%d err=%v", len(entries), err)
	}
	svc.rejectAIUserTurnLease(key, admitted)
	deadline := time.Now().Add(10 * time.Second)
	for {
		entries, err := os.ReadDir(dir)
		if err != nil {
			t.Fatal(err)
		}
		if len(entries) == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("idle backlog=%d", len(entries))
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	<-done
	if reads != 2 {
		t.Fatalf("inventory reads=%d", reads)
	}
}

func TestToolMediaCleanupPreservesSharedCanonicalBytesAndRemovesOrphans(t *testing.T) {
	store := newToolMediaStore(t.TempDir())
	body := imageReadFixture(t, "png")
	attachment, _, snapshot, err := imageSnapshot(body, "retained.png")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.put(t.Context(), attachment, snapshot); err != nil {
		t.Fatal(err)
	}
	orphan, _, orphanBody, err := imageSnapshot(imageReadFixture(t, "jpeg"), "orphan.jpg")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.put(t.Context(), orphan, orphanBody); err != nil {
		t.Fatal(err)
	}
	frame, computer := computerFrameFixture(t)
	if err := store.put(t.Context(), computer, frame); err != nil {
		t.Fatal(err)
	}
	// Duplicate ownership is intentionally represented only by canonical refs.
	retained := func(context.Context) ([]string, error) {
		return []string{attachment.ResourceRef, attachment.ResourceRef, computer.ResourceRef}, nil
	}
	count, err := store.sweepUnreferenced(t.Context(), retained)
	if err != nil || count != 1 {
		t.Fatalf("sweep=%d %v", count, err)
	}
	recovered, err := store.read(t.Context(), attachment.ResourceRef)
	if err != nil || !bytes.Equal(recovered, body) {
		t.Fatalf("shared snapshot=%v", err)
	}
	if _, err := store.read(t.Context(), orphan.ResourceRef); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("orphan=%v", err)
	}
	if _, err := store.read(t.Context(), computer.ResourceRef); err != nil {
		t.Fatalf("computer frame=%v", err)
	}
	count, err = store.sweepUnreferenced(t.Context(), func(context.Context) ([]string, error) { return nil, nil })
	if err != nil || count != 2 {
		t.Fatalf("last owner removal=%d %v", count, err)
	}
}

func TestToolMediaCleanupFailsClosedOnAuthorityError(t *testing.T) {
	store := newToolMediaStore(t.TempDir())
	body, attachment := computerFrameFixture(t)
	if err := store.put(t.Context(), attachment, body); err != nil {
		t.Fatal(err)
	}
	authorityError := errors.New("canonical retention read failed")
	count, err := store.sweepUnreferenced(t.Context(), func(context.Context) ([]string, error) { return nil, authorityError })
	if count != 0 || !errors.Is(err, authorityError) {
		t.Fatalf("authority failure=%d %v", count, err)
	}
	if _, err := store.read(t.Context(), attachment.ResourceRef); err != nil {
		t.Fatal("authority failure removed bytes")
	}
}

func TestToolMediaCleanupChecksExecutionWhileHoldingWriteGate(t *testing.T) {
	store := newToolMediaStore(t.TempDir())
	body, attachment := computerFrameFixture(t)
	if err := store.put(t.Context(), attachment, body); err != nil {
		t.Fatal(err)
	}
	svc := &Service{toolMedia: store, floretMediaInventory: func(context.Context) (flruntime.MediaInventory, error) {
		if _, release, acquired := store.writes.collect(t.Context()); acquired {
			release()
			t.Fatal("canonical retention was read outside the media write gate")
		}
		return flruntime.MediaInventory{Idle: false}, nil
	}}
	if removed, err := svc.sweepToolMedia(t.Context(), false); removed != 0 || !errors.Is(err, errToolMediaExecutionActive) {
		t.Fatalf("unfinished execution sweep=%d %v", removed, err)
	}
	if _, err := store.read(t.Context(), attachment.ResourceRef); err != nil {
		t.Fatal("unfinished execution lost a pending snapshot")
	}
	if removed, err := svc.sweepToolMedia(t.Context(), true); removed != 1 || err != nil {
		t.Fatalf("deferred execution sweep=%d %v", removed, err)
	}
}

func TestToolMediaCleanupRunsAfterActivation(t *testing.T) {
	state := t.TempDir()
	store := newToolMediaStore(filepath.Join(state, "computer", "keyframes"))
	body, attachment := computerFrameFixture(t)
	if err := store.put(t.Context(), attachment, body); err != nil {
		t.Fatal(err)
	}
	svc, err := NewServiceContext(t.Context(), fixtureMaintenanceOptions(t, state))
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	if _, err := store.read(t.Context(), attachment.ResourceRef); err != nil {
		t.Fatalf("preparation removed media before activation: %v", err)
	}
	if err := svc.Activate(t.Context()); err != nil {
		t.Fatal(err)
	}
	waitForToolMediaRemoval(t, store, attachment.ResourceRef)
}

func waitForToolMediaRemoval(t *testing.T, store toolMediaStore, ref string) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		_, err := store.read(t.Context(), ref)
		if errors.Is(err, os.ErrNotExist) {
			break
		}
		if err != nil || time.Now().After(deadline) {
			t.Fatalf("background cleanup did not collect the unadmitted snapshot: %v", err)
		}
		time.Sleep(time.Millisecond)
	}
}

func TestToolMediaWriterPreemptsMaintenance(t *testing.T) {
	store := newToolMediaStore(t.TempDir())
	body, attachment := computerFrameFixture(t)
	if err := store.put(t.Context(), attachment, body); err != nil {
		t.Fatal(err)
	}
	entered := make(chan struct{})
	done := make(chan error, 1)
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	go func() {
		removed, err := store.sweepUnreferenced(ctx, func(ctx context.Context) ([]string, error) {
			close(entered)
			<-ctx.Done()
			// Cancellation must be checked even if a collector returns a partial result.
			return nil, nil
		})
		if removed != 0 {
			done <- errors.New("cancelled scan deleted media")
			return
		}
		done <- err
	}()
	<-entered
	writeCtx, stop := context.WithTimeout(t.Context(), 500*time.Millisecond)
	defer stop()
	if err := store.put(writeCtx, attachment, body); err != nil {
		t.Fatalf("interactive write did not preempt maintenance: %v", err)
	}
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatalf("maintenance should yield: %v", err)
	}
	if _, err := store.read(t.Context(), attachment.ResourceRef); err != nil {
		t.Fatalf("retained media lost: %v", err)
	}
}

func TestToolMediaWriterCancellationWhileInventoryIsBlocked(t *testing.T) {
	store := newToolMediaStore(t.TempDir())
	body, attachment := computerFrameFixture(t)
	if err := store.put(t.Context(), attachment, body); err != nil {
		t.Fatal(err)
	}
	entered, release, swept := make(chan struct{}), make(chan struct{}), make(chan struct{})
	defer func() { close(release); <-swept }()
	go func() {
		defer close(swept)
		_, _ = store.sweepUnreferenced(t.Context(), func(context.Context) ([]string, error) {
			close(entered)
			<-release
			return nil, errors.New("inventory unavailable")
		})
	}()
	select {
	case <-entered:
	case <-time.After(2 * time.Second):
		t.Fatal("inventory did not start")
	}
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { done <- store.put(ctx, attachment, body) }()
	deadline := time.Now().Add(time.Second)
	for {
		store.writes.mu.Lock()
		queued := store.writes.writers > 0
		store.writes.mu.Unlock()
		if queued {
			break
		}
		if time.Now().After(deadline) {
			cancel()
			t.Fatal("writer did not queue")
		}
		time.Sleep(time.Millisecond)
	}
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("cancel: %v", err)
		}
	case <-time.After(500 * time.Millisecond):
		t.Fatal("cancelled writer waited for inventory release")
	}
}

func TestToolMediaMaintenanceSkipsBusyWriter(t *testing.T) {
	store := newToolMediaStore(t.TempDir())
	release, err := store.writes.write(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	called := false
	removed, err := store.sweepUnreferenced(t.Context(), func(context.Context) ([]string, error) { called = true; return nil, nil })
	if removed != 0 || called || !errors.Is(err, errToolMediaMaintenanceBusy) {
		t.Fatalf("maintenance waited or scanned: %d %v %v", removed, called, err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := store.writes.write(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled writer: %v", err)
	}
}

func TestToolMediaConcurrentWritersPreserveBytes(t *testing.T) {
	store := newToolMediaStore(t.TempDir())
	body, attachment := computerFrameFixture(t)
	done := make(chan error, 24)
	for i := 0; i < 24; i++ {
		go func() { done <- store.put(t.Context(), attachment, body) }()
	}
	for i := 0; i < 24; i++ {
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
	got, err := store.read(t.Context(), attachment.ResourceRef)
	if err != nil || !bytes.Equal(got, body) {
		t.Fatalf("concurrent persistence: %v", err)
	}
	if removed, err := store.sweepUnreferenced(t.Context(), func(context.Context) ([]string, error) { return []string{attachment.ResourceRef}, nil }); err != nil || removed != 0 {
		t.Fatalf("retention after writes: %d %v", removed, err)
	}
}
