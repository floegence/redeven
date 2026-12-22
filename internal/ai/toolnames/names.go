// Package toolnames owns Redi callable spelling, not provider-owned tools or
// browser JavaScript methods. Historical names are used only by migration and
// read-only presentation; they never install dispatch aliases.
package toolnames

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
)

//go:embed migration.json
var migrationJSON []byte

//go:embed command_migration.json
var commandMigrationJSON []byte

// Freeze each migration at the names used by its target schema. Only display
// lookups fold the earlier spellings into the current vocabulary.
var historical = decodeNames(migrationJSON)
var commandMigration = decodeNames(commandMigrationJSON)

func decodeNames(data []byte) map[string]string {
	var m map[string]string
	if err := json.Unmarshal(data, &m); err != nil {
		panic(err)
	}
	return m
}

var pattern = regexp.MustCompile(`^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$`)

func Validate(name string) error {
	if len(name) > 64 || !pattern.MatchString(name) {
		return fmt.Errorf("invalid callable tool name %q: use lowercase snake_case, at most 64 characters", name)
	}
	return nil
}

// Historical returns the current presentation/configuration name for one exact
// released spelling. It never rewrites text, parameters, signatures or IDs.
func Historical(name string) string {
	return MigrateCommandName(previousName(name))
}

func previousName(name string) string {
	if n, ok := historical[name]; ok {
		return n
	}
	return name
}

func IsFirstParty(name string) bool {
	if IsCommand(name) || IsSharedTerminal(name) {
		return true
	}
	switch name {
	case "docs_find", "docs_read", "docs_create", "sheets_create", "docs_propose":
		return true
	case "extension_query", "extension_change", "parent_file_copy":
		return true
	case "project_route", "environment_projects", "project_inspect", "project_resources", "project_manage", "project_assign", "project_automation_create", "project_prepare_delivery", "project_ask":
		return true
	case "worker_agent_delegate", "worker_agent_manage", "worker_agent_report", "worker_start", "worker_continue", "worker_control", "worker_result", "work_lookup", "capability_lookup", "role_delegate":
		return true
	case "app_author_read_guide", "content_read", "tool_output_search", "web_fetch", "automation_read_schema", "automation_read_definition", "automation_save_definition", "automation_edit_definition", "automation_read_context", "automation_contribute", "automation_submit_result":
		return true
	}
	if _, retired := commandMigration[name]; retired {
		return false
	}
	for _, n := range historical {
		if n == name {
			return true
		}
	}
	return false
}

// MCP preserves the exact released capability identity while giving its callable
// a provider-portable spelling. It never aliases dispatch to a different server.
func MCP(releasedName string) string {
	digest := sha256.Sum256([]byte(releasedName))
	return "mcp_" + hex.EncodeToString(digest[:24])
}

var releasedMCPName = regexp.MustCompile(`^mcp_.+_[0-9a-f]{16}$`)

// MigrateFloetermName is limited to the three shared shell spellings in schema 25.
func MigrateFloetermName(name string) string {
	switch name {
	case "terminal_create_session", "terminal_observe", "terminal_input":
		return previousName(name)
	}
	return name
}

// MigrateAllowlistName preserves the original schema 12 to 13 migration.
// The released MCP callable includes the server identity and tool fingerprint;
// current server configuration is neither needed nor allowed to substitute it.
func MigrateAllowlistName(name string) string {
	if MigrateFloetermName(name) != name {
		return name
	}
	if releasedMCPName.MatchString(name) {
		return MCP(name)
	}
	return previousName(name)
}

// MigrateCommandName is the exact schema 26 to 27 allowlist transformation.
func MigrateCommandName(name string) string {
	if n, ok := commandMigration[name]; ok {
		return n
	}
	return name
}
