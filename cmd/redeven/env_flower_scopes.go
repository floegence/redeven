package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"path/filepath"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/lockfile"

	"github.com/floegence/redeven/internal/storagecontract"
)

const flowerScopeInventoryHelp = `Usage: redeven env flower-scopes --state-root PATH
Inspect a stopped Runtime's Flower settings partitions before planning a migration.
Returns the Runtime ID, original endpoint/namespace pairs and counts in JSON.
Root candidates include dedicated conversations filtered from the ordinary sidebar.
`

func (c *cli) envFlowerScopesCmd(args []string) int {
	flags := newCLIFlagSet("env flower-scopes")
	root := flags.String("state-root", "", "Path to the existing Runtime state root")
	if err := parseCommandFlags(flags, args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			writeText(c.stdout, flowerScopeInventoryHelp)
			return 0
		}
		writeText(c.stderr, flowerScopeInventoryHelp)
		return 2
	}
	if *root == "" || flags.NArg() != 0 {
		writeText(c.stderr, flowerScopeInventoryHelp)
		return 2
	}
	layout, err := config.LocalEnvironmentStateLayout(*root)
	if err != nil {
		return c.printRunStateLayoutGuidance(err)
	}
	lock, err := lockfile.Acquire(layout.LockPath)
	if err != nil {
		fmt.Fprintln(c.stderr, "Cannot inspect the selected Runtime. Stop it before inspecting Flower scopes:", err)
		return 1
	}
	defer lock.Release()
	cfg, err := config.Load(layout.ConfigPath)
	if err != nil || cfg.LocalEnvironmentPublicID == "" {
		writeText(c.stderr, "The selected Runtime has no readable persistent identity.")
		return 1
	}
	path := filepath.Join(storagecontract.LocationPath(layout.StateDir, "flower"), "threads.sqlite")
	rows, err := threadstore.InspectScopeInventory(context.Background(), path)
	if err != nil {
		fmt.Fprintln(c.stderr, err)
		return 1
	}
	if err := json.NewEncoder(c.stdout).Encode(struct {
		RuntimeID string                          `json:"runtime_public_id"`
		Scopes    []threadstore.ScopeInventoryRow `json:"scopes"`
	}{cfg.LocalEnvironmentPublicID, rows}); err != nil {
		fmt.Fprintln(c.stderr, err)
		return 1
	}
	return 0
}
