package ai

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/tessiven"
)

func TestStorageThreadTitleUsesScopedSummaryWithoutConversationView(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Storage title", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	counter := &countingListThreadRuntime{ThreadService: svc.threadRuntime, foregroundOnly: true}
	svc.threadRuntime = counter
	ctx := context.WithValue(t.Context(), pointReadCounterContextKey{}, true)
	title, err := svc.StorageThreadInfo(ctx, meta, thread.ThreadID)
	if err != nil || title.Title != "Storage title" {
		t.Fatalf("%+v %v", title, err)
	}
	if counter.summaries.Load() != 1 || counter.views.Load() != 0 {
		t.Fatal("storage opened full conversation")
	}
	foreign := *meta
	foreign.NamespacePublicID = "foreign"
	if _, err := svc.StorageThreadInfo(ctx, &foreign, thread.ThreadID); err == nil {
		t.Fatal("foreign namespace title disclosed")
	}
	foreign = *meta
	foreign.EndpointID = "foreign"
	if _, err := svc.StorageThreadInfo(ctx, &foreign, thread.ThreadID); err == nil {
		t.Fatal("foreign endpoint title disclosed")
	}
}

func TestStorageThreadPreservesCanvasOwnership(t *testing.T) {
	svc := newSendTurnTestService(t)
	library, err := tessiven.Open(filepath.Join(t.TempDir(), "canvases.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer library.Close()
	svc.tessiven = library
	canvas, err := library.Create(t.Context(), "storage-canvas", "Storage canvas")
	if err != nil {
		t.Fatal(err)
	}
	meta := testSendTurnMeta()
	thread, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "storage-canvas-thread", Title: "Canvas research", TessivenCanvasID: canvas.Canvas.ID})
	if err != nil {
		t.Fatal(err)
	}
	info, err := svc.StorageThreadInfo(t.Context(), meta, thread.ThreadID)
	if err != nil || info.TessivenCanvasID != canvas.Canvas.ID {
		t.Fatalf("%+v %v", info, err)
	}
}
