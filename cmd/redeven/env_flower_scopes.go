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
	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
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

const flowerHistoryAccessHelp = `Usage: redeven env flower-history-access --state-root PATH [--grant BINDING_ID --generation N [--workspace] | --revoke]
Shows the current Cloud binding and the audience for ordinary local Flower history.
Stop the Runtime before changing access. Granting permits read-authorized members
of that binding to read existing and future ordinary local root conversations.
With --workspace, members with read, write and execute permissions may also
create and continue ordinary workspace conversations with their own authority.
A read-only grant replaces an existing workspace grant; --revoke removes both.
`

func (c *cli) envFlowerHistoryAccessCmd(args []string) int {
	flags := newCLIFlagSet("env flower-history-access")
	root := flags.String("state-root", "", "Existing Runtime state root")
	grant := flags.String("grant", "", "Exact Cloud binding public ID")
	generation := flags.Int64("generation", 0, "Exact Cloud binding generation")
	revoke := flags.Bool("revoke", false, "Remove history access")
	workspace := flags.Bool("workspace", false, "Share ordinary conversations for collaboration")
	if err := parseCommandFlags(flags, args); errors.Is(err, flag.ErrHelp) {
		writeText(c.stdout, flowerHistoryAccessHelp)
		return 0
	} else if err != nil || *root == "" || flags.NArg() != 0 || (*grant != "") != (*generation > 0) || *generation < 0 || (*revoke && *grant != "") || *workspace && *grant == "" {
		writeText(c.stderr, flowerHistoryAccessHelp)
		return 2
	}
	layout, err := config.LocalEnvironmentStateLayout(*root)
	if err != nil {
		return c.printRunStateLayoutGuidance(err)
	}
	var cfg *config.Config
	if *grant == "" && !*revoke {
		cfg, err = config.Load(layout.ConfigPath)
	} else {
		lock, lockErr := lockfile.Acquire(layout.LockPath)
		if lockErr != nil {
			fmt.Fprintln(c.stderr, "Stop the selected Runtime before changing access:", lockErr)
			return 1
		}
		defer lock.Release()
		cfg, err = config.Update(layout.ConfigPath, func(current *config.Config) error {
			if *revoke {
				current.FlowerHistoryAudience = nil
				current.FlowerWorkspaceAudience = nil
				return nil
			}
			if *workspace {
				return current.SetFlowerWorkspaceAudience(*grant, *generation)
			}
			return current.SetFlowerHistoryAudience(*grant, *generation)
		})
	}
	if err != nil {
		fmt.Fprintln(c.stderr, err)
		return 1
	}
	var candidate *rc.BindingFence
	if cfg.ValidateRemoteBinding() == nil {
		candidate = &cfg.CloudAssociation.Binding.BindingFence
	}
	err = json.NewEncoder(c.stdout).Encode(struct {
		RuntimeID string           `json:"runtime_public_id"`
		Binding   *rc.BindingFence `json:"current_binding"`
		Audience  *rc.BindingFence `json:"flower_history_audience"`
		Workspace *rc.BindingFence `json:"flower_workspace_audience"`
	}{cfg.LocalEnvironmentPublicID, candidate, cfg.FlowerHistoryAudience, cfg.FlowerWorkspaceAudience})
	if err != nil {
		fmt.Fprintln(c.stderr, err)
		return 1
	}
	return 0
}
