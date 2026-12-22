package ai

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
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
	stream := &workerJSONOutput{worker: cli.id, answer: capture}
	if capture != nil {
		stream.activity = capture.activity
	}
	if stream.activity != nil && (cli.id == "codex" || cli.id == "claude_code") {
		args = stream.progressArgs(ctx, cli, args, request.StateDir, source)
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
	if cli.id != "codex" || stream.resultDir != "" {
		cmd.Stdout = stream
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

// Determine support before dispatch. The probe has no assignment, repository
// working directory or stdin. A task is never replayed to change formats.
func (out *workerJSONOutput) progressArgs(ctx context.Context, cli workerAgentCLI, args []string, stateDir, source string) []string {
	dir, err := workerPrivateDir(stateDir, "help-")
	if err != nil {
		return args
	}
	defer os.RemoveAll(dir)
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	help := []string{"--help"}
	if cli.id == "codex" {
		help = []string{"--no-daemon", "exec", "--help"}
	}
	cmd := cli.process(ctx, help, dir, "", source)
	var buf boundedProbeOutput
	cmd.Stdout = &buf
	err = cmd.Run()
	if cmd.Process == nil || !settleWorkerGroup(ctx, cmd) || err != nil {
		return args
	}
	usage := buf.buffer.String()
	fields := strings.Fields(usage)
	if cli.id == "codex" && slices.Contains(fields, "--json") && slices.Contains(fields, "--output-last-message") {
		// Codex keeps the authoritative final message separate from optional JSONL.
		if private, err := workerPrivateDir(stateDir, "answer-"); err == nil {
			out.resultDir = private
			return slices.Insert(args, len(args)-1, "--json", "--output-last-message", filepath.Join(private, "report"))
		}
	}
	if cli.id == "claude_code" && slices.Contains(fields, "--output-format") && slices.Contains(fields, "--verbose") && strings.Contains(usage, "stream-json") {
		out.stream = true
		args[slices.Index(args, "--output-format")+1] = "stream-json"
		return append(args, "--verbose")
	}
	return args
}

func cleanupWorkerAnswer(cmd *exec.Cmd) {
	if out, ok := cmd.Stdout.(*workerJSONOutput); ok && out.resultDir != "" {
		os.RemoveAll(out.resultDir)
	}
}
