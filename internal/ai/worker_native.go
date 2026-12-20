package ai

import (
	"context"
	"encoding/json"
	"os/exec"
	"strings"
	"time"
)

// Use the CLI's own noninteractive mode, configuration and approval behavior.
// The working directory is a starting point, not a sandbox.
func prepareWorker(ctx context.Context, cli workerAgentCLI, request workerAgentStartRequest, identity, source string, capture *workerAgentOutputCapture) (*exec.Cmd, error) {
	args, err := workerModelInvocation(cli, request.WorkerModel)
	if err != nil {
		return nil, err
	}
	cmd := cli.process(ctx, args, request.WorkingDir, identity, source)
	if cli.id == "pi" {
		return cmd, nil
	}
	prompt := buildWorkerAgentPrompt(request)
	if cli.id == "antigravity" {
		var input strings.Builder
		err := json.NewEncoder(&input).Encode(map[string]any{"event": "user", "message": map[string]string{"content": prompt}})
		if err != nil {
			return nil, err
		}
		prompt = input.String()
	}
	cmd.Stdin = strings.NewReader(prompt)
	cmd.Stdout = capture
	if cli.id != "codex" {
		cmd.Stdout = &workerJSONOutput{worker: cli.id, answer: capture}
	}
	if cli.id == "codex" || cli.id == "opencode" || cli.id == "antigravity" {
		// Give the CLI time to stop its own tool sessions and private server.
		// CommandContext still enforces WaitDelay.
		cmd.Cancel = func() error {
			if err := interruptWorkerProcessGroup(cmd); err != nil {
				return err
			}
			deadline := time.Now().Add(cmd.WaitDelay)
			for workerProcessGroupUnconfirmed(cmd) {
				if !time.Now().Before(deadline) {
					return terminateWorkerProcessGroup(cmd)
				}
			}
			return nil
		}
	}
	return cmd, nil
}
