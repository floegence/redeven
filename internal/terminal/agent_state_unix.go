//go:build darwin || linux

package terminal

import "syscall"

const agentStateReadFlags = syscall.O_RDONLY | syscall.O_NOFOLLOW | syscall.O_NONBLOCK
