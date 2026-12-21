package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
)

func awaitMessageEditTurn(t *testing.T, svc *Service, threadID string, turnID identity.TurnID) flruntime.ThreadView {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		view, err := svc.threadRuntime.View(ctx, identity.ThreadID(threadID))
		if err != nil {
			t.Fatal(err)
		}
		if view.TurnID == turnID && view.Activity == flruntime.ThreadActivityIdle {
			if view.Failure != nil {
				t.Fatalf("turn failed: %+v", view.Failure)
			}
			return view
		}
		select {
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-ticker.C:
		}
	}
}

func TestMessageEditPreservesResourcesHistoryAndReplay(t *testing.T) {
	svc := newRealtimeTestService(t, 0)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "edit message", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	action := &ContextActionEnvelope{SchemaVersion: ContextActionSchemaVersion, ActionID: "assistant.ask.flower", Provider: "flower", Target: ContextActionTarget{TargetID: "current", Locality: "auto"}, Source: ContextActionSource{Surface: "flower_composer"}, Context: []ContextActionContextItem{{Kind: "text_snapshot", Title: "Captured text", Content: "FULL_CAPTURED_TEXT"}}}
	sent, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{ClientRequestID: "original", ThreadID: thread.ThreadID, Input: RunInput{Text: "Original input", ContextAction: action}})
	if err != nil {
		t.Fatal(err)
	}
	awaitMessageEditTurn(t, svc, thread.ThreadID, identity.TurnID(sent.TurnID))
	draft, err := svc.GetMessageEditDraft(t.Context(), meta, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if draft.Prompt != "Original input" || len(draft.References) != 1 || len(draft.ReferenceIDs) != 1 || draft.StorageGeneration != svc.storageGeneration {
		t.Fatalf("draft=%+v", draft)
	}
	raw, _ := json.Marshal(draft)
	if strings.Contains(string(raw), "resource_ref") || !strings.Contains(string(raw), "FULL_CAPTURED_TEXT") {
		t.Fatalf("public draft=%s", raw)
	}
	owner, _ := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	scope, err := svc.CreateUploadStagingScope(t.Context(), owner, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	body, name := "NEW_ATTACHMENT_BODY", "edit.txt"
	upload, err := svc.SaveUpload(t.Context(), SaveUploadRequest{Owner: owner, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Reader: strings.NewReader(body), DisplayName: name, UploadRequestID: "message-edit-upload", ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(body))), ExpectedSizeBytes: int64(len(body)), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
	if err != nil {
		t.Fatal(err)
	}
	req := EditMessageRequest{ClientRequestID: "replace", StorageGeneration: svc.storageGeneration, ItemID: draft.ItemID, Content: EditQueuedContent{ExpectedInputFingerprint: draft.InputFingerprint, Text: "Replacement input", RetainedReferenceIDs: draft.ReferenceIDs, Attachments: []RunAttachmentIn{{AttachmentID: upload.AttachmentID}}, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability}}
	ack, err := svc.EditLastUserMessage(t.Context(), meta, thread.ThreadID, req)
	if err != nil {
		t.Fatal(err)
	}
	current := awaitMessageEditTurn(t, svc, thread.ThreadID, ack.TurnID)
	users := 0
	for _, item := range current.Items {
		if item.Kind == flruntime.ThreadItemUser {
			users++
			if item.Text != "Replacement input" || len(item.Attachments) != 1 || len(item.References) != 1 {
				t.Fatalf("replacement=%+v", item)
			}
		}
	}
	if users != 1 {
		t.Fatalf("active users=%d", users)
	}
	replay, err := svc.EditLastUserMessage(t.Context(), meta, thread.ThreadID, req)
	if err != nil || replay != ack {
		t.Fatalf("replay=%+v %v", replay, err)
	}
	changed := req
	changed.Content.Text = "Changed payload"
	if _, err = svc.EditLastUserMessage(t.Context(), meta, thread.ThreadID, changed); !errors.Is(err, flruntime.ErrRequestConflict) {
		t.Fatalf("changed replay=%v", err)
	}
	stale := req
	stale.ClientRequestID = "stale"
	if _, err = svc.EditLastUserMessage(t.Context(), meta, thread.ThreadID, stale); !errors.Is(err, flruntime.ErrRequestConflict) {
		t.Fatalf("stale=%v", err)
	}
	latest, err := svc.GetMessageEditDraft(t.Context(), meta, thread.ThreadID)
	if err != nil || latest.RevisionRequestKey != "edit-message:replace" {
		t.Fatalf("latest=%+v %v", latest, err)
	}
	history, err := svc.GetMessageEditHistory(t.Context(), meta, thread.ThreadID, latest.RevisionRequestKey)
	if err != nil || history.Draft.Prompt != "Original input" {
		t.Fatalf("history=%+v %v", history, err)
	}
	restore := EditMessageRequest{ClientRequestID: "restore", StorageGeneration: svc.storageGeneration, ItemID: latest.ItemID, RestoreRevisionKey: latest.RevisionRequestKey, Content: EditQueuedContent{ExpectedInputFingerprint: latest.InputFingerprint, Text: history.Draft.Prompt, RetainedReferenceIDs: history.Draft.ReferenceIDs}}
	restored, err := svc.EditLastUserMessage(t.Context(), meta, thread.ThreadID, restore)
	if err != nil {
		t.Fatal(err)
	}
	awaitMessageEditTurn(t, svc, thread.ThreadID, restored.TurnID)
	oldReplay, err := svc.EditLastUserMessage(t.Context(), meta, thread.ThreadID, req)
	if err != nil || oldReplay != ack {
		t.Fatalf("old replay after another revision=%+v %v", oldReplay, err)
	}
}

func TestMessageEditAnswersAfterBatchedTools(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	require := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	const answer = "Keep the original terminal."
	workspace := t.TempDir()
	for i := range 6 {
		require(os.WriteFile(filepath.Join(workspace, fmt.Sprintf("%d.txt", i)), []byte(fmt.Sprintf("value-%d", i)), 0600))
	}
	var calls atomic.Int32
	started := make(chan struct{})
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		flush := w.(http.Flusher)
		w.Header().Set("Content-Type", "text/event-stream")
		if tools, _ := body["tools"].([]any); len(tools) == 0 {
			writeAskUserIntegrationTextResponse(w, flush, "title", "Review files")
			return
		}
		switch n := calls.Add(1); n {
		case 1:
			flush.Flush()
			close(started)
			<-r.Context().Done()
		case 2, 3:
			for i := range 3 {
				index := (int(n)-2)*3 + i
				id := fmt.Sprintf("read-%d", index)
				item := map[string]any{"type": "function_call", "id": "fc_" + id, "call_id": id, "name": "file_read", "arguments": fmt.Sprintf(`{"path":"%d.txt"}`, index)}
				for _, event := range []string{"response.output_item.added", "response.output_item.done"} {
					writeOpenAISSEJSON(w, flush, map[string]any{"type": event, "output_index": i, "item": item})
				}
			}
			writeAskUserIntegrationCompletedResponse(w, flush, fmt.Sprintf("batch-%d", n))
		case 4:
			writeComputerEvidenceQuestion(w, flush, "", "restart", "How should the service restart?", "Use another terminal")
		case 5:
			outputs := collectOpenAIFunctionOutputs(body["input"])
			if len(outputs) != 7 || !requestContainsPairedToolHistory(body, "user_ask") || !strings.Contains(outputs[6].Output, answer) {
				t.Errorf("unexpected tool exchanges after answer: %+v", outputs)
			} else {
				for i, output := range outputs[:6] {
					if output.CallID != fmt.Sprintf("read-%d", i) || !strings.Contains(output.Output, fmt.Sprintf("value-%d", i)) {
						t.Errorf("tool result %d: %+v", i, output)
					}
				}
			}
			writeAskUserIntegrationTextResponse(w, flush, "done", "Original terminal retained.")
		default:
			t.Errorf("unexpected provider call %d", n)
			writeAskUserIntegrationTextResponse(w, flush, "unexpected", "Unexpected call.")
		}
	}))
	defer provider.Close()
	svc := openRealtimeTestService(t, t.TempDir(), provider.URL)
	defer svc.Close()
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(ctx, meta, "Review files", "", string(FlowerPermissionFullAccess), workspace)
	require(err)
	id := thread.ThreadID
	sent, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: id, ClientRequestID: "start", Input: RunInput{Text: "Start review"}})
	require(err)
	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	require(svc.CancelThread(meta, id))
	awaitMessageEditTurn(t, svc, id, identity.TurnID(sent.TurnID))
	draft, err := svc.GetMessageEditDraft(ctx, meta, id)
	require(err)
	ack, err := svc.EditLastUserMessage(ctx, meta, id, EditMessageRequest{ClientRequestID: "edit", StorageGeneration: draft.StorageGeneration, ItemID: draft.ItemID,
		Content: EditQueuedContent{ExpectedInputFingerprint: draft.InputFingerprint, Text: "Check the files before restarting"}})
	require(err)
	// Like the reading UI, keep the window bounded until the answer needs a full View.
	for {
		summary, err := threadSummaryFromRuntime(ctx, svc.threadRuntime, identity.ThreadID(id))
		require(err)
		if summary.TurnID == ack.TurnID && summary.Attention.InputCount == 1 {
			break
		}
		if summary.Activity == flruntime.ThreadActivityIdle {
			t.Fatalf("edited turn stopped before asking: %+v", summary)
		}
		select {
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(10 * time.Millisecond):
		}
	}
	raw, err := svc.MarshalFlowerHistoryCurrent(ctx, meta, id)
	require(err)
	var current flowerPublicCurrent
	require(json.Unmarshal(raw, &current))
	if len(current.Interactions) != 1 || current.Interactions[0].Resolved || current.Interactions[0].TurnID != ack.TurnID {
		t.Fatalf("unexpected pending input: %+v", current.Interactions)
	}
	prompt := current.Interactions[0].ID
	receipt, err := svc.SubmitRequestUserInputResponse(ctx, meta, SubmitRequestUserInputResponseRequest{ThreadID: id,
		Response: RequestUserInputResponse{PromptID: prompt, Answers: map[string]RequestUserInputAnswer{"restart": {Text: answer}}}})
	require(err)
	if receipt.Kind != "accepted" || receipt.ConsumedWaitingPromptID != prompt {
		t.Fatalf("answer not acknowledged for %s", prompt)
	}
	final := awaitMessageEditTurn(t, svc, id, ack.TurnID)
	if calls.Load() != 5 || len(final.Interactions) != 1 || !final.Interactions[0].Resolved || final.LastOutcome == nil || *final.LastOutcome != flruntime.TurnOutcomeCompleted {
		t.Fatalf("continuation calls=%d interactions=%+v outcome=%v", calls.Load(), final.Interactions, final.LastOutcome)
	}
}

func TestMessageEditRejectsAuthorizationAndStaleGeneration(t *testing.T) {
	svc := newRealtimeTestService(t, 0)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "protected", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	unauthorized := *meta
	unauthorized.CanExecute = false
	if _, err := svc.GetMessageEditDraft(t.Context(), &unauthorized, thread.ThreadID); err == nil {
		t.Fatal("draft leaked without authority")
	}
	if _, err := svc.EditLastUserMessage(t.Context(), meta, thread.ThreadID, EditMessageRequest{StorageGeneration: "stale"}); !errors.Is(err, ErrFlowerStorageRestored) {
		t.Fatalf("restore fence=%v", err)
	}
	foreign := *meta
	foreign.EndpointID = "other"
	if _, err := svc.GetMessageEditDraft(t.Context(), &foreign, thread.ThreadID); err == nil {
		t.Fatal("cross-endpoint draft allowed")
	}
}

type uncertainMessageEditor struct {
	flruntime.ThreadService
	flruntime.ThreadMessageEditor
	flruntime.ThreadSummaryReader
}

func (s uncertainMessageEditor) EditLastUserMessage(ctx context.Context, in flruntime.EditLastUserMessageInput) (flruntime.ThreadCommandAck, error) {
	ack, err := s.ThreadMessageEditor.EditLastUserMessage(ctx, in)
	if err != nil {
		return ack, err
	}
	return flruntime.ThreadCommandAck{}, context.DeadlineExceeded
}
func TestMessageEditLostResponseReconcilesCanonicalRequest(t *testing.T) {
	svc := newRealtimeTestService(t, 0)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "lost response", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	sent, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{ClientRequestID: "original", ThreadID: thread.ThreadID, Input: RunInput{Text: "Original"}})
	if err != nil {
		t.Fatal(err)
	}
	awaitMessageEditTurn(t, svc, thread.ThreadID, identity.TurnID(sent.TurnID))
	draft, err := svc.GetMessageEditDraft(t.Context(), meta, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	req := EditMessageRequest{ClientRequestID: "lost", StorageGeneration: svc.storageGeneration, ItemID: draft.ItemID, Content: EditQueuedContent{ExpectedInputFingerprint: draft.InputFingerprint, Text: "Edited"}}
	base := svc.threadRuntime
	svc.threadRuntime = uncertainMessageEditor{base, base.(flruntime.ThreadMessageEditor), base.(flruntime.ThreadSummaryReader)}
	if _, err := svc.EditLastUserMessage(t.Context(), meta, thread.ThreadID, req); !errors.Is(err, ErrMessageEditUnconfirmed) {
		t.Fatalf("uncertainty=%v", err)
	}
	svc.threadRuntime = base
	ack, err := svc.EditLastUserMessage(t.Context(), meta, thread.ThreadID, req)
	if err != nil {
		t.Fatal(err)
	}
	current := awaitMessageEditTurn(t, svc, thread.ThreadID, ack.TurnID)
	users := 0
	for _, item := range current.Items {
		if item.Kind == flruntime.ThreadItemUser {
			users++
		}
	}
	if users != 1 {
		t.Fatalf("duplicate admitted users: %d", users)
	}
}
