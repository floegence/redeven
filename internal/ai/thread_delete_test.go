package ai

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	_ "modernc.org/sqlite"
)

func TestDeleteThreadRetriesProductCleanupAfterCanonicalDelete(t *testing.T) {
	stateDir := t.TempDir()
	cfg := &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{
		ID: "openai", Type: "openai", BaseURL: "https://api.openai.com/v1", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}},
	}}}
	// Inject schema failures before activation; startup maintenance writes must
	// not race this test-owned SQLite connection. Deletion is a canonical
	// storage operation and does not require provider execution.
	svc, err := NewService(Options{
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: stateDir, AgentHomeDir: stateDir,
		Shell: "/bin/bash", Config: cfg, PersistOpTimeout: time.Second, DeferExecution: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = svc.Close() })
	meta := &session.Meta{
		EndpointID: "env_delete_retry", NamespacePublicID: "ns_delete_retry", ChannelID: "ch_delete_retry",
		UserPublicID: "user_delete_retry", UserEmail: "delete@example.com", CanRead: true, CanWrite: true, CanExecute: true,
	}
	thread, err := svc.CreateThread(context.Background(), meta, "delete retry", "openai/gpt-5-mini", "approval_required", "")
	if err != nil {
		t.Fatal(err)
	}

	db, err := sql.Open("sqlite", filepath.Join(stateDir, "ai", "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if _, err := db.Exec(`CREATE TRIGGER fail_product_thread_delete BEFORE DELETE ON ai_thread_settings BEGIN SELECT RAISE(ABORT, 'injected product cleanup failure'); END`); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteThread(context.Background(), meta, thread.ThreadID, false); err == nil {
		t.Fatal("delete succeeded despite injected product cleanup failure")
	}
	if _, err := svc.threadRuntime.View(context.Background(), identity.ThreadID(thread.ThreadID)); !errors.Is(err, flruntime.ErrThreadDeleted) && !errors.Is(err, flruntime.ErrThreadNotFound) {
		t.Fatalf("canonical thread remained after partial delete: %v", err)
	}
	if _, err := db.Exec(`DROP TRIGGER fail_product_thread_delete`); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteThread(context.Background(), meta, thread.ThreadID, false); err != nil {
		t.Fatalf("retry product cleanup after canonical delete: %v", err)
	}
	if settings, err := svc.threadsDB.GetThreadSettings(context.Background(), meta.EndpointID, thread.ThreadID); err != nil || settings != nil {
		t.Fatalf("product settings after retry = %#v, %v", settings, err)
	}
	if err := svc.DeleteThread(context.Background(), meta, thread.ThreadID, false); err != nil {
		t.Fatalf("delete absent product catalog should be idempotent: %v", err)
	}
}

func TestDeleteThreadWithoutSettingsDoesNotReadFloret(t *testing.T) {
	store, err := threadstore.Open(filepath.Join(t.TempDir(), "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := &Service{threadsDB: store, threadRuntime: nil}
	meta := &session.Meta{EndpointID: "env_absent", UserPublicID: "user", CanRead: true, CanWrite: true, CanExecute: true}
	if err := svc.DeleteThread(t.Context(), meta, "thread_absent", false); err != nil {
		t.Fatalf("absent DELETE with unavailable Floret runtime: %v", err)
	}
}

type deleteCommandProbe struct {
	flruntime.ThreadService
	inputs []flruntime.DeleteThreadInput
}

func (*deleteCommandProbe) Cancel(context.Context, flruntime.CancelInput) (flruntime.ThreadView, error) {
	return flruntime.ThreadView{}, errors.New("unexpected independent stop before delete")
}

func (p *deleteCommandProbe) Delete(_ context.Context, in flruntime.DeleteThreadInput) error {
	p.inputs = append(p.inputs, in)
	return flruntime.ErrStaleAuthority
}

func TestForceDeleteReservesForkGateWithoutWaitingForExecution(t *testing.T) {
	s := newSendTurnTestServiceWithActivation(t, true)
	meta := testSendTurnMeta()
	thread, err := s.CreateThread(t.Context(), meta, "Active lease", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	id := thread.ThreadID
	space, err := prepareTaskFiles(s.stateDir, id)
	if err != nil {
		t.Fatal(err)
	}
	marker := filepath.Join(space.Scratch, "keep")
	if err := os.WriteFile(marker, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	probe := &deleteCommandProbe{ThreadService: s.threadRuntime}
	s.threadRuntime = probe
	defer func() { s.threadRuntime = probe.ThreadService }()
	releaseFork, err := s.taskFiles.freeze(t.Context(), id)
	if err != nil {
		t.Fatal(err)
	}
	defer releaseFork()
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	if err := s.DeleteThread(ctx, meta, id, true); !errors.Is(err, context.DeadlineExceeded) || len(probe.inputs) != 0 {
		t.Fatalf("delete during fork: %v, commands %v", err, probe.inputs)
	}
	releaseFork()
	releaseRun, err := s.taskFiles.acquire(t.Context(), id)
	if err != nil {
		t.Fatal(err)
	}
	defer releaseRun()
	ctx, cancel = context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	want := flruntime.DeleteThreadInput{ThreadID: identity.ThreadID(id), RequestKey: flruntime.RequestKey("delete:" + id)}
	if err := s.DeleteThread(ctx, meta, id, true); !errors.Is(err, flruntime.ErrStaleAuthority) || len(probe.inputs) != 1 || probe.inputs[0] != want {
		t.Fatalf("delete during execution: %v, commands %v", err, probe.inputs)
	}
	releaseRun()
	if release, ok := s.taskFiles.tryFreeze(id); !ok {
		t.Fatal("failed deletion retained file reservation")
	} else {
		release()
	}
	if b, err := os.ReadFile(marker); err != nil || string(b) != "original" {
		t.Fatalf("working file after failed deletion: %q, %v", b, err)
	}
	if settings, err := s.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, id); err != nil || settings == nil {
		t.Fatalf("lost product ownership after failed deletion: %v", err)
	}
}
