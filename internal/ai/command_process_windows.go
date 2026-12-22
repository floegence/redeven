//go:build windows

package ai

import (
	"errors"
	"os/exec"
)

func configureCommandExecProcessGroup(cmd *exec.Cmd) {
	// Not supported in this simplified Windows implementation.
}

func terminateCommandExecProcessGroup(cmd *exec.Cmd) error {
	if cmd == nil || cmd.Process == nil {
		return errors.New("terminal process handle is unavailable")
	}
	return cmd.Process.Kill()
}

func commandExecWasTerminated(err error) bool {
	// Process.Kill uses the same exit code as ordinary command failures.
	// Preserve the observed exit result instead of inventing signal evidence.
	return false
}
