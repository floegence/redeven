package toolnames

const (
	CommandNamespace  = "builtin.command"
	CommandRun        = "command_run"
	CommandReadOutput = "command_read_output"
	CommandWriteStdin = "command_write_stdin"
	CommandTerminate  = "command_terminate"

	SharedTerminalNamespace     = "builtin.shared_terminal"
	SharedTerminalCreate        = "shared_terminal_create"
	SharedTerminalObserveScreen = "shared_terminal_observe_screen"
	SharedTerminalSendInput     = "shared_terminal_send_input"
)

func IsCommand(name string) bool {
	switch name {
	case CommandRun, CommandReadOutput, CommandWriteStdin, CommandTerminate:
		return true
	}
	return false
}

func IsSharedTerminal(name string) bool {
	switch name {
	case SharedTerminalCreate, SharedTerminalObserveScreen, SharedTerminalSendInput:
		return true
	}
	return false
}
