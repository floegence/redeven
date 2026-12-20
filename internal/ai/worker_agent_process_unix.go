//go:build !windows

package ai

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
)

func configureWorkerProcessGroup(cmd *exec.Cmd) {
	if cmd != nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	}
}

func workerDirectoryIdentity(path string) (string, error) {
	canonical, err := filepath.EvalSymlinks(path)
	if err != nil || canonical != path {
		return "", errors.New("worker repository path changed")
	}
	info, err := os.Stat(path)
	if err != nil {
		return "", err
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok || !info.IsDir() {
		return "", errors.New("worker repository identity unavailable")
	}
	return fmt.Sprintf("%d:%d", stat.Dev, stat.Ino), nil
}

func validateWorkerRepositoryTree(ctx context.Context, repo string) error {
	return validateWorkerTree(ctx, repo, true)
}

func validateWorkerTree(ctx context.Context, repo string, requireGit bool) error {
	git, err := os.Lstat(filepath.Join(repo, ".git"))
	missing := err != nil && (requireGit || !errors.Is(err, os.ErrNotExist))
	if missing || err == nil && !git.IsDir() && !git.Mode().IsRegular() {
		return errors.New("development requires a Git working tree root")
	}
	root, err := os.Stat(repo)
	if err != nil {
		return err
	}
	volume := root.Sys().(*syscall.Stat_t).Dev
	return filepath.WalkDir(repo, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if path == filepath.Join(repo, ".git") {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.Name() == ".git" {
			return errors.New("development repository contains another Git working tree")
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		stat := info.Sys().(*syscall.Stat_t)
		if stat.Dev != volume || info.Mode().IsRegular() && stat.Nlink != 1 || !entry.IsDir() && !info.Mode().IsRegular() && info.Mode()&os.ModeSymlink == 0 {
			return errors.New("development repository contains a mounted tree, shared hard link or special file")
		}
		return nil
	})
}

func workerProcessInvocation(path, expected, binary string, args []string) (string, []string) {
	stat := `/usr/bin/stat -c '%d:%i' .`
	if runtime.GOOS == "darwin" {
		stat = `/usr/bin/stat -f '%d:%i' .`
	}
	guard := `[ "$(pwd -P)" = "$1" ] && [ "$(` + stat + `)" = "$2" ] || exit 125; shift 2; exec "$@"`
	return "/bin/sh", append([]string{"-c", guard, "redeven-worker", path, expected, binary}, args...)
}

func workerProcessGroupUnconfirmed(cmd *exec.Cmd) bool {
	if cmd.Process == nil {
		return true
	}
	deadline := time.Now().Add(250 * time.Millisecond)
	for {
		err := syscall.Kill(-cmd.Process.Pid, 0)
		if errors.Is(err, syscall.ESRCH) {
			return false
		}
		if !time.Now().Before(deadline) {
			return true
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func interruptWorkerProcessGroup(cmd *exec.Cmd) error {
	if cmd.Process == nil || cmd.Process.Pid <= 0 {
		return os.ErrProcessDone
	}
	return syscall.Kill(-cmd.Process.Pid, syscall.SIGINT)
}

func terminateWorkerProcessGroup(cmd *exec.Cmd) error {
	if cmd == nil || cmd.Process == nil || cmd.Process.Pid <= 0 {
		return errors.New("worker process handle is unavailable")
	}
	err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	if errors.Is(err, syscall.ESRCH) {
		return os.ErrProcessDone
	}
	return err
}
