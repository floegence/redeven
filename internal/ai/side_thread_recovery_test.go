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
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
)

func TestUnpublishedSideForkIsNotAnOrdinaryOrphan(t *testing.T) {
	dir := t.TempDir()
	open := func() *Service {
		return newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.StateDir = dir })
	}
	s := open()
	ctx, meta := t.Context(), testSendTurnMeta()
	parent, err := s.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	input := flruntime.ForkThreadInput{SourceThreadID: identity.ThreadID(parent.ThreadID), RequestKey: "ordinary-orphan"}
	ordinary, err := s.threadRuntime.Fork(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	input.ReferenceHistory, input.RequestKey = true, "side-orphan"
	side, err := s.threadRuntime.Fork(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s = open()
	_, err = s.AdoptOrphanCanonicalRoot(ctx, AdoptOrphanCanonicalRootRequest{ThreadID: side.ThreadID.String(), EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, ModelID: "openai/gpt-5-mini", PermissionType: "full_access", WorkingDir: dir, OperatorPublicID: meta.UserPublicID})
	if !errors.Is(err, ErrCanonicalRootNotOrphaned) {
		t.Fatalf("maintenance adoption: %v", err)
	}
	list, err := s.ReviewOrphanCanonicalRoots(ctx)
	if err != nil || len(list.Items) != 1 || list.Items[0].ThreadID != ordinary.ThreadID.String() {
		t.Fatalf("unexpected maintenance inventory %+v, %v", list, err)
	}
	_, err = s.DeleteOrphanCanonicalRoot(ctx, DeleteOrphanCanonicalRootRequest{ThreadID: side.ThreadID.String(), OperatorPublicID: meta.UserPublicID})
	if !errors.Is(err, ErrCanonicalRootNotOrphaned) {
		t.Fatalf("maintenance delete: %v", err)
	}
	if err := s.DeleteThread(ctx, meta, parent.ThreadID, true); !errors.Is(err, ErrSideThreadsRequireConfirmation) {
		t.Fatalf("unconfirmed parent deletion: %v", err)
	}
	if _, err := s.threadRuntime.View(ctx, input.SourceThreadID); err != nil {
		t.Fatal("parent was deleted", err)
	}
	id, found, err := s.threadRuntime.(flruntime.ThreadForkReader).LookupFork(ctx, input)
	if err != nil || !found || id != side.ThreadID {
		t.Fatalf("original side fork no longer recoverable: %s %v %v", id, found, err)
	}
}

// The UI codec uses the same UTF-8 request vectors for both workspace modes.
func TestSideWorkspaceRequestIdentity(t *testing.T) {
	req := StartSideTurnRequest{
		Nonce: "nonce", StorageGeneration: "gen", Question: "Explain 🌧", StagingScopeID: "scope",
		Passages:      []SideTurnPassage{{ItemID: "item", SourceSHA256: strings.Repeat("a", 64), ReuseSnapshot: true, Label: "Quote", Text: "长沙"}},
		AttachmentIDs: []string{"file-b", "file-a"},
	}
	if got := req.boundRequestID("parent"); got != "side1-b08995ce1d84bf4f18f5b9a481ea691895650624c360e5bbd8e6896ec9a3571e" {
		t.Fatalf("legacy copy request changed: %s", got)
	}
	req.ContextOnly = true
	if got := req.boundRequestID("parent"); got != "side2-a62e4f777ff24bcfd77d0c341d4a132f9a58c2b7f78bf4d250969066e1fb7718" {
		t.Fatalf("context-only request changed: %s", got)
	}
}

func TestSideCopyRejectsBusyParentWithoutWaiting(t *testing.T) {
	server := newRealtimeTestServer(t, 0)
	s := openRealtimeTestService(t, t.TempDir(), server.URL)
	defer s.Close()
	s.mu.Lock()
	cfg := *s.cfg
	cfg.SideThreadCreationEnabled = new(true)
	s.cfg = &cfg
	s.mu.Unlock()
	ctx, meta := t.Context(), testSendTurnMeta()
	parent, err := s.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	request := StartSideTurnRequest{Nonce: "copy-busy", Question: "Explain the output.", StorageGeneration: s.storageGeneration}
	request.ClientRequestID = request.boundRequestID(parent.ThreadID)
	release, err := s.taskFiles.acquire(ctx, parent.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	bounded, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	_, err = s.StartSideTurn(bounded, meta, parent.ThreadID, request)
	if !errors.Is(err, ErrSideParentWorkspaceBusy) || bounded.Err() != nil {
		t.Fatalf("expected immediate rejection while the parent tool holds its files, got %v", err)
	}
	release()
	process, err := s.commandProcessManager().Start(commandProcessStartRequest{
		ProcessID: "tp-held", EndpointID: meta.EndpointID, CatalogEndpointID: meta.EndpointID,
		ThreadID: parent.ThreadID, RunID: "run-held", TurnID: "turn-held", ToolID: "terminal", ToolName: "command_run",
		Command: "read response", CwdAbs: parent.WorkingDir, Shell: "/bin/sh", Env: os.Environ(),
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.StartSideTurn(bounded, meta, parent.ThreadID, request); !errors.Is(err, ErrSideParentWorkspaceBusy) {
		t.Fatalf("unreaped terminal without active read: %v", err)
	}
	if _, err := process.Terminate(ctx); err != nil {
		t.Fatal(err)
	}
	ack, err := s.StartSideTurn(ctx, meta, parent.ThreadID, request)
	if err != nil {
		t.Fatal(err)
	}
	releaseAgain, err := s.taskFiles.acquire(ctx, parent.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	defer releaseAgain()
	releaseChild, err := s.taskFiles.acquire(ctx, ack.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	defer releaseChild()
	replayCtx, stop := context.WithTimeout(ctx, 2*time.Second)
	defer stop()
	if replay, err := s.StartSideTurn(replayCtx, meta, parent.ThreadID, request); err != nil || replay.SideAdmission(parent.ThreadID) != ack.SideAdmission(parent.ThreadID) {
		t.Fatalf("existing receipt blocked by a later file operation: %+v, %v", replay, err)
	}
}

func TestSideContextDuringTerminalRead(t *testing.T) {
	var calls atomic.Int32
	childInputs := make(chan string, 3)
	copied := make(chan string, 1)
	var requested atomic.Bool
	processID := make(chan string, 1)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if defs, _ := body["tools"].([]any); len(defs) > 0 {
			raw, _ := json.Marshal(body["input"])
			input := string(raw)
			switch {
			case strings.Contains(input, "private-question-938") || strings.Contains(input, "private-followup-572"):
				tools, _ := json.Marshal(defs)
				if !strings.Contains(string(tools), `"name":"parent_file_copy"`) {
					t.Error("side conversation cannot fetch an individual parent file")
				}
				if strings.Contains(input, "private-followup-572") {
					childInputs <- input
				} else if !requested.Swap(true) {
					childInputs <- input
					writeEncodingIntegrationCall(w, "parent_file_copy", "fetch-one", `{"file_path":"report.txt"}`)
					return
				} else {
					result := localFeedbackWireResult(t, body, "fetch-one")
					data, _ := result["data"].(map[string]any)
					path, _ := data["file_path"].(string)
					if path == "" {
						t.Errorf("missing work copy in provider result: %v", result)
					}
					copied <- path
				}
			case calls.Add(1) == 1:
				writeEncodingIntegrationCall(w, "command_run", "interactive", `{"command":"printf 'captured-%s' 4321; read response","description":"Wait for input","yield_ms":300}`)
				return
			case calls.Load() == 2:
				result := localFeedbackWireResult(t, body, "interactive")
				data, _ := result["data"].(map[string]any)
				id, _ := data["process_id"].(string)
				if id == "" || data["last_seq"] == nil {
					t.Error("missing terminal process id or sequence")
					return
				}
				processID <- id
				args, _ := json.Marshal(map[string]any{"process_id": id, "after_seq": data["last_seq"]})
				writeEncodingIntegrationCall(w, "command_read_output", "waiting", string(args))
				return
			}
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Recorded.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	opts.Config.SideThreadCreationEnabled = new(true)
	s, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	meta := testSendTurnMeta()
	parent, err := s.CreateThread(ctx, meta, "Parent", "openai/gpt-5-mini", "full_access", opts.AgentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	parentSpace, err := existingTaskFiles(opts.StateDir, parent.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(parentSpace.Scratch, "private.txt"), []byte("parent"), 0600); err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(parentSpace.Scratch, "report.txt")
	if err := os.WriteFile(source, []byte("parent report"), 0600); err != nil {
		t.Fatal(err)
	}
	_, err = s.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: parent.ThreadID, ClientRequestID: "parent-request", Input: RunInput{Text: "parent-question-731"}, Options: RunOptions{ToolAllowlist: []string{"command_run", "command_read_output"}, PermissionType: "full_access"}})
	if err != nil {
		t.Fatal(err)
	}
	for {
		s.taskFiles.mu.Lock()
		reading := calls.Load() == 2 && s.taskFiles.active[parent.ThreadID] > 0
		s.taskFiles.mu.Unlock()
		if reading && s.taskFilesProcessesBusy(meta.EndpointID, parent.ThreadID) {
			break
		}
		select {
		case <-ctx.Done():
			t.Fatalf("terminal read did not start, provider calls=%d", calls.Load())
		case <-time.After(10 * time.Millisecond):
		}
	}
	bounded, stop := context.WithTimeout(ctx, 3*time.Second)
	defer stop()
	req := StartSideTurnRequest{Question: "private-question-938", Nonce: "busy-parent", StorageGeneration: s.storageGeneration}
	req.ClientRequestID = req.boundRequestID(parent.ThreadID)
	if _, err := s.StartSideTurn(bounded, meta, parent.ThreadID, req); !errors.Is(err, ErrSideParentWorkspaceBusy) {
		t.Fatalf("copy while terminal is reading: %v", err)
	}
	if _, found, err := s.threadRuntime.(flruntime.ThreadForkReader).LookupFork(ctx, flruntime.ForkThreadInput{SourceThreadID: identity.ThreadID(parent.ThreadID), ReferenceHistory: true, RequestKey: flruntime.RequestKey(sideRequestKey("fork", req.ClientRequestID))}); err != nil || found {
		t.Fatalf("rejected copy created a fork: %v %v", found, err)
	}
	req.ContextOnly = true
	if _, err := s.StartSideTurn(bounded, meta, parent.ThreadID, req); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("changed mode accepted with copy request key: %v", err)
	}
	req.ClientRequestID = req.boundRequestID(parent.ThreadID)
	ack, err := s.StartSideTurn(bounded, meta, parent.ThreadID, req)
	if err != nil {
		t.Fatal(err)
	}
	if replay, err := s.StartSideTurn(bounded, meta, parent.ThreadID, req); err != nil || replay.SideAdmission(parent.ThreadID) != ack.SideAdmission(parent.ThreadID) {
		t.Fatalf("replay changed: %+v %v", replay, err)
	}
	space, err := existingTaskFiles(opts.StateDir, ack.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(space.Scratch, "private.txt")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("child inherited a working file: %v", err)
	}
	select {
	case input := <-childInputs:
		for _, marker := range []string{"parent-question-731", "private-question-938", "fresh scratch directory", "parent_file_copy", "captured-4321", "Working directory: " + space.Scratch} {
			if !strings.Contains(input, marker) {
				t.Errorf("missing %q in child provider input", marker)
			}
		}
	case <-ctx.Done():
		t.Fatal("missing child provider request")
	}
	select {
	case path := <-copied:
		if !taskPathWithin(path, space.Scratch) || filepath.Base(path) != "report.txt" {
			t.Fatalf("expected an independent child work file, got %q", path)
		}
		if body, err := os.ReadFile(path); err != nil || string(body) != "parent report" {
			t.Fatalf("incorrect child copy: %q %v", body, err)
		}
		if err := os.WriteFile(path, []byte("child edit"), 0600); err != nil {
			t.Fatal(err)
		}
		if body, err := os.ReadFile(source); err != nil || string(body) != "parent report" {
			t.Fatalf("parent changed: %q %v", body, err)
		}
	case <-ctx.Done():
		t.Fatal("parent terminal blocked the child file request")
	}
	if entries, err := os.ReadDir(space.Scratch); err != nil || len(entries) != 1 {
		t.Fatalf("unexpected side workspace: %v %v", entries, err)
	}
	if !s.taskFilesProcessesBusy(meta.EndpointID, parent.ThreadID) || s.taskFilesProcessesBusy(meta.EndpointID, ack.ThreadID) {
		t.Fatal("terminal ownership changed")
	}
	if _, err := s.commandProcessManager().Write(<-processID, "finished\n"); err != nil {
		t.Fatal(err)
	}
	waitForFloretThreadIdle(t, s.threadRuntime, identity.ThreadID(parent.ThreadID))
	waitForFloretThreadIdle(t, s.threadRuntime, identity.ThreadID(ack.ThreadID))
	if _, err := s.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: parent.ThreadID, ClientRequestID: "later-parent", Input: RunInput{Text: "later-parent-message-674"}}); err != nil {
		t.Fatal(err)
	}
	waitForFloretThreadIdle(t, s.threadRuntime, identity.ThreadID(parent.ThreadID))
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	if replay, err := reopened.StartSideTurn(ctx, meta, parent.ThreadID, req); err != nil || replay.SideAdmission(parent.ThreadID) != ack.SideAdmission(parent.ThreadID) {
		t.Fatalf("context-only restart replay: %+v %v", replay, err)
	}
	bound, err := reopened.OpenSideThread(ctx, meta, parent.ThreadID, ack.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := reopened.SendUserTurn(bound, meta, SendUserTurnRequest{ThreadID: ack.ThreadID, ClientRequestID: "later-child", Input: RunInput{Text: "private-followup-572"}}); err != nil {
		t.Fatal(err)
	}
	select {
	case input := <-childInputs:
		if strings.Contains(input, "later-parent-message-674") || !strings.Contains(input, "private-followup-572") || !strings.Contains(input, "captured-4321") {
			t.Error("child lost its original context or ingested later parent history")
		}
	case <-ctx.Done():
		t.Fatal("missing child continuation")
	}
}

func TestSideFirstTurnDuringParentProviderWait(t *testing.T) {
	started, finish := make(chan struct{}), make(chan struct{})
	var first sync.Once
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		first.Do(func() { close(started) })
		select {
		case <-finish:
			(slowOpenAIMock{}).handle(w, r)
		case <-r.Context().Done():
		}
	}))
	defer server.Close()
	s := openRealtimeTestService(t, t.TempDir(), server.URL)
	defer s.Close()
	defer close(finish)
	s.mu.Lock()
	cfg := *s.cfg
	cfg.SideThreadCreationEnabled = new(true)
	s.cfg = &cfg
	s.mu.Unlock()
	ctx, meta := t.Context(), testSendTurnMeta()
	parent, err := s.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: parent.ThreadID, ClientRequestID: "parent-question", Input: RunInput{Text: "Inspect this question."}}); err != nil {
		t.Fatal(err)
	}
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("parent provider request did not start")
	}
	req := StartSideTurnRequest{Nonce: "during-parent", Question: "What is the current status?", StorageGeneration: s.storageGeneration}
	req.ClientRequestID = req.boundRequestID(parent.ThreadID)
	bounded, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	ack, err := s.StartSideTurn(bounded, meta, parent.ThreadID, req)
	if err != nil || ack.ThreadID == "" || ack.ThreadID == parent.ThreadID {
		t.Fatalf("child admission during parent request: %+v, %v", ack, err)
	}
}

func TestSideFirstTurnReplayAcrossRestart(t *testing.T) {
	dir := t.TempDir()
	server := newRealtimeTestServer(t, 0)
	open := func() *Service {
		svc := openRealtimeTestService(t, dir, server.URL)
		svc.mu.Lock()
		cfg := *svc.cfg
		cfg.SideThreadCreationEnabled = new(true)
		svc.cfg = &cfg
		svc.mu.Unlock()
		t.Cleanup(func() { _ = svc.Close() })
		return svc
	}
	s := open()
	ctx, meta := t.Context(), testSendTurnMeta()
	parent, err := s.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.CreateThread(ctx, meta, "Other", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: parent.ThreadID, ClientRequestID: "seed-selection", Input: RunInput{Text: "A real selectable message."}})
	if err != nil {
		t.Fatal(err)
	}
	waitForFloretThreadIdle(t, s.threadRuntime, identity.ThreadID(parent.ThreadID))
	parentView, err := s.threadRuntime.View(ctx, identity.ThreadID(parent.ThreadID))
	if err != nil {
		t.Fatal(err)
	}
	var passage SideTurnPassage
	for _, item := range parentView.Items {
		if item.Kind == flruntime.ThreadItemUser && item.Text == "A real selectable message." {
			passage = SideTurnPassage{ItemID: item.ID, SourceSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(item.Text))), Label: "Quoted passage", Text: "selectable message"}
		}
	}
	if passage.ItemID == "" {
		t.Fatal("missing source message")
	}
	if err := s.checkSidePassages(ctx, meta, parent.ThreadID, []SideTurnPassage{passage}); err != nil {
		t.Fatal(err)
	}
	changed := passage
	changed.SourceSHA256 = fmt.Sprintf("%x", sha256.Sum256([]byte("earlier version")))
	req := StartSideTurnRequest{Nonce: "test-attempt-1", Question: "Keep the quote.", Passages: []SideTurnPassage{changed}}
	req.ClientRequestID = req.boundRequestID(parent.ThreadID)
	if _, err := s.StartSideTurn(ctx, meta, parent.ThreadID, req); !errors.Is(err, ErrSidePassageChanged) {
		t.Fatalf("changed source: %v", err)
	}
	changed.ReuseSnapshot = true
	if err := s.checkSidePassages(ctx, meta, parent.ThreadID, []SideTurnPassage{changed}); err != nil {
		t.Fatal(err)
	}
	req.Passages = []SideTurnPassage{passage}
	req.ClientRequestID = req.boundRequestID(parent.ThreadID)
	fork := flruntime.ForkThreadInput{SourceThreadID: identity.ThreadID(parent.ThreadID), ReferenceHistory: true, RequestKey: flruntime.RequestKey(sideRequestKey("fork", req.ClientRequestID))}
	workspace, err := existingTaskFiles(dir, parent.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	parentFile := filepath.Join(workspace.Scratch, "note.txt")
	if err := os.WriteFile(parentFile, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	origin := taskForkSource{ThreadID: parent.ThreadID, SideRequestKey: string(fork.RequestKey), SideUserHash: sideUserHash(meta.UserPublicID)}
	base, _, _, err := stageForkSnapshot(ctx, dir, origin.SideRequestKey, origin, true)
	if err != nil {
		t.Fatal(err)
	}
	base.Close() // Process exit after staging; the exact fork commits before publication.
	original, err := s.threadRuntime.Fork(ctx, fork)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s = open()
	if err := os.WriteFile(parentFile, []byte("later"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := s.sweepUnpublishedForkFiles(ctx); err != nil {
		t.Fatal(err)
	}
	if err := publishSideForkSnapshot(ctx, dir, original.ThreadID.String(), origin); err != nil {
		t.Fatal(err)
	}
	// A second crash after rename still must not discard the only frozen copy.
	if err := s.removeUnpublishedForkFiles(ctx, original.ThreadID.String()); err != nil {
		t.Fatal(err)
	}
	wrong := req
	wrong.Question += " changed"
	if _, err := s.StartSideTurn(ctx, meta, parent.ThreadID, wrong); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("changed question after fork: %v", err)
	}
	wrong = req
	wrong.Passages = []SideTurnPassage{{ItemID: "source-item", Label: "Quoted passage", Text: "different"}}
	if _, err := s.StartSideTurn(ctx, meta, parent.ThreadID, wrong); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("changed passage: %v", err)
	}
	if _, err := s.StartSideTurn(ctx, meta, other.ThreadID, req); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("changed parent: %v", err)
	}
	if _, err := s.ForkThreadWithOptions(ctx, meta, parent.ThreadID, ForkThreadRequest{sideThread: true, ClientRequestID: string(fork.RequestKey)}); err != nil {
		t.Fatal(err)
	}
	childFile := filepath.Join(dir, "task-files", original.ThreadID.String(), "scratch", "note.txt")
	if got, err := os.ReadFile(childFile); err != nil || string(got) != "original" {
		t.Fatalf("recovered files: %q %v", got, err)
	}
	if page, err := s.ListSideThreads(ctx, meta, parent.ThreadID, 1, ""); err != nil || len(page.Threads) != 0 || page.NextCursor != "" {
		t.Fatalf("published before admission: %+v %v", page, err)
	}
	if _, err := s.OpenSideThread(ctx, meta, parent.ThreadID, original.ThreadID.String()); err == nil {
		t.Fatal("opened before admission")
	}
	var wg sync.WaitGroup
	var replies [2]SendUserTurnResponse
	var errs [2]error
	for i := range replies {
		wg.Add(1)
		go func() { defer wg.Done(); replies[i], errs[i] = s.StartSideTurn(ctx, meta, parent.ThreadID, req) }()
	}
	wg.Wait()
	for i, ack := range replies {
		if errs[i] != nil || ack.ThreadID != original.ThreadID.String() || ack.TurnID == "" || ack.ClientRequestID != req.ClientRequestID || ack.TurnID != replies[0].TurnID {
			t.Fatalf("reply %d: thread=%s turn=%s err=%v", i, ack.ThreadID, ack.TurnID, errs[i])
		}
	}
	waitForFloretThreadIdle(t, s.threadRuntime, original.ThreadID)
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s = open()
	ack, err := s.StartSideTurn(ctx, meta, parent.ThreadID, req)
	if err != nil || ack.TurnID != replies[0].TurnID || ack.ThreadID != original.ThreadID.String() {
		t.Fatalf("lost receipt replay: %+v %v", ack, err)
	}
	view, err := s.threadRuntime.View(ctx, original.ThreadID)
	if err != nil || len(view.Turns) != 1 || len(view.Queue) != 0 {
		t.Fatalf("duplicate submission: turns=%d queue=%d err=%v", len(view.Turns), len(view.Queue), err)
	}
	answered := false
	for _, item := range view.Items {
		if item.Text == "working" {
			answered = true
		}
	}
	if !answered {
		t.Fatalf("missing local provider answer; failure=%+v", view.Failure)
	}
	if page, err := s.ListSideThreads(ctx, meta, parent.ThreadID, 1, ""); err != nil || len(page.Threads) != 1 || page.Threads[0].ThreadID != ack.ThreadID || page.NextCursor != "" {
		t.Fatalf("saved side missing: %+v %v", page, err)
	}
	if _, err := s.ListSideThreads(ctx, meta, other.ThreadID, 1, ack.ThreadID); err == nil {
		t.Fatal("accepted cross-parent cursor")
	}
	if _, err := s.ListThreadMessages(ctx, meta, ack.ThreadID, 10, 0); err == nil {
		t.Fatal("bare history exposed side")
	}
	if _, err := s.sideThreadAccess(ctx, meta, other.ThreadID, ack.ThreadID); err == nil {
		t.Fatal("wrong parent bound side")
	}
	bound, err := s.sideThreadAccess(ctx, meta, parent.ThreadID, ack.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	scope, err := s.threadQueryScope(bound, meta)
	if err != nil || len(scope.ThreadIDs) != 1 || scope.ThreadIDs[0] != original.ThreadID {
		t.Fatalf("side model scope: %+v %v", scope, err)
	}
	stream, err := s.SubscribeFlowerLiveStream(bound, meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	if ready := flowerBackpressureEnvelope(t, stream); ready.Kind != FlowerLiveStreamReady {
		t.Fatal("missing ready")
	}
	var baseline []ThreadView
	for {
		frame := flowerBackpressureEnvelope(t, stream)
		baseline = append(baseline, frame.Summaries...)
		if frame.BaselineComplete != nil && *frame.BaselineComplete {
			break
		}
	}
	if len(baseline) != 1 || baseline[0].ThreadID != ack.ThreadID {
		t.Fatalf("side baseline: %+v", baseline)
	}
	foreign := *meta
	foreign.UserPublicID = "unrelated-user"
	if wrong, err := s.SubscribeFlowerLiveStream(bound, &foreign, FlowerLiveStreamRequest{}); err == nil {
		wrong.Close()
		t.Fatal("foreign viewer could reuse a bound side subscription")
	}
	audience, ok := s.pluginEventAudience(ack.ThreadID)
	if !ok {
		t.Fatal("no audience for admitted side")
	}
	global, err := s.SubscribeFlowerLiveStream(ctx, meta, FlowerLiveStreamRequest{})
	if err != nil {
		t.Fatal(err)
	}
	defer global.Close()
	if global.subscriber.acceptsPluginAudience(audience) {
		t.Fatal("side event reached global subscriber")
	}
	if !stream.subscriber.acceptsPluginAudience(audience) {
		t.Fatal("authorized subscriber lost side event")
	}
	ordinary, ok := s.pluginEventAudience(parent.ThreadID)
	if !ok || stream.subscriber.acceptsPluginAudience(ordinary) {
		t.Fatal("parent event reached side subscriber")
	}
	if err := s.DeleteThread(ctx, meta, parent.ThreadID, true); !errors.Is(err, ErrSideThreadsRequireConfirmation) {
		t.Fatalf("registered side did not guard parent: %v", err)
	}
	stale, err := s.ReviewSideFamilyDeletion(ctx, meta, parent.ThreadID)
	if err != nil || stale.Count != 1 {
		t.Fatalf("first review: %+v %v", stale, err)
	}
	// A canonical but unpublished child participates in the same review.
	key := sideRequestKey("fork", "interrupted-sibling")
	extra := taskForkSource{ContextOnly: true, ThreadID: parent.ThreadID, SideRequestKey: key, SideUserHash: sideUserHash(meta.UserPublicID)}
	base, _, _, err = stageForkSnapshot(ctx, dir, key, extra, true)
	if err != nil {
		t.Fatal(err)
	}
	base.Close()
	unpublished, err := s.threadRuntime.Fork(ctx, flruntime.ForkThreadInput{ReferenceHistory: true, SourceThreadID: identity.ThreadID(parent.ThreadID), RequestKey: flruntime.RequestKey(key)})
	if err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteSideFamily(ctx, meta, parent.ThreadID, stale.Scope); !errors.Is(err, ErrSideThreadsRequireConfirmation) {
		t.Fatalf("stale review: %v", err)
	}
	if _, err := s.OpenSideThread(ctx, meta, parent.ThreadID, ack.ThreadID); err != nil {
		t.Fatal("stale review affected child", err)
	}
	review, err := s.ReviewSideFamilyDeletion(ctx, meta, parent.ThreadID)
	if err != nil || review.Count != 2 {
		t.Fatalf("current review: %+v %v", review, err)
	}
	if err = s.DeleteSideFamily(ctx, meta, parent.ThreadID, review.Scope); err != nil {
		t.Fatal(err)
	}
	if _, err := stream.Next(ctx); err == nil {
		t.Fatal("deleted side still delivered observer data")
	}
	for _, id := range []identity.ThreadID{identity.ThreadID(parent.ThreadID), original.ThreadID, unpublished.ThreadID} {
		if _, err := s.threadRuntime.View(ctx, id); !errors.Is(err, flruntime.ErrThreadDeleted) {
			t.Fatalf("family member %s: %v", id, err)
		}
	}
	if _, err := s.threadRuntime.View(ctx, identity.ThreadID(other.ThreadID)); err != nil {
		t.Fatal("unrelated thread changed", err)
	}
}

func TestSideForkCannotRecreateLostFilesFromLaterParent(t *testing.T) {
	s := newSendTurnTestServiceWithActivation(t, true)
	ctx, meta := t.Context(), testSendTurnMeta()
	p, err := s.CreateThread(ctx, meta, "Parent", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	key := sideRequestKey("fork", "lost-files")
	v, err := s.threadRuntime.Fork(ctx, flruntime.ForkThreadInput{SourceThreadID: identity.ThreadID(p.ThreadID), RequestKey: flruntime.RequestKey(key), ReferenceHistory: true})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.ForkThreadWithOptions(ctx, meta, p.ThreadID, ForkThreadRequest{sideThread: true, ClientRequestID: key}); err == nil {
		t.Fatal("recreated missing snapshot from current parent")
	}
	if settings, err := s.threadsDB.GetThreadSettingsByCanonicalThreadID(ctx, v.ThreadID.String()); err != nil || settings != nil {
		t.Fatalf("unexpected publication: %+v %v", settings, err)
	}
}
