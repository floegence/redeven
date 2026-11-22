package ai

import (
	"errors"
	"os/exec"
	"strconv"
	"strings"
)

func terminalTestProcessStatus(pid int) (present, zombie bool, err error) {
	out, err := exec.Command("ps", "-p", strconv.Itoa(pid), "-o", "stat=").Output()
	state := strings.TrimSpace(string(out))
	var exit *exec.ExitError
	if errors.As(err, &exit) && exit.ExitCode() == 1 && state == "" {
		return false, false, nil
	}
	return state != "", strings.HasPrefix(state, "Z"), err
}
