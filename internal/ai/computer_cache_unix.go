//go:build darwin || linux

package ai

import (
	"errors"
	"os"
	"syscall"
)

func lockBrowserCache(root *os.Root) (func(), error) {
	const name = ".flower-browser-owner.lock"
	if info, err := root.Lstat(name); err == nil && !info.Mode().IsRegular() {
		return nil, errManagedBrowserInUse
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	file, err := root.OpenFile(name, os.O_CREATE|os.O_RDWR|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0600)
	if err != nil {
		return nil, err
	}
	if info, err := file.Stat(); err != nil || !info.Mode().IsRegular() {
		file.Close()
		return nil, errManagedBrowserInUse
	}
	if err := syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		file.Close()
		return nil, errManagedBrowserInUse
	}
	return func() { file.Close() }, nil
}
