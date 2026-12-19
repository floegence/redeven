package ai

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

const verificationPolicy = `(version 1)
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

type verificationResult struct {
	Code   int
	Output string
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

// Only reviewed deliveries require a separate offline verifier. Direct work
// and model discovery must not depend on the verifier or its sandbox.
func checkDeliveryVerifier(ctx context.Context, stateDir string) error {
	if runtime.GOOS != "darwin" {
		return ErrWorkerSandbox
	}
	dir, err := workerPrivateDir(stateDir, "check-")
	if err != nil {
		return ErrWorkerSandbox
	}
	defer os.RemoveAll(dir)
	identity, err := workerDirectoryIdentity(dir)
	if err != nil {
		return ErrWorkerSandbox
	}
	probe, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	result, err := runOfflineCheck(probe, dir, dir, identity, "printf ready")
	if err != nil || result.Code != 0 || result.Output != "ready" {
		return ErrWorkerSandbox
	}
	return nil
}

func runOfflineCheck(ctx context.Context, repo, scratch, identity, command string) (verificationResult, error) {
	args := []string{"-D", "REPO=" + repo, "-D", "SCRATCH=" + scratch, "-D", "GIT=" + filepath.Join(repo, ".git"), "-D", "CODEX=" + filepath.Join(repo, ".codex"), "-D", "AGENTS=" + filepath.Join(repo, ".agents"), "-p", verificationPolicy, "/bin/sh", "-c", command}
	launcher, argv := workerProcessInvocation(repo, identity, "/usr/bin/sandbox-exec", args)
	step, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	cmd := workerCommandProcess(step, launcher, argv, repo, []string{"PATH=/usr/bin:/bin:/opt/homebrew/bin", "HOME=" + scratch, "TMPDIR=" + scratch, "LC_ALL=C"})
	output := &boundedProbeOutput{}
	cmd.Stdout, cmd.Stderr = output, output
	if err := cmd.Start(); err != nil {
		return verificationResult{}, err
	}
	err := cmd.Wait()
	if workerProcessGroupUnconfirmed(cmd) {
		_ = terminateWorkerProcessGroup(cmd)
		return verificationResult{}, exec.ErrWaitDelay
	}
	if step.Err() != nil {
		return verificationResult{}, step.Err()
	}
	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		return verificationResult{}, err
	}
	if cmd.ProcessState.ExitCode() < 0 || errors.Is(err, exec.ErrWaitDelay) {
		return verificationResult{}, fmt.Errorf("repository command interrupted: %w", err)
	}
	return verificationResult{Code: cmd.ProcessState.ExitCode(), Output: workerBoundedText(output.buffer.String(), 8192)}, nil
}
