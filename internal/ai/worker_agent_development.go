package ai

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"path/filepath"
	"time"
)

const workerCommandPolicy = `(version 1)
(deny default)
(import "dyld-support.sb")
(deny syscall-unix (syscall-number SYS_setsid) (syscall-number SYS_setpgid))
(allow process-exec* process-fork sysctl-read)
(allow signal (target self))
(allow file-read-metadata)
(allow file-map-executable (subpath "/usr/lib") (subpath "/System/Library") (subpath "/bin") (subpath "/usr/bin") (subpath "/opt/homebrew/Cellar") (subpath (param "REPO")) (subpath (param "SCRATCH")))
(allow file-read* (subpath "/bin") (subpath "/usr/bin") (subpath "/usr/lib") (subpath "/usr/share") (subpath "/System/Library") (subpath "/Library/Developer/CommandLineTools") (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/bin") (subpath "/opt/homebrew/opt") (literal "/dev/urandom") (literal "/dev/random"))
(allow file-read* file-write* (subpath (param "REPO")) (subpath (param "SCRATCH")) (literal "/dev/null"))
(deny file-read* file-write* (subpath (param "GIT")) (subpath (param "CODEX")) (subpath (param "AGENTS")))`

type workerCommandObservation struct {
	Code   int    `json:"exit_code"`
	Output string `json:"output"`
}

func (cli workerAgentCLI) supportsDevelopment() bool {
	return cli.taskMode() == "development"
}

func workerCommandProcess(ctx context.Context, exe string, args []string, dir string, env []string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, exe, args...)
	cmd.Dir, cmd.Env = dir, env
	configureWorkerProcessGroup(cmd)
	cmd.Cancel = func() error { return terminateWorkerProcessGroup(cmd) }
	cmd.WaitDelay = 2 * time.Second
	return cmd
}

func runRepositoryCommand(ctx context.Context, repo, scratch, identity, command string) (workerCommandObservation, error) {
	args := []string{"-D", "REPO=" + repo, "-D", "SCRATCH=" + scratch, "-D", "GIT=" + filepath.Join(repo, ".git"), "-D", "CODEX=" + filepath.Join(repo, ".codex"), "-D", "AGENTS=" + filepath.Join(repo, ".agents"), "-p", workerCommandPolicy, "/bin/sh", "-c", command}
	launcher, argv := workerProcessInvocation(repo, identity, repo, "/usr/bin/sandbox-exec", args)
	step, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	cmd := workerCommandProcess(step, launcher, argv, repo, []string{"PATH=/usr/bin:/bin:/opt/homebrew/bin", "HOME=" + scratch, "TMPDIR=" + scratch, "LC_ALL=C"})
	output := &boundedProbeOutput{}
	cmd.Stdout, cmd.Stderr = output, output
	if err := cmd.Start(); err != nil {
		return workerCommandObservation{}, err
	}
	err := cmd.Wait()
	if workerProcessGroupUnconfirmed(cmd) {
		_ = terminateWorkerProcessGroup(cmd)
		return workerCommandObservation{}, exec.ErrWaitDelay
	}
	if step.Err() != nil {
		return workerCommandObservation{}, step.Err()
	}
	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		return workerCommandObservation{}, err
	}
	if cmd.ProcessState.ExitCode() < 0 || errors.Is(err, exec.ErrWaitDelay) {
		return workerCommandObservation{}, fmt.Errorf("repository command interrupted: %w", err)
	}
	return workerCommandObservation{Code: cmd.ProcessState.ExitCode(), Output: workerBoundedText(output.buffer.String(), 8192)}, nil
}
