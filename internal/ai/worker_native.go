package ai

import (
	"context"
	"os"
	"os/exec"
	"strings"
)

// Use the CLI's own noninteractive mode, configuration and approval behavior.
// The working directory is a starting point, not a sandbox.
func prepareWorker(ctx context.Context, cli workerAgentCLI, binary string, request workerAgentStartRequest, identity, source string, capture *workerAgentOutputCapture) (*exec.Cmd, error) {
	args, err := workerModelInvocation(cli, request.WorkerModel)
	if err != nil {
		return nil, err
	}
	launcher, argv := workerProcessInvocation(request.WorkingDir, identity, binary, args)
	cmd := workerCommandProcess(ctx, launcher, argv, request.WorkingDir, workerAgentEnvironment(os.Environ(), source))
	if cli.id == "pi" {
		return cmd, nil
	}
	cmd.Stdin = strings.NewReader(buildWorkerAgentPrompt(request))
	cmd.Stdout = capture
	if cli.id == "opencode" {
		cmd.Stdout = &openCodeWorkerOutput{answer: capture}
	}
	if cli.id == "codex" || cli.id == "opencode" {
		// Give the CLI time to stop its own tool sessions and private server.
		// CommandContext still enforces WaitDelay.
		cmd.Cancel = func() error { return cmd.Process.Signal(os.Interrupt) }
	}
	return cmd, nil
}
