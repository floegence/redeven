package ai

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai/threadstore"
)

type deletedSummaryThreadRuntime struct{ flruntime.ThreadService }

func TestFlowerConvertedServicePublishesWithoutHistoricalMigration(t *testing.T) {
	state, _ := loadFlowerUpgradeFixture(t, "10ce4c152-lifecycle")
	opts := fixtureMaintenanceOptions(t, state)
	opts.DeferExecution = true
	calls := fixtureModelServer(t, &opts)
	var migrations atomic.Int32
	opts.StoreStartupProgress = func(phase FloretStoreStartupPhase) {
		if phase == FloretStoreStartupMigrating {
			migrations.Add(1)
		}
	}
	type result struct {
		service *Service
		err     error
	}
	completed := make(chan result, 1)
	go func() { service, err := NewServiceContext(t.Context(), opts); completed <- result{service, err} }()
	var value result
	select {
	case value = <-completed:
	case <-time.After(2 * time.Second):
		value = <-completed
		if value.service != nil {
			_ = value.service.Close()
		}
		t.Fatal("service publication waited for unrelated historical display preparation")
	}
	if value.err != nil {
		t.Fatal(value.err)
	}
	if err := value.service.Close(); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 0 || migrations.Load() != 0 {
		t.Fatal("converted store dispatched a provider or started another migration")
	}
}

func (deletedSummaryThreadRuntime) Summary(context.Context, identity.ThreadID) (flruntime.ThreadSummary, error) {
	return flruntime.ThreadSummary{}, flruntime.ErrThreadDeleted
}

func TestStartupPreparationSkipsDeletedCanonicalThread(t *testing.T) {
	service := newSendTurnTestService(t)
	if _, err := service.CreateThread(t.Context(), testSendTurnMeta(), "deleted during recovery", "", "", ""); err != nil {
		t.Fatal(err)
	}
	service.threadRuntime = deletedSummaryThreadRuntime{ThreadService: service.threadRuntime}
	if err := service.prepareStartupThreads(t.Context()); err != nil {
		t.Fatalf("deleted canonical thread blocked startup preparation: %v", err)
	}
}

func TestFlowerPreparationWaitCancellationDoesNotStopWorker(t *testing.T) {
	state, _ := loadFlowerUpgradeFixture(t, "10ce4c152-lifecycle")
	opts := fixtureMaintenanceOptions(t, state)
	calls := fixtureModelServer(t, &opts)
	opts.DeferExecution = true
	started, release := make(chan struct{}), make(chan struct{})
	releaseWorker := func() {
		select {
		case <-release:
		default:
			close(release)
		}
	}
	opts.StoreStartupProgress = func(phase FloretStoreStartupPhase) {
		if phase == FloretStoreStartupPreparing {
			close(started)
			<-release
		}
	}
	svc, err := NewServiceContext(t.Context(), opts)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		releaseWorker()
		_ = svc.Close()
	})
	svc.startStartupPreparation()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("startup preparation did not start")
	}
	waitCtx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := svc.waitForStartupPreparation(waitCtx); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled wait = %v, want context cancellation", err)
	}
	svc.startupPreparationMu.Lock()
	stillRunning := svc.startupPreparationRun
	svc.startupPreparationMu.Unlock()
	if !stillRunning {
		t.Fatal("cancelling the wait stopped the Host-owned worker")
	}
	releaseWorker()
	waitCtx, cancel = context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	if err := svc.waitForStartupPreparation(waitCtx); err != nil {
		t.Fatalf("preparation after cancelled wait: %v", err)
	}
	if calls.Load() != 0 {
		t.Fatalf("startup preparation dispatched %d provider requests", calls.Load())
	}
}

func TestFlowerDeferredServiceDoesNotStartProductRecovery(t *testing.T) {
	state, _ := loadFlowerUpgradeFixture(t, "10ce4c152-lifecycle")
	opts := fixtureMaintenanceOptions(t, state)
	opts.DeferExecution = true
	providerCalls := fixtureModelServer(t, &opts)
	var preparationCalls atomic.Int32
	opts.StoreStartupProgress = func(phase FloretStoreStartupPhase) {
		if phase == FloretStoreStartupPreparing {
			preparationCalls.Add(1)
		}
	}
	service, err := NewServiceContext(t.Context(), opts)
	if err != nil {
		t.Fatal(err)
	}
	if err := service.Close(); err != nil {
		t.Fatal(err)
	}
	if preparationCalls.Load() != 0 || providerCalls.Load() != 0 {
		t.Fatalf("deferred service started preparation=%d provider=%d", preparationCalls.Load(), providerCalls.Load())
	}
}

func TestFlowerPreparationIgnoresDamagedHistoricalSnapshots(t *testing.T) {
	state, _ := loadFlowerUpgradeFixture(t, "10ce4c152-lifecycle")
	opts := fixtureMaintenanceOptions(t, state)
	path := filepath.Join(state, flowerMaintenanceDir, "snapshots", "00000000000000000000000000000000")
	if err := os.MkdirAll(path, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(path, "manifest.json"), []byte("broken"), 0600); err != nil {
		t.Fatal(err)
	}
	service, err := NewServiceContext(t.Context(), opts)
	if err != nil {
		t.Fatal(err)
	}
	if err := service.Activate(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := service.Close(); err != nil {
		t.Fatal(err)
	}
	if raw, err := os.ReadFile(filepath.Join(path, "manifest.json")); err != nil || string(raw) != "broken" {
		t.Fatalf("runtime touched unrelated snapshot: %v", err)
	}
}

func TestFlowerMaintenanceRejectsSymlinksAndOversizedJSON(t *testing.T) {
	state, _ := loadFlowerUpgradeFixture(t, "10ce4c152")
	out := t.TempDir()
	if err := os.Symlink(out, filepath.Join(state, flowerMaintenanceDir)); err != nil {
		t.Fatal(err)
	}
	if _, err := NewServiceContext(t.Context(), fixtureMaintenanceOptions(t, state)); err == nil {
		t.Fatal("followed maintenance symlink")
	}
	entries, err := os.ReadDir(out)
	if err != nil || len(entries) != 0 {
		t.Fatal("modified symlink target")
	}
	path := filepath.Join(t.TempDir(), "large.json")
	if err := os.WriteFile(path, append([]byte("{}"), bytes.Repeat([]byte(" "), 32<<20)...), 0600); err != nil {
		t.Fatal(err)
	}
	if err := readMaintenanceJSON(path, &struct{}{}); err == nil {
		t.Fatal("accepted oversized JSON")
	}
}

func TestFlowerUpgradePreparesSelectedDisplayOnRead(t *testing.T) {
	state, _ := loadFlowerUpgradeFixture(t, "10ce4c152-lifecycle")
	opts := fixtureMaintenanceOptions(t, state)
	opts.DeferExecution = true
	calls := fixtureModelServer(t, &opts)
	svc, err := NewServiceContext(t.Context(), opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	if svc.floretThreadReadiness == nil {
		t.Fatal("display readiness is unavailable")
	}
	settings, _, _, err := svc.threadsDB.ListThreadSettingsForRecoveryPage(t.Context(), threadstore.ThreadSettingsRecoveryCursor{}, 200)
	if err != nil || len(settings) == 0 {
		t.Fatalf("historical settings: %d %v", len(settings), err)
	}
	for _, setting := range settings {
		id := identity.ThreadID(setting.ThreadID)
		if current, _, err := readFlowerHistory(t.Context(), svc.threadRuntime, threadquery.Scope{Authority: "upgrade-fixture", ThreadIDs: []identity.ThreadID{id}}, flruntime.ThreadWindowInput{ThreadID: id, Limit: 24}); err != nil || current.ThreadID != id {
			t.Fatalf("selected history read: %s %v", current.ThreadID, err)
		}

	}
	if calls.Load() != 0 {
		t.Fatal("display preparation dispatched a provider")
	}
}
