package ai

import (
	"errors"
	"fmt"

	"golang.org/x/sys/unix"
)

func terminalTestProcessStatus(pid int) (present, zombie bool, err error) {
	processes, err := unix.SysctlKinfoProcSlice("kern.proc.pid", pid)
	if errors.Is(err, unix.ESRCH) || err == nil && len(processes) == 0 {
		return false, false, nil
	}
	if err != nil {
		return false, false, err
	}
	if len(processes) != 1 || int(processes[0].Proc.P_pid) != pid {
		return false, false, fmt.Errorf("unexpected process identity for pid %d", pid)
	}
	const zombieStatus = 5
	return true, processes[0].Proc.P_stat == zombieStatus, nil
}
