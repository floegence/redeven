package ai

import (
	"database/sql"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/tessiven"
)

func TestTessivenDeletePreservesBusyWorkAndDeletesOnlyOwnedConversations(t *testing.T) {
	svc := newSendTurnTestServiceWithActivation(t, true)
	meta := testSendTurnMeta()
	library, err := tessiven.Open(filepath.Join(t.TempDir(), "canvases.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer library.Close()
	svc.tessiven = library
	canvas, err := library.Create(t.Context(), "canvas", "Canvas")
	if err != nil {
		t.Fatal(err)
	}
	first, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "first", TessivenCanvasID: canvas.Canvas.ID})
	if err != nil {
		t.Fatal(err)
	}
	second, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "second", TessivenCanvasID: canvas.Canvas.ID})
	if err != nil {
		t.Fatal(err)
	}
	ordinary, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "ordinary"})
	if err != nil {
		t.Fatal(err)
	}
	root := identity.ThreadID(second.ThreadID)
	runtime := &tessivenActivityRuntime{ThreadService: svc.threadRuntime, summaries: map[identity.ThreadID]flruntime.ThreadSummary{}, children: map[identity.ThreadID][]flruntime.ThreadSummary{}}
	svc.threadRuntime = runtime
	for _, summary := range []flruntime.ThreadSummary{
		{Activity: flruntime.ThreadActivityActive},
		{Activity: flruntime.ThreadActivityIdle, QueueCount: 1},
		{Activity: flruntime.ThreadActivityIdle, Attention: flruntime.AttentionSummary{InputCount: 1}},
		{Activity: flruntime.ThreadActivityIdle, Attention: flruntime.AttentionSummary{ApprovalCount: 1}},
	} {
		runtime.summaries[root] = summary
		if err := svc.DeleteTessivenCanvas(t.Context(), meta, canvas.Canvas.ID, 1); !errors.Is(err, tessiven.ErrFlowerThreadBusy) {
			t.Fatalf("busy delete: %v", err)
		}
		if state, err := library.DeletionState(t.Context(), canvas.Canvas.ID); err != nil || state != "" {
			t.Fatal("busy rejection began deletion")
		}
	}
	runtime.summaries[root] = flruntime.ThreadSummary{Activity: flruntime.ThreadActivityIdle}
	runtime.children[root] = []flruntime.ThreadSummary{{ID: "busy-child"}}
	runtime.summaries["busy-child"] = flruntime.ThreadSummary{Activity: flruntime.ThreadActivityActive}
	if err := svc.DeleteTessivenCanvas(t.Context(), meta, canvas.Canvas.ID, 1); !errors.Is(err, tessiven.ErrFlowerThreadBusy) {
		t.Fatalf("child work: %v", err)
	}
	delete(runtime.children, root)
	runtime.work = map[identity.ThreadID][]flruntime.HostWork{root: {{WorkID: "pending", State: "bound"}}}
	if err := svc.DeleteTessivenCanvas(t.Context(), meta, canvas.Canvas.ID, 1); !errors.Is(err, tessiven.ErrFlowerThreadBusy) {
		t.Fatalf("host work: %v", err)
	}
	runtime.work = nil
	foreign := *meta
	foreign.NamespacePublicID = "other"
	if err := svc.DeleteTessivenCanvas(t.Context(), &foreign, canvas.Canvas.ID, 1); !errors.Is(err, tessiven.ErrPermissionDenied) {
		t.Fatalf("foreign owner: %v", err)
	}
	readonly := *meta
	readonly.CanWrite = false
	if err := svc.DeleteTessivenCanvas(t.Context(), &readonly, canvas.Canvas.ID, 1); !errors.Is(err, tessiven.ErrPermissionDenied) {
		t.Fatalf("read only: %v", err)
	}
	svc.threadRuntime = runtime.ThreadService
	if err := svc.DeleteThread(t.Context(), meta, first.ThreadID, true); !errors.Is(err, tessiven.ErrFlowerThreadReferenced) {
		t.Fatalf("ordinary deletion bypass: %v", err)
	}
	if err := svc.DeleteTessivenCanvas(t.Context(), meta, canvas.Canvas.ID, 1); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{first.ThreadID, second.ThreadID} {
		if _, err := svc.threadRuntime.View(t.Context(), identity.ThreadID(id)); !errors.Is(err, flruntime.ErrThreadDeleted) && !errors.Is(err, flruntime.ErrThreadNotFound) {
			t.Fatalf("conversation retained: %v", err)
		}
		if settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, id); err != nil || settings != nil {
			t.Fatalf("settings retained: %+v %v", settings, err)
		}
	}
	if _, err := svc.threadRuntime.View(t.Context(), identity.ThreadID(ordinary.ThreadID)); err != nil {
		t.Fatal("unrelated conversation changed", err)
	}
	if err := svc.DeleteTessivenCanvas(t.Context(), meta, canvas.Canvas.ID, 1); err != nil {
		t.Fatalf("retry: %v", err)
	}
}

func TestTessivenDeleteResumesCanonicalCleanupAndBlocksAdmission(t *testing.T) {
	svc := newSendTurnTestServiceWithActivation(t, true)
	meta := testSendTurnMeta()
	library, err := tessiven.Open(filepath.Join(t.TempDir(), "canvases.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer library.Close()
	svc.tessiven = library
	canvas, err := library.Create(t.Context(), "canvas", "Canvas")
	if err != nil {
		t.Fatal(err)
	}
	thread, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "owned", TessivenCanvasID: canvas.Canvas.ID})
	if err != nil {
		t.Fatal(err)
	}
	child, err := svc.threadRuntime.Create(t.Context(), flruntime.CreateThreadInput{ParentThreadID: identity.ThreadID(thread.ThreadID), TaskName: "child", TaskDescription: "Child fixture", HostProfileRef: "reviewer", ForkMode: "mission_only", RequestKey: "delete-child"})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.ensureChildThreadSettings(t.Context(), &run{sessionMeta: meta, endpointID: meta.EndpointID, threadID: thread.ThreadID, permissionType: FlowerPermissionReadonly}, child.ThreadID.String(), thread.ThreadID); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(svc.stateDir, "ai", "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`CREATE TRIGGER reject_tessiven_cleanup BEFORE DELETE ON ai_thread_settings BEGIN SELECT RAISE(ABORT,'injected'); END`); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteTessivenCanvas(t.Context(), meta, canvas.Canvas.ID, 1); err == nil {
		t.Fatal("injected cleanup succeeded")
	}
	c, err := library.Canvas(t.Context(), canvas.Canvas.ID)
	if err != nil || !c.Deleting {
		t.Fatalf("missing retry state: %+v %v", c, err)
	}
	if _, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "late", TessivenCanvasID: canvas.Canvas.ID}); !errors.Is(err, tessiven.ErrDeleting) {
		t.Fatalf("new thread admitted: %v", err)
	}
	if _, err := svc.lockTessivenExecution(t.Context(), thread.ThreadID); !errors.Is(err, tessiven.ErrDeleting) {
		t.Fatalf("execution admitted: %v", err)
	}
	if _, err := db.Exec(`DROP TRIGGER reject_tessiven_cleanup`); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteTessivenCanvas(t.Context(), meta, canvas.Canvas.ID, 1); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{thread.ThreadID, child.ThreadID.String()} {
		if settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, id); err != nil || settings != nil {
			t.Fatalf("resumed cleanup retained %s: %+v %v", id, settings, err)
		}
	}
	if _, err := library.Canvas(t.Context(), canvas.Canvas.ID); !errors.Is(err, tessiven.ErrNotFound) {
		t.Fatalf("canvas retained: %v", err)
	}
}
