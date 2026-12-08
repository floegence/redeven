//go:build !windows

package ai

import (
	"context"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
)

func TestTerminalExecYieldReturnsRunningProcessThenFinalStatus(t *testing.T) {
	manager := newTerminalProcessManager()
	t.Cleanup(func() { _ = manager.Close(context.Background()) })

	process, err := manager.Start(terminalProcessStartRequest{
		ProcessID: "terminal-exec-yield-test", EndpointID: "endpoint-test", ThreadID: "thread-test",
		RunID: "run-test", TurnID: "turn-test", ToolID: "tool-test", ToolName: "terminal_exec",
		Command: "read input; printf 'finished:%s\\n' \"$input\"", CwdAbs: t.TempDir(), Shell: "/bin/sh",
		Env: []string{"HOME=" + t.TempDir(), "PATH=/usr/bin:/bin"},
	})
	if err != nil {
		t.Fatal(err)
	}

	snapshot, err := process.WaitForYieldContext(t.Context(), 20)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Status != terminalProcessStatusRunning || snapshot.ProcessID != "terminal-exec-yield-test" {
		t.Fatalf("yield did not return the live process: %+v", snapshot)
	}
	if terminalProcessResultPayload(snapshot)["completed"] != false {
		t.Fatal("running terminal_exec result was marked completed")
	}
	if commands := manager.runningCommands(process.endpointID, process.catalogEndpointID, process.threadID); len(commands) != 0 {
		t.Fatal("initial exec wait appeared as background work")
	}
	close(process.initialResultReady)
	commands := manager.runningCommands(process.endpointID, process.catalogEndpointID, process.threadID)
	if len(commands) != 1 || commands[0].ProcessID != process.id || commands[0].RunID != process.runID || commands[0].Command != process.command {
		t.Fatalf("missing yielded command: %+v", commands)
	}
	for _, scope := range [][3]string{{"other", process.catalogEndpointID, process.threadID}, {process.endpointID, "other", process.threadID}, {process.endpointID, process.catalogEndpointID, "other"}} {
		if len(manager.runningCommands(scope[0], scope[1], scope[2])) != 0 {
			t.Fatal("command visible outside its scope")
		}
	}
	process.mu.Lock()
	terminationRequested := process.terminationRequested
	process.mu.Unlock()
	if terminationRequested {
		t.Fatal("ending the initial wait requested process termination")
	}
	select {
	case <-process.reapedDone:
		t.Fatal("process was reaped when only the initial wait ended")
	default:
	}

	if _, err := process.Write("done\n"); err != nil {
		t.Fatalf("release interactive command: %v", err)
	}
	snapshot, err = process.WaitForYieldContext(t.Context(), int64(time.Second/time.Millisecond))
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Status != terminalProcessStatusSuccess || terminalProcessResultPayload(snapshot)["completed"] != true {
		t.Fatalf("completed terminal_exec result not returned: %+v", snapshot)
	}
	if snapshot.ProcessID != "terminal-exec-yield-test" || snapshot.ExitCode != 0 {
		t.Fatalf("completed process identity or exit code lost: %+v", snapshot)
	}
	if len(manager.runningCommands(process.endpointID, process.catalogEndpointID, process.threadID)) != 0 {
		t.Fatal("completed command remained in inventory")
	}
}

func TestTerminalExecStopDuringInitialOutput(t *testing.T) {
	manager := newTerminalProcessManager()
	t.Cleanup(func() { _ = manager.Close(context.Background()) })
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	reads := 0
	process, err := manager.Start(terminalProcessStartRequest{
		ProcessID: "stop-during-output", EndpointID: "endpoint", ThreadID: "thread",
		RunID: "run", TurnID: "turn", ToolID: "tool", ToolName: "terminal_exec",
		Command: "read answer", CwdAbs: t.TempDir(), Shell: "/bin/sh",
		ReadOutput: func(readCtx context.Context, _, _ int64) (flruntime.HostWorkOutputChunkPage, error) {
			reads++
			if reads == 1 {
				cancel()
			}
			return flruntime.HostWorkOutputChunkPage{}, readCtx.Err()
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	snapshot, err := process.WaitForYieldContext(ctx, 5)
	if err != nil || snapshot.Status != terminalProcessStatusCanceled || reads != 2 {
		t.Fatalf("initial stop: status=%s reads=%d error=%v", snapshot.Status, reads, err)
	}
	select {
	case <-process.reapedDone:
	default:
		t.Fatal("initial result preceded process reap")
	}
}
