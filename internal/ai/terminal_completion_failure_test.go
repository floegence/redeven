package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
)

type terminalCompletionFailureService struct {
	flruntime.ThreadOutputService
	flruntime.ThreadService
	flruntime.ThreadHostWorkService
	calls   int
	failure error
	settled chan flruntime.CompleteHostWorkInput
}

func (s *terminalCompletionFailureService) BindHostWork(context.Context, flruntime.BindHostWorkInput) error {
	return nil
}
func (s *terminalCompletionFailureService) ReadHostWorkOutputChunks(context.Context, flruntime.HostWorkOutputChunksInput) (flruntime.HostWorkOutputChunkPage, error) {
	return flruntime.HostWorkOutputChunkPage{}, s.failure
}
func (s *terminalCompletionFailureService) CompleteHostWork(_ context.Context, input flruntime.CompleteHostWorkInput) error {
	s.calls++
	if err := input.Activity.Validate(); err != nil {
		return err
	}
	if s.settled != nil {
		s.settled <- input
	}
	return s.failure
}
func TestTerminalCompletionPersistenceFailureIsImmediatelyObservable(t *testing.T) {
	failure := errors.New("fixture storage commit failed")
	service := &terminalCompletionFailureService{failure: failure}
	var logs bytes.Buffer
	r := &run{threadRuntime: service, log: slog.New(slog.NewJSONHandler(&logs, nil))}
	req := terminalProcessStartRequest{ThreadID: "thread", RunID: "run", TurnID: "turn", ToolID: "exec", ToolName: "terminal_exec", ProcessID: "process"}
	ctx := context.WithValue(t.Context(), floretToolExecutionAuthorizationContextKey{}, floretToolExecutionAuthorization{toolID: req.ToolID, toolName: req.ToolName, effectAttemptID: "effect"})
	if err := r.bindTerminalWork(ctx, &req); err != nil {
		t.Fatal(err)
	}
	p := newTerminalReadWaitTestProcess(0)
	p.initialResultReady = make(chan struct{})
	close(p.initialResultReady)
	p.status = terminalProcessStatusSuccess
	p.appendOutput([]byte(strings.Repeat("x", 9001)))
	if err := req.Complete(p); !errors.Is(err, failure) {
		t.Fatal(err)
	}
	if service.calls != 1 || !strings.Contains(logs.String(), "terminal completion persistence failed") || !strings.Contains(logs.String(), "fixture storage commit failed") {
		t.Fatalf("missing diagnostic or replay: calls=%d log=%s", service.calls, logs.String())
	}
	if strings.Contains(logs.String(), strings.Repeat("x", 100)) {
		t.Fatal("diagnostic leaked process output")
	}
}

func TestTerminalCompletionPreservesLateInitialInputFailure(t *testing.T) {
	service := &terminalCompletionFailureService{settled: make(chan flruntime.CompleteHostWorkInput, 1)}
	r := &run{threadRuntime: service}
	req := terminalProcessStartRequest{ThreadID: "thread", RunID: "run", TurnID: "turn", ToolID: "exec", ToolName: "terminal_exec", ProcessID: "process"}
	ctx := context.WithValue(t.Context(), floretToolExecutionAuthorizationContextKey{}, floretToolExecutionAuthorization{toolID: req.ToolID, toolName: req.ToolName, effectAttemptID: "effect"})
	if err := r.bindTerminalWork(ctx, &req); err != nil {
		t.Fatal(err)
	}
	p := newTerminalReadWaitTestProcess(0)
	p.status = terminalProcessStatusSuccess
	p.initialResultReady = make(chan struct{})
	done := make(chan error, 1)
	go func() { done <- req.Complete(p) }()
	select {
	case <-service.settled:
		close(p.initialResultReady)
		t.Fatal("persisted success before initial PTY input finished")
	case <-time.After(20 * time.Millisecond):
	}
	p.recordInitialInputFailure(errors.New("initial input closed after exit"))
	close(p.initialResultReady)
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("completion did not settle after initial observation")
	}
	input := <-service.settled
	var result terminalProcessSnapshot
	if err := json.Unmarshal(input.Result, &result); err != nil {
		t.Fatal(err)
	}
	if input.Notify || result.Status != terminalProcessStatusError || result.Error == nil || !strings.Contains(result.Error.Message, "initial input closed after exit") {
		t.Fatalf("lost initial input failure or requested automatic wake: %+v", input)
	}
}
