package ai

import (
	"testing"
	"time"
)

func TestSidebarReactivationRefreshAndFrozenPages(t *testing.T) {
	svc := newRealtimeTestService(t, 2*time.Second)
	meta := testSendTurnMeta()
	var ids []string
	for _, title := range []string{"historical", "other", "latest"} {
		row, err := svc.CreateThread(t.Context(), meta, title, "", "", "")
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, row.ThreadID)
	}
	first, err := svc.ListThreads(t.Context(), meta, 1, "")
	if err != nil || first.NextCursor == "" {
		t.Fatalf("first page = %+v, %v", first, err)
	}
	old := ids[0]
	if first.Threads[0].ThreadID == old {
		old = ids[1]
	}
	request := SendUserTurnRequest{ThreadID: old, ClientRequestID: "sidebar-accepted", Input: RunInput{Text: "Continue this work"}}
	if _, err := svc.SendUserTurn(t.Context(), meta, request); err != nil {
		t.Fatal(err)
	}
	refreshed, err := svc.ListThreads(t.Context(), meta, 1, "")
	if err != nil || refreshed.Threads[0].ThreadID != old || refreshed.Threads[0].InteractionAtUnixMs <= 0 {
		t.Fatalf("refreshed = %+v, %v", refreshed, err)
	}
	stamp := refreshed.Threads[0].InteractionAtUnixMs
	if _, err := svc.SendUserTurn(t.Context(), meta, request); err != nil {
		t.Fatal(err)
	}
	settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, old)
	if err != nil || settings.InteractionAtUnixMs != stamp {
		t.Fatalf("duplicate advanced timestamp: %+v, %v", settings, err)
	}
	other := *meta
	other.UserPublicID = "another-viewer"
	if _, err := svc.ListThreads(t.Context(), &other, 1, first.NextCursor); err == nil {
		t.Fatal("foreign viewer used frozen page")
	}
	seen := map[string]bool{first.Threads[0].ThreadID: true}
	for cursor := first.NextCursor; cursor != ""; {
		page, err := svc.ListThreads(t.Context(), meta, 1, cursor)
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range page.Threads {
			if seen[row.ThreadID] {
				t.Fatal("duplicated", row.ThreadID)
			}
			seen[row.ThreadID] = true
		}
		cursor = page.NextCursor
	}
	if len(seen) != len(ids) {
		t.Fatalf("incomplete frozen list: %v", seen)
	}
}
