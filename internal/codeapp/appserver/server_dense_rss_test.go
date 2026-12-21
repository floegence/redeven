//go:build darwin || linux

package appserver

import (
	"runtime"
	"syscall"
	"testing"
)

func init() {
	denseServerPeakBytes = func() (int64, error) {
		var stats syscall.Rusage
		if err := syscall.Getrusage(syscall.RUSAGE_SELF, &stats); err != nil {
			return 0, err
		}
		peak := int64(stats.Maxrss)
		if runtime.GOOS == "linux" {
			peak *= 1024
		}
		return peak, nil
	}
}
func TestDenseServerPeakRSSUnits(t *testing.T) {
	peak, err := denseServerPeakBytes()
	if err != nil || peak < 1<<20 {
		t.Fatalf("peak in bytes %d, err=%v", peak, err)
	}
}
