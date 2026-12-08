//go:build unix

package ai

import (
	"os"
	"syscall"
)

func singleForkFileLink(_ *os.File, info os.FileInfo) bool {
	stat, ok := info.Sys().(*syscall.Stat_t)
	return ok && stat.Nlink == 1
}
