package ai

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
)

// Keep interactive startup messages, prompts and logout hooks off the CLI's
// protocol pipes. Restore the pipes only for the actual command. The first
// shell also lets the SDK use the identical invocation via its spawn hook.
const workerStreams = `exec "$@" 3<&0 4>&1 </dev/null >/dev/null`

// Start outside the checkout. After the user's shell has initialized and
// changed directory, recheck both the directory and any PATH executable it
// could dispatch. Functions and aliases can exist without a disk executable.
func workerDirectoryCheck() string {
	stat, realpath := `/usr/bin/stat -c "%d:%i" .`, "/usr/bin/realpath"
	if runtime.GOOS == "darwin" {
		stat, realpath = `/usr/bin/stat -f "%d:%i" .`, "/bin/realpath"
	}
	return `[ "$(pwd -P)" = "$1" ] || exit 125
[ -z "$2" ] || [ "$(` + stat + `)" = "$2" ] || exit 125
path=$(command -v "$4") || exit 0
case "$path" in /*) ;; *) exit 125;; esac
resolved=$(` + realpath + ` "$path") || exit 125
for file in "$path" "$resolved"; do
 case "$file" in "$1"/*) exit 125;; esac
 if [ -n "$3" ]; then case "$file" in "$3"/*) exit 125;; esac; fi
done`
}

// Use exec for plain binaries to retain their exit signal and PID. Keep
// the command word a literal from the fixed adapter registry so
// the shell can expand aliases. Paths, models and CLI options are positional
// arguments, never shell source. Assignments travel exclusively over stdin.
func (cli workerAgentCLI) invocation(dir, identity, source string) []string {
	name := cli.command()
	check := "/bin/sh -c '" + workerDirectoryCheck() + "' worker-check "
	code := `set +m
\cd -P -- "$1" || exit 125
` + check + `"$1" "$2" "$3" "$4" || exit 125
shift 3
resolved=$(command -v "$1") || exit 127
case "$resolved" in /*) exec "$@" <&3 >&4 3<&- 4>&-;; esac
shift
` + name + ` "$@" <&3 >&4 3<&- 4>&-`
	args := []string{"-c", workerStreams, "worker-streams", cli.shell, "-ic", code, "worker"}
	if filepath.Base(cli.shell) == "fish" {
		code = `status job-control none
builtin cd -- "$argv[1]"; or exit 125
` + check + `$argv[1..4]; or exit 125
type -q "$argv[4]"; or exit 127
if test (type -t "$argv[4]") = file
 exec $argv[4..] <&3 >&4 3<&- 4>&-
end
` + name + ` $argv[5..] <&3 >&4 3<&- 4>&-`
		args = []string{"-c", workerStreams, "worker-streams", cli.shell, "-ic", code}
	}
	return append(args, dir, identity, source, name)
}

func (cli workerAgentCLI) process(ctx context.Context, args []string, dir, identity, source string) *exec.Cmd {
	argv := append(cli.invocation(dir, identity, source), args...)
	return workerCommandProcess(ctx, "/bin/sh", argv, "/", workerAgentEnvironment(os.Environ(), source))
}
