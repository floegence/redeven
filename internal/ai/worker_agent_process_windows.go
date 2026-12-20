//go:build windows

package ai

import (
	"context"
	"errors"
	"os/exec"
)

func validateWorkerRepositoryTree(ctx context.Context, repo string) error {
	return validateWorkerTree(ctx, repo, true)
}
func validateWorkerTree(context.Context, string, bool) error {
	return errors.New("development adapter unavailable on Windows")
}

func configureWorkerProcessGroup(*exec.Cmd) {}

func workerDirectoryIdentity(string) (string, error) {
	return "", errors.New("worker adapter unavailable on Windows")
}
func workerProcessInvocation(_, _, binary string, args []string) (string, []string) {
	return binary, args
}

func workerProcessGroupUnconfirmed(*exec.Cmd) bool { return true }

func interruptWorkerProcessGroup(cmd *exec.Cmd) error { return terminateWorkerProcessGroup(cmd) }

func terminateWorkerProcessGroup(cmd *exec.Cmd) error {
	if cmd == nil || cmd.Process == nil {
		return errors.New("worker process handle is unavailable")
	}
	return cmd.Process.Kill()
}
