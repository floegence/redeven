//go:build !darwin && !linux

package terminal

import "os"

const agentStateReadFlags = os.O_RDONLY
