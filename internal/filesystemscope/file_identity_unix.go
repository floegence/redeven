//go:build linux || darwin

package filesystemscope

import (
	"fmt"
	"os"
	"syscall"
)

// StableFileIdentity identifies a pinned file across reopens on the same volume.
func StableFileIdentity(info os.FileInfo) (string, error) {
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok || stat == nil {
		return "", fmt.Errorf("filesystem identity unavailable")
	}
	return fmt.Sprintf("%d:%d", uint64(stat.Dev), uint64(stat.Ino)), nil
}
