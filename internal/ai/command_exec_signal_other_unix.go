//go:build !darwin && !windows

package ai

func commandExecGroupSignalError(_ int, err error) error {
	return commandExecGroupSignalResult(err)
}
