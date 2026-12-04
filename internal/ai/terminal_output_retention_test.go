package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
)

func TestTerminalExecKeepsObservedExitWithoutOutputPage(t *testing.T) {
	for _, code := range []int{0, 7} {
		proc := newTerminalReadWaitTestProcess(1)
		proc.reaped, proc.exitCode, proc.status = true, code, terminalProcessStatusSuccess
		if code != 0 {
			proc.status = terminalProcessStatusError
		}
		proc.readOutput = func(context.Context, int64, int64) (flruntime.HostWorkOutputChunkPage, error) {
			return flruntime.HostWorkOutputChunkPage{}, errors.New("page unavailable")
		}
		snapshot, err := proc.WaitForYieldContext(t.Context(), 1)
		payload := terminalProcessResultPayload(snapshot)
		if err != nil || payload["completed"] != true || payload["status"] != proc.status || payload["exit_code"] != code || payload["output_availability"] != "unavailable" || payload["output"] != "" || payload["process_id"] != proc.id {
			t.Fatalf("exit %d: payload=%+v err=%v", code, payload, err)
		}
		if _, err := proc.ReadAfter(t.Context(), terminalProcessReadRequest{ProcessID: proc.id, MaxBytes: terminalProcessModelReadBytes}); err == nil {
			t.Fatal("explicit output read hid the failure")
		}
		proc.settlementErr = errors.New("cleanup unconfirmed")
		if _, err := proc.WaitForYieldContext(t.Context(), 1); err == nil {
			t.Fatal("unconfirmed cleanup reported as a confirmed exit")
		}
	}
}

// Ordinary CI covers the same PTY path with 2 MiB; qualification raises only
// the source size. Neither fixture bypasses the published durable adapter.
func TestTerminalOutputRetentionPTY(t *testing.T) {
	size := 2 << 20
	if os.Getenv("FLORET_OUTPUT_QUALIFICATION") == "1" {
		size = 50 << 20
	}
	start, middle, end := "START-RETAINED-7319", "MIDDLE-RETAINED-7319", "END-RETAINED-7319"
	prefix := size/2 - len(start)
	suffix := size - len(start) - prefix - len(middle) - len(end)
	command := fmt.Sprintf("printf '%s'; head -c %d /dev/zero | tr '\\000' x; printf '%s'; head -c %d /dev/zero | tr '\\000' y; printf '%s'", start, prefix, middle, suffix, end)
	expected := sha256.New()
	expected.Write([]byte(start))
	expected.Write([]byte(strings.Repeat("x", prefix)))
	expected.Write([]byte(middle))
	expected.Write([]byte(strings.Repeat("y", suffix)))
	expected.Write([]byte(end))
	wantHash := hex.EncodeToString(expected.Sum(nil))
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if defs, _ := body["tools"].([]any); len(defs) > 0 && calls.Add(1) == 1 {
			args, _ := json.Marshal(map[string]any{"command": command, "description": "Capture the retention fixture", "yield_ms": 1})
			writeEncodingIntegrationCall(w, "terminal_exec", "retention-pty", string(args))
			return
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Observed terminal output.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = svc.Close() }()
	meta := testSendTurnMeta()
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Minute)
	defer cancel()
	thread, err := svc.CreateThread(ctx, meta, "PTY retention", "openai/gpt-5-mini", config.AIPermissionFullAccess, opts.AgentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	runtime.GC()
	var initial runtime.MemStats
	runtime.ReadMemStats(&initial)
	started := time.Now()
	_, err = svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: "retention-pty", Input: RunInput{Text: "Run once and retain its output."}, Options: RunOptions{ToolAllowlist: []string{"terminal_exec"}, PermissionType: config.AIPermissionFullAccess, MaxOutputTokens: 8192}})
	if err != nil {
		t.Fatal(err)
	}
	var work flruntime.HostWork
	for {
		works, e := svc.threadRuntime.(flruntime.ThreadHostWorkService).ListHostWork(ctx, identity.ThreadID(thread.ThreadID))
		if e != nil {
			t.Fatal(e)
		}
		if len(works) == 1 {
			work = works[0]
			break
		}
		select {
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(5 * time.Millisecond):
		}
	}
	var after int64
	var count int64
	got := sha256.New()
	peak := initial.HeapAlloc
	var last *terminalProcessSnapshot
	for {
		snapshot, e := svc.ReadTerminalProcess(ctx, meta, work.RunID.String(), work.WorkID, after, thread.ThreadID)
		if e != nil {
			t.Fatal(e)
		}
		if len(snapshot.Output) > terminalProcessUIReadBytes || snapshot.LastSeq < after || len(snapshot.Output) > 0 && snapshot.FirstSeq != after+1 {
			t.Fatalf("noncontiguous page: after=%d first=%d last=%d bytes=%d", after, snapshot.FirstSeq, snapshot.LastSeq, len(snapshot.Output))
		}
		got.Write([]byte(snapshot.Output))
		count += int64(len(snapshot.Output))
		after = snapshot.LastSeq
		last = snapshot
		var memory runtime.MemStats
		runtime.ReadMemStats(&memory)
		peak = max(peak, memory.HeapAlloc)
		if !snapshot.HasMore && snapshot.Retention != nil && snapshot.Retention.Sealed {
			break
		}
		if process, found := svc.terminalProcessManager().Get(work.WorkID); found {
			select {
			case <-process.completionDone:
				if process.completionErr != nil {
					t.Fatalf("settlement failed: %v", process.completionErr)
				}
			default:
			}
		}
		select {
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(time.Millisecond):
		}
	}
	if count != int64(size) || hex.EncodeToString(got.Sum(nil)) != wantHash || !last.Retention.Complete || last.Retention.SHA256 != wantHash || last.Status != terminalProcessStatusSuccess {
		t.Fatalf("capture mismatch: bytes=%d want=%d hash=%s retention=%+v status=%s", count, size, hex.EncodeToString(got.Sum(nil)), last.Retention, last.Status)
	}
	captured := time.Since(started)
	proc, ok := svc.terminalProcessManager().Get(work.WorkID)
	if !ok {
		t.Fatal("live process missing")
	}
	proc.mu.Lock()
	cacheBytes := proc.retainedBytes
	proc.mu.Unlock()
	if cacheBytes > terminalProcessTailCapBytes || peak > initial.HeapAlloc+256<<20 {
		t.Fatalf("unbounded capture memory: cache=%d peak=%d baseline=%d", cacheBytes, peak, initial.HeapAlloc)
	}
	overview, omitted, e := proc.readOverview(ctx, modelToolPreviewBytes)
	if e != nil || omitted == nil || len(overview) > modelToolPreviewBytes || !strings.Contains(overview, start) || !strings.Contains(overview, end) || !strings.Contains(overview, "middle omitted") {
		t.Fatalf("overview mismatch: bytes=%d omitted=%v error=%v", len(overview), omitted, e)
	}
	checkGap := func(text string, gap *threadquery.ContentRange) {
		t.Helper()
		head, tail, ok := strings.Cut(text, "\n[... middle omitted ...]\n")
		if !ok || gap.Source != last.OutputRef || gap.StartByte != int64(len(head)) || gap.EndByte != int64(size-len(tail)) || !strings.HasPrefix(head, start) || !strings.HasSuffix(tail, end) {
			t.Fatal("preview and saved source range disagree")
		}
	}
	checkGap(overview, omitted)
	automatic, err := proc.WaitForYieldContext(ctx, 1)
	if err != nil || !automatic.PreviewOmitted || automatic.Read == nil || len(automatic.OutputPreview) > terminalProcessOverviewBytes {
		t.Fatalf("automatic preview bytes=%d omitted=%v err=%v", len(automatic.OutputPreview), automatic.PreviewOmitted, err)
	}
	checkGap(automatic.OutputPreview, automatic.Read)
	works, e := svc.threadRuntime.(flruntime.ThreadHostWorkService).ListHostWork(ctx, identity.ThreadID(thread.ThreadID))
	if e != nil || len(works) != 1 {
		t.Fatal("completion receipt unavailable", e)
	}
	_, body, ok := strings.Cut(works[0].Notice, " Output overview:\n")
	text, rawArgs, hasArgs := strings.Cut(body, "\ncontent_read: ")
	var gap threadquery.ContentRange
	if !ok || !hasArgs || len(works[0].Notice) > 2048 || json.Unmarshal([]byte(rawArgs), &gap) != nil {
		t.Fatal("missing bounded completion overview or read arguments")
	}
	checkGap(text, &gap)
	preview, e := svc.ReadFlowerToolPreview(ctx, meta, FlowerToolPreviewRequest{ThreadID: thread.ThreadID, TurnID: work.TurnID.String(), RunID: work.RunID.String(), ToolCallID: work.ToolCallID, RetainedOutput: true, Offset: int64(size / 2)})
	if e != nil || preview.Output == nil || !strings.HasPrefix(preview.Output.Text, middle) || preview.Output.SHA256 != wantHash {
		t.Fatalf("UI source mismatch: %+v %v", preview, e)
	}
	search, e := svc.execThreadQueryTool(ctx, meta, "tool_output_search", map[string]any{"ref": last.OutputRef, "literal": middle, "offset": int64(size/2 - 16)})
	if e != nil {
		t.Fatal(e)
	}
	matches := search.(outputMatches)
	if len(matches.Matches) != 1 || matches.Matches[0].Offset != int64(size/2) {
		t.Fatalf("middle search: %+v", matches)
	}
	for _, offset := range []int64{0, int64(size / 2), int64(size - len(end))} {
		value, e := svc.execThreadQueryTool(ctx, meta, "content_read", map[string]any{"source": last.OutputRef, "start_byte": offset, "end_byte": min(int64(size), offset+64)})
		if e != nil {
			t.Fatal(e)
		}
		raw, _ := json.Marshal(value)
		marker := start
		if offset == int64(size/2) {
			marker = middle
		} else if offset > 0 {
			marker = end
		}
		if !strings.Contains(string(raw), marker) {
			t.Fatalf("marker missing at %d", offset)
		}
	}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	svc, err = NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	sealed, e := readSealedTerminal(ctx, svc.threadRuntime, identity.ThreadID(thread.ThreadID), work.WorkID, 0, 8000)
	if e != nil || sealed.Retention == nil || sealed.Retention.SHA256 != wantHash || !sealed.Retention.Complete || !strings.HasPrefix(sealed.Output, start) {
		t.Fatalf("restart: %+v %v", sealed, e)
	}
	sealedHash := sha256.New()
	var sealedBytes, sealedAfter int64
	for {
		page, err := readSealedTerminal(ctx, svc.threadRuntime, identity.ThreadID(thread.ThreadID), work.WorkID, sealedAfter, terminalProcessUIReadBytes)
		if err != nil {
			t.Fatal(err)
		}
		if page.FirstSeq != sealedAfter+1 || page.LastSeq <= sealedAfter || len(page.Output) > terminalProcessUIReadBytes {
			t.Fatal("sealed pagination lost continuity")
		}
		sealedHash.Write([]byte(page.Output))
		sealedBytes += int64(len(page.Output))
		sealedAfter = page.LastSeq
		if !page.HasMore {
			break
		}
	}
	if sealedBytes != int64(size) || hex.EncodeToString(sealedHash.Sum(nil)) != wantHash {
		t.Fatal("sealed source differs from captured source")
	}
	fork, e := svc.threadRuntime.Fork(ctx, flruntime.ForkThreadInput{SourceThreadID: identity.ThreadID(thread.ThreadID), RequestKey: "retention-fork"})
	if e != nil {
		t.Fatal(e)
	}
	inherited, e := readSealedTerminal(ctx, svc.threadRuntime, fork.ThreadID, work.WorkID, 0, 8000)
	if e != nil || inherited.Retention == nil || inherited.Retention.SHA256 != wantHash || inherited.OutputRef == last.OutputRef {
		t.Fatalf("fork: %+v %v", inherited, e)
	}
	if calls.Load() > 3 {
		t.Fatalf("unexpected replay: %d requests", calls.Load())
	}
	t.Logf("PTY bytes=%d sha256=%s capture_and_live_read=%s peak_heap=%d baseline_heap=%d requests=%d", count, wantHash, captured, peak, initial.HeapAlloc, calls.Load())
}

func TestTerminalOutputCaptureDoesNotHoldProcessLock(t *testing.T) {
	entered, release, done := make(chan struct{}), make(chan struct{}), make(chan struct{})
	p := &terminalProcess{status: terminalProcessStatusRunning, captureOutput: func(text string) (flruntime.ToolOutputRetention, error) {
		close(entered)
		<-release
		return flruntime.ToolOutputRetention{RetainedBytes: int64(len(text)), ObservedBytes: int64(len(text))}, nil
	}}
	p.cond = sync.NewCond(&p.mu)
	go func() { p.appendOutput([]byte("retained")); close(done) }()
	<-entered
	observed := make(chan struct{})
	go func() { _ = p.Snapshot(); close(observed) }()
	select {
	case <-observed:
	case <-time.After(100 * time.Millisecond):
		t.Error("slow persistence held the process state lock")
	}
	close(release)
	<-done
	<-observed
}

func TestTerminalOutputCaptureFailureNeverRetries(t *testing.T) {
	var calls int
	p := &terminalProcess{status: terminalProcessStatusSuccess, outputRef: "retained", captureOutput: func(string) (flruntime.ToolOutputRetention, error) {
		calls++
		return flruntime.ToolOutputRetention{}, errors.New("uncertain append")
	}}
	p.cond = sync.NewCond(&p.mu)
	p.appendOutput([]byte(strings.Repeat("x", 12000)))
	if calls != 1 || p.Snapshot().Retention.Reason != "storage_error" || p.Snapshot().Retention.Complete {
		t.Fatal("uncertain capture replayed or claimed completeness")
	}
}

func TestTerminalOutputReadFailureMarksCaptureIncomplete(t *testing.T) {
	file, err := os.Open(os.DevNull)
	if err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	p := &terminalProcess{tty: file, readDone: make(chan struct{}), status: terminalProcessStatusRunning, outputRef: "retained"}
	p.cond = sync.NewCond(&p.mu)
	p.readLoop()
	if p.Snapshot().Retention.Reason != "capture_error" {
		t.Fatal("PTY read failure claimed complete capture")
	}
}

func TestTerminalOutputQuotaKeepsObservedAndCapturedWatermarksSeparate(t *testing.T) {
	var observed int64
	p := &terminalProcess{status: terminalProcessStatusRunning, outputRef: "retained", captureOutput: func(text string) (flruntime.ToolOutputRetention, error) {
		observed += int64(len(text))
		return flruntime.ToolOutputRetention{RetainedBytes: min(observed, 4000), ObservedBytes: observed, Reason: "output_limit"}, nil
	}, readOutput: func(context.Context, int64, int64) (flruntime.HostWorkOutputChunkPage, error) {
		return flruntime.HostWorkOutputChunkPage{}, nil
	}}
	p.cond = sync.NewCond(&p.mu)
	p.appendOutput([]byte(strings.Repeat("x", 12000)))
	if observed != 12000 || p.capturedSeq != 1 || p.lastSeq != 3 || p.outputReadWouldWaitLocked(1) || p.Snapshot().Retention.Complete {
		t.Fatal("quota mixed observation and retained watermarks")
	}
	preview := p.Snapshot()
	if len(preview.Output) != 4000 || preview.FirstSeq != 1 || preview.LastSeq != 1 || preview.LatestSeq != 1 {
		t.Fatalf("preview advanced across unavailable source: bytes=%d sequences=%d..%d latest=%d", len(preview.Output), preview.FirstSeq, preview.LastSeq, preview.LatestSeq)
	}
}

func TestTerminalOutputReadChecksAuthorityBeforeSource(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	if err := svc.threadsDB.CreateThreadSettings(t.Context(), threadstore.ThreadSettings{ThreadID: "retained-thread", EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, PermissionType: string(FlowerPermissionFullAccess)}); err != nil {
		t.Fatal(err)
	}
	var reads int
	p := &terminalProcess{id: "retained-process", threadID: "retained-thread", endpointID: meta.EndpointID, runID: "retained-run", status: terminalProcessStatusSuccess, readOutput: func(context.Context, int64, int64) (flruntime.HostWorkOutputChunkPage, error) {
		reads++
		return flruntime.HostWorkOutputChunkPage{}, nil
	}}
	p.cond = sync.NewCond(&p.mu)
	svc.terminalProcesses = newTerminalProcessManager()
	svc.terminalProcesses.processes[p.id] = p
	meta.NamespacePublicID = "foreign"
	if _, err := svc.ReadTerminalProcess(t.Context(), meta, p.runID, p.id, 0, p.threadID); err == nil || reads != 0 {
		t.Fatalf("namespace bypass: reads=%d error=%v", reads, err)
	}
	meta = testSendTurnMeta()
	if _, err := svc.ReadTerminalProcess(t.Context(), meta, p.runID, p.id, 0, "different-thread"); err == nil || reads != 0 {
		t.Fatalf("thread mismatch read source: reads=%d error=%v", reads, err)
	}
}
