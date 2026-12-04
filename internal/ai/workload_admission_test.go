package ai

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/runtimeservice"
)

func TestSendUserTurnRejectsWorkloadAdmissionBeforeFloretMutation(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "lifecycle admission", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	admissionErr := errors.New("workload admission denied")
	svc.SetWorkloadAdmission(func(workload runtimeservice.ManagedWorkload) (func(), error) {
		if workload.Kind != "ai_turn" || !workload.Protected {
			t.Fatalf("workload = %#v", workload)
		}
		return nil, admissionErr
	})

	_, err = svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{
		ClientRequestID: "request-fenced", ThreadID: thread.ThreadID, Input: RunInput{Text: "must not start"},
	})
	if !errors.Is(err, admissionErr) {
		t.Fatalf("SendUserTurn error = %v", err)
	}
	view, err := svc.threadRuntime.View(t.Context(), identity.ThreadID(thread.ThreadID))
	if err != nil {
		t.Fatal(err)
	}
	if len(view.Items) != 0 || len(view.Queue) != 0 {
		t.Fatalf("fenced turn mutated Floret view = %#v", view)
	}
}

func TestAITurnWorkloadLeaseCoversCanonicalTurnLifetime(t *testing.T) {
	svc := newRealtimeTestService(t, 50*time.Millisecond)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "lifecycle lease", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	var admitted atomic.Int32
	var released atomic.Int32
	svc.SetWorkloadAdmission(func(workload runtimeservice.ManagedWorkload) (func(), error) {
		if workload.Kind != "ai_turn" {
			t.Fatalf("workload = %#v", workload)
		}
		admitted.Add(1)
		return func() { released.Add(1) }, nil
	})

	response, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{
		ClientRequestID: "request-leased", ThreadID: thread.ThreadID, Input: RunInput{Text: "finish"},
	})
	if err != nil || response.Kind != "start" {
		t.Fatalf("SendUserTurn response=%#v error=%v", response, err)
	}
	if admitted.Load() != 1 || released.Load() != 0 {
		t.Fatalf("lease immediately after admission = admitted:%d released:%d", admitted.Load(), released.Load())
	}
	deadline := time.Now().Add(3 * time.Second)
	for released.Load() != 1 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if released.Load() != 1 {
		t.Fatalf("turn lease was not released at canonical terminal state: admitted=%d released=%d", admitted.Load(), released.Load())
	}
}

type blockedLeaseSummary struct {
	flruntime.ThreadService
	entered, resume chan struct{}
	calls           atomic.Int32
}

func (reader *blockedLeaseSummary) Summary(ctx context.Context, id identity.ThreadID) (flruntime.ThreadSummary, error) {
	if reader.calls.Add(1) == 1 {
		close(reader.entered)
	}
	select {
	case <-reader.resume:
		return flruntime.ThreadSummary{ID: id, Activity: flruntime.ThreadActivityIdle}, nil
	case <-ctx.Done():
		return flruntime.ThreadSummary{}, ctx.Err()
	}
}

func TestReceiptReturnsWhileIdleSampleIsBlocked(t *testing.T) {
	reader := &blockedLeaseSummary{entered: make(chan struct{}), resume: make(chan struct{})}
	var old, newer atomic.Int32
	svc := &Service{threadRuntime: reader, lifecycleCtx: t.Context(), workloadLeases: map[string]*aiWorkloadLease{"first": {release: func() { old.Add(1) }}}}
	returned := make(chan struct{})
	go func() { svc.acceptAIUserTurnReceipt(t.Context(), "first", "thread"); close(returned) }()
	defer func() { close(reader.resume); svc.serviceWorkers.Wait() }()
	select {
	case <-reader.entered:
	case <-time.After(2 * time.Second):
		t.Fatal("no sample")
	}
	select {
	case <-returned:
	case <-time.After(time.Second):
		t.Fatal("receipt blocked on summary")
	}
	svc.acceptAIUserTurnReceipt(t.Context(), "first", "thread")
	svc.workloadMu.Lock()
	svc.workloadLeases["next"] = &aiWorkloadLease{accepted: true, threadID: "thread", release: func() { newer.Add(1) }}
	svc.workloadMu.Unlock()
	t.Cleanup(func() {
		if old.Load() != 1 || newer.Load() != 0 || reader.calls.Load() != 1 {
			t.Errorf("releases old=%d new=%d queries=%d", old.Load(), newer.Load(), reader.calls.Load())
		}
	})
}

func TestHostedTerminalProcessLeaseEndsAfterProcessReap(t *testing.T) {
	manager := newTerminalProcessManager()
	var released atomic.Int32
	manager.SetWorkloadAdmission(func(workload runtimeservice.ManagedWorkload) (func(), error) {
		if workload.Kind != "ai_terminal_process" || workload.Identity != "ai_terminal_process:process-leased" || !workload.Protected {
			t.Fatalf("workload = %#v", workload)
		}
		return func() { released.Add(1) }, nil
	})
	process, err := manager.Start(terminalProcessStartRequest{
		ProcessID: "process-leased", EndpointID: "env", ThreadID: "thread", RunID: "run", TurnID: "turn",
		ToolID: "tool", ToolName: "terminal_exec", Command: "exit 0", CwdAbs: t.TempDir(), Shell: "/bin/sh",
	})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-process.reapedDone:
	case <-time.After(3 * time.Second):
		t.Fatal("terminal process did not reap")
	}
	if released.Load() != 1 {
		t.Fatalf("terminal process release count = %d", released.Load())
	}
}

func TestHostedTerminalProcessRejectsWorkloadAdmissionBeforeSpawn(t *testing.T) {
	manager := newTerminalProcessManager()
	admissionErr := errors.New("workload admission denied")
	manager.SetWorkloadAdmission(func(runtimeservice.ManagedWorkload) (func(), error) {
		return nil, admissionErr
	})
	_, err := manager.Start(terminalProcessStartRequest{
		ProcessID: "process-fenced", EndpointID: "env", ThreadID: "thread", RunID: "run", TurnID: "turn",
		ToolID: "tool", ToolName: "terminal_exec", Command: "exit 0", CwdAbs: t.TempDir(), Shell: "/bin/sh",
	})
	if !errors.Is(err, admissionErr) {
		t.Fatalf("Start error = %v", err)
	}
	if manager.active != 0 || len(manager.processes) != 0 {
		t.Fatalf("fenced process mutated manager = active:%d processes:%d", manager.active, len(manager.processes))
	}
}
