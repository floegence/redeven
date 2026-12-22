//go:build !windows

package ai

import (
	"context"
	"errors"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"

	aitools "github.com/floegence/redeven/internal/ai/tools"
)

func TestTerminalStopPreservesConcurrentNormalExit(t *testing.T) {
	for _, exit := range []string{"0", "1"} {
		t.Run(exit, func(t *testing.T) {
			cmd := exec.Command("/bin/sh", "-c", "exit "+exit)
			if err := cmd.Start(); err != nil {
				t.Fatal(err)
			}
			drained := make(chan struct{})
			close(drained)
			process := &commandProcess{cmd: cmd, status: commandProcessStatusRunning, terminationRequested: true, readDone: drained, reapedDone: make(chan struct{})}
			process.cond = sync.NewCond(&process.mu)
			process.waitLoop()
			want := commandProcessStatusSuccess
			if exit == "1" {
				want = commandProcessStatusError
			}
			if got := process.Snapshot().Status; got != want {
				t.Fatalf("concurrent exit %s became %s", exit, got)
			}
			if exit == "1" {
				snapshot := process.Snapshot()
				if snapshot.Error == nil || snapshot.Error.Code != aitools.ErrorCodeCommandFailed || snapshot.ExitCode != 1 {
					t.Fatalf("normal exit classified as runtime uncertainty: %#v", snapshot)
				}
				if commandProcessResultPayload(snapshot)["completed"] != true {
					t.Fatal("normal nonzero exit did not retain completion")
				}
			}
		})
	}
}

func TestTerminalStopReturnsTerminationFailureWithoutWaiting(t *testing.T) {
	process := &commandProcess{status: commandProcessStatusRunning, reapedDone: make(chan struct{})}
	process.cond = sync.NewCond(&process.mu)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	start := time.Now()
	snapshot, err := process.WaitForYieldContext(ctx, 10000)
	if err == nil || errors.Is(err, context.DeadlineExceeded) || time.Since(start) > time.Second {
		t.Fatalf("termination failure was hidden or blocked: %v", err)
	}
	if snapshot.Status != commandProcessStatusRunning || process.terminationRequested {
		t.Fatalf("failed termination was marked confirmed: %#v", snapshot)
	}
}

func TestTerminalStopRequiresOutputDrain(t *testing.T) {
	cmd := exec.Command("/bin/sh", "-c", "exit 0")
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	process := &commandProcess{cmd: cmd, status: commandProcessStatusRunning, readDone: make(chan struct{}), reapedDone: make(chan struct{})}
	process.cond = sync.NewCond(&process.mu)
	process.waitLoop()
	_, err := process.WaitForYieldContext(t.Context(), 10000)
	if err == nil {
		t.Fatal("undrained output was confirmed")
	}
}

func TestTerminalGrepNoMatchesRetainsCompletedOutput(t *testing.T) {
	manager := newCommandProcessManager()
	t.Cleanup(func() { _ = manager.Close(context.Background()) })
	process, err := manager.Start(commandProcessStartRequest{
		ProcessID: "grep-no-matches", EndpointID: "env", ThreadID: "thread", RunID: "run", TurnID: "turn",
		ToolID: "tool", ToolName: "command_run", Command: "printf 'absent\n' | /usr/bin/grep -c present", CwdAbs: t.TempDir(), Shell: "/bin/sh", Env: []string{"HOME=" + t.TempDir(), "PATH=/usr/bin:/bin"},
	})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-process.reapedDone:
	case <-time.After(3 * time.Second):
		t.Fatal("grep did not finish")
	}
	snapshot := process.Snapshot()
	if snapshot.ExitCode != 1 || strings.TrimSpace(snapshot.Output) != "0" || snapshot.Error == nil || snapshot.Error.Code != aitools.ErrorCodeCommandFailed || commandProcessResultPayload(snapshot)["completed"] != true {
		t.Fatalf("grep completion facts lost: %+v", snapshot)
	}
}
