package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"

	"github.com/floegence/redeven/internal/config"
)

const modelsHelp = `Usage: redeven models <schema|validate|export|diff|apply> [flags]

  --file PATH         Model file, or - for standard input (default)
  --state-root PATH   Target local Runtime state root (diff, apply, export)
  --provider ID       Export only this provider
  --mode MODE         add (default), replace, or restore
  --revision HASH     Expected configuration revision from diff; required for apply

Schema and validate work offline. Other operations use the selected running Runtime's owner socket.
Export writes secret-free JSON to stdout. Bind credentials separately in Flower settings.
`

func (c *cli) modelsCmd(args []string) int {
	if len(args) == 0 || isHelpToken(args[0]) {
		writeText(c.stdout, modelsHelp)
		return 0
	}
	action := args[0]
	flags := newCLIFlagSet("models " + action)
	root := flags.String("state-root", "", "target state root")
	path := flags.String("file", "-", "model file")
	mode := flags.String("mode", "add", "apply mode")
	provider := flags.String("provider", "", "single provider")
	revision := flags.String("revision", "", "preview revision")
	if len(args) > 1 && isHelpToken(args[1]) {
		writeText(c.stdout, modelsHelp)
		return 0
	}
	if err := parseCommandFlags(flags, args[1:]); err != nil || flags.NArg() != 0 {
		writeText(c.stderr, modelsHelp)
		return 2
	}
	output := json.NewEncoder(c.stdout)
	output.SetIndent("", "  ")
	fail := func(err error) int { fmt.Fprintln(c.stderr, err); return 1 }
	if action == "schema" {
		schema, err := config.ModelFileSchema()
		if err != nil {
			return fail(err)
		}
		if err := output.Encode(schema); err != nil {
			return fail(err)
		}
		return 0
	}
	if action != "validate" && action != "diff" && action != "apply" && action != "export" || action == "apply" && *revision == "" || *provider != "" && action != "export" {
		writeText(c.stderr, modelsHelp)
		return 2
	}
	command := struct {
		Action   string `json:"action"`
		Provider string `json:"provider,omitempty"`
		config.ModelChange
	}{Action: action, Provider: *provider, ModelChange: config.ModelChange{Mode: *mode, Revision: *revision}}
	if action != "export" && (*mode != "restore" || action == "validate") {
		var reader io.Reader = c.stdin
		if *path != "-" {
			file, err := os.Open(*path)
			if err != nil {
				return fail(err)
			}
			defer file.Close()
			reader = file
		}
		raw, err := io.ReadAll(io.LimitReader(reader, config.ModelFileLimit+1))
		if err != nil {
			return fail(err)
		}
		if _, err := config.DecodeModelFile(raw); err != nil {
			return fail(err)
		}
		command.File = raw
	}
	if action == "validate" {
		fmt.Fprintln(c.stdout, "Valid Flower model profile.")
		return 0
	}
	layout, err := resolveBootstrapTargetLayout(*root)
	if err != nil {
		return c.printRunStateLayoutGuidance(err)
	}
	var result json.RawMessage
	if err := ownerRuntimeRequest(context.Background(), layout.RuntimeControlSocketPath, http.MethodPost, "/v2/runtime/model-profile", command, &result); err != nil {
		return fail(err)
	}
	if err := output.Encode(result); err != nil {
		return fail(err)
	}
	return 0
}
