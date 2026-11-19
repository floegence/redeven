package main

import (
	"fmt"
	"os/exec"

	"github.com/floegence/redeven/internal/agent"
	"github.com/floegence/redeven/internal/config"
)

const themeHelp = `Usage: redeven theme list
       redeven theme schema
       redeven theme export (--preset ID | --file INPUT) NEW.floe-theme.json
       redeven theme validate FILE
       redeven theme import FILE.floe-theme.json [--request ID]
       redeven theme terminal list | schema
       redeven theme terminal export (--preset ID | --file INPUT) NEW.terminal-theme.json
       redeven theme terminal validate FILE
       redeven theme terminal import FILE.terminal-theme.json [--request ID]

Schema prints the corresponding shell or terminal JSON Schema with supported roles.
Export writes a new independent document; existing files are never replaced.
Import checks the file and returns its absolute path for presentation. Open the
file in Env App and choose Import theme to add it to the current client's library.
With the ID supplied by Design with Flower, import queues one validated document
in the thread scratch directory for the requesting client to install. The CLI
never writes client preferences. Results are JSON on stdout.
`

func (c *cli) themeCmd(args []string) int {
	if len(args) == 0 {
		writeText(c.stderr, themeHelp)
		return 2
	}
	if isHelpToken(args[0]) || (len(args) == 2 && isHelpToken(args[1])) || (len(args) == 3 && args[0] == "terminal" && isHelpToken(args[2])) {
		writeText(c.stdout, themeHelp)
		return 0
	}
	layout, err := config.LocalEnvironmentStateLayout("")
	if err == nil {
		var node, script string
		node, script, err = agent.ThemeCommandRuntime(layout.StateDir)
		if err == nil {
			command := exec.Command(node, append([]string{script}, args...)...)
			command.Stdout, command.Stderr = c.stdout, c.stderr
			err = command.Run()
		}
	}
	if err != nil {
		if exit, ok := err.(*exec.ExitError); ok {
			return exit.ExitCode()
		}
		fmt.Fprintln(c.stderr, err)
		return 1
	}
	return 0
}
