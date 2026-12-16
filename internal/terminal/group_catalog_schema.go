package terminal

import (
	"database/sql"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/google/uuid"
)

const (
	terminalGroupCatalogSchemaKind           = "terminal_group_catalog"
	terminalGroupCatalogCurrentSchemaVersion = 10
)

func terminalGroupCatalogSchemaSpec(home string) sqliteutil.Spec {
	initialize := func(tx *sql.Tx) error {
		return migrateTerminalGroupCatalogToV1(tx, strings.TrimSpace(home))
	}
	return sqliteutil.Spec{
		Kind:           terminalGroupCatalogSchemaKind,
		CurrentVersion: terminalGroupCatalogCurrentSchemaVersion,
		Pragmas:        []string{`PRAGMA journal_mode=WAL;`, `PRAGMA busy_timeout=3000;`},
		Initialize: func(tx *sql.Tx) error {
			if err := initialize(tx); err != nil {
				return err
			}
			if err := migrateTerminalGroupsLauncher(tx); err != nil {
				return err
			}
			if err := migrateAgentLabels(tx); err != nil {
				return err
			}
			if err := migrateOpenCodeLauncher(tx); err != nil {
				return err
			}
			if err := migrateAgentPreview(tx); err != nil {
				return err
			}
			if err := migrateLauncherGroupNames(tx); err != nil {
				return err
			}
			if err := migrateClaudeNaming(tx); err != nil {
				return err
			}
			if err := migrateGroupShells(tx); err != nil {
				return err
			}
			if err := restrictClaudeNamingToClaudeGroups(tx); err != nil {
				return err
			}
			return migrateProjectTerminalGroups(tx)
		},
		Migrations: []sqliteutil.Migration{
			{FromVersion: 0, ToVersion: 1, Apply: initialize},
			{FromVersion: 1, ToVersion: 2, Apply: migrateTerminalGroupsLauncher},
			{FromVersion: 2, ToVersion: 3, Apply: migrateAgentLabels},
			{FromVersion: 3, ToVersion: 4, Apply: migrateOpenCodeLauncher},
			{FromVersion: 4, ToVersion: 5, Apply: migrateAgentPreview},
			{FromVersion: 5, ToVersion: 6, Apply: migrateLauncherGroupNames},
			{FromVersion: 6, ToVersion: 7, Apply: migrateClaudeNaming},
			{FromVersion: 7, ToVersion: 8, Apply: migrateGroupShells},
			{FromVersion: 8, ToVersion: 9, Apply: restrictClaudeNamingToClaudeGroups},
			{FromVersion: 9, ToVersion: 10, Apply: migrateProjectTerminalGroups},
		},
		Verify: func(tx *sql.Tx) error {
			return verifyTerminalGroupCatalogSchema(tx, terminalGroupCatalogCurrentSchemaVersion)
		},
	}
}

func migrateProjectTerminalGroups(tx *sql.Tx) error {
	if err := verifyTerminalGroupCatalogSchema(tx, 9); err != nil {
		return err
	}
	_, err := tx.Exec(`ALTER TABLE terminal_groups ADD COLUMN project_id TEXT NOT NULL DEFAULT '';
DROP INDEX terminal_groups_launcher_name_idx;
DROP INDEX terminal_groups_legacy_name_idx;
DROP INDEX terminal_groups_scoped_alias_idx;
DROP INDEX terminal_groups_sort_order_idx;
CREATE UNIQUE INDEX terminal_groups_launcher_name_idx ON terminal_groups(project_id,lower(name),CASE WHEN lower(name)='default' THEN '' ELSE launcher END,CASE WHEN lower(name)='default' THEN '' ELSE shell END);
CREATE UNIQUE INDEX terminal_groups_legacy_name_idx ON terminal_groups(project_id,lower(coalesce(nullif(legacy_name,''),name)));
CREATE UNIQUE INDEX terminal_groups_scoped_alias_idx ON terminal_groups(project_id,launcher,lower(coalesce(nullif(scoped_alias,''),name)));
CREATE UNIQUE INDEX terminal_groups_sort_order_idx ON terminal_groups(project_id,sort_order);`)
	return err
}

func migrateTerminalGroupCatalogToV1(tx *sql.Tx, home string) error {
	if _, err := tx.Exec(`
CREATE TABLE terminal_group_catalog (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 0)
);
CREATE TABLE terminal_groups (
  group_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  default_working_dir TEXT NOT NULL,
  sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
  created_at_unix_ms INTEGER NOT NULL,
  updated_at_unix_ms INTEGER NOT NULL
);
CREATE UNIQUE INDEX terminal_groups_name_nocase_idx ON terminal_groups(lower(name));
CREATE UNIQUE INDEX terminal_groups_sort_order_idx ON terminal_groups(sort_order);
INSERT INTO terminal_group_catalog(singleton_id, revision) VALUES (1, 1);
`); err != nil {
		return err
	}
	now := time.Now().UnixMilli()
	if _, err := tx.Exec(
		`INSERT INTO terminal_groups(group_id, name, default_working_dir, sort_order, created_at_unix_ms, updated_at_unix_ms) VALUES (?, 'Default', ?, 0, ?, ?)`,
		DefaultTerminalGroupID,
		home,
		now,
		now,
	); err != nil {
		return err
	}
	return nil
}

func migrateTerminalGroupsLauncher(tx *sql.Tx) error {
	_, err := tx.Exec(`ALTER TABLE terminal_groups ADD COLUMN launcher TEXT NOT NULL DEFAULT '' CHECK (launcher IN ('','pi','codex','claude'))`)
	return err
}

func migrateAgentLabels(tx *sql.Tx) error {
	_, err := tx.Exec(`ALTER TABLE terminal_groups ADD COLUMN agent_labels INTEGER NOT NULL DEFAULT 0 CHECK (agent_labels IN (0,1))`)
	return err
}

func migrateClaudeNaming(tx *sql.Tx) error {
	if err := verifyTerminalGroupCatalogSchema(tx, 6); err != nil {
		return err
	}
	_, err := tx.Exec(`ALTER TABLE terminal_groups ADD COLUMN claude_naming INTEGER NOT NULL DEFAULT 0 CHECK (claude_naming IN (0,1) AND (claude_naming = 0 OR (agent_labels = 1 AND launcher IN ('','claude'))))`)
	return err
}

func migrateGroupShells(tx *sql.Tx) error {
	if err := verifyTerminalGroupCatalogSchema(tx, 7); err != nil {
		return err
	}
	_, err := tx.Exec(`ALTER TABLE terminal_groups ADD COLUMN shell TEXT NOT NULL DEFAULT '' CHECK (shell='' OR launcher='');
ALTER TABLE terminal_groups ADD COLUMN scoped_alias TEXT NOT NULL DEFAULT '';
DROP INDEX terminal_groups_launcher_name_idx;
CREATE UNIQUE INDEX terminal_groups_launcher_name_idx ON terminal_groups(lower(name), CASE WHEN lower(name)='default' THEN '' ELSE launcher END, CASE WHEN lower(name)='default' THEN '' ELSE shell END);
CREATE UNIQUE INDEX terminal_groups_scoped_alias_idx ON terminal_groups(launcher,lower(coalesce(nullif(scoped_alias,''),name)));`)
	return err
}

func migrateOpenCodeLauncher(tx *sql.Tx) error {
	if err := verifyTerminalGroupCatalogSchema(tx, 3); err != nil {
		return err
	}
	_, err := tx.Exec(`
ALTER TABLE terminal_groups ADD COLUMN new_launcher TEXT NOT NULL DEFAULT '' CHECK (new_launcher IN ('','pi','codex','claude','opencode'));
UPDATE terminal_groups SET new_launcher = launcher;
ALTER TABLE terminal_groups DROP COLUMN launcher;
ALTER TABLE terminal_groups RENAME COLUMN new_launcher TO launcher;
`)
	return err
}

func restrictClaudeNamingToClaudeGroups(tx *sql.Tx) error {
	if err := verifyTerminalGroupCatalogSchema(tx, 8); err != nil {
		return err
	}
	_, err := tx.Exec(`ALTER TABLE terminal_groups ADD COLUMN new_claude_naming INTEGER NOT NULL DEFAULT 0 CHECK (new_claude_naming IN (0,1) AND (new_claude_naming = 0 OR (agent_labels = 1 AND launcher = 'claude')));
UPDATE terminal_groups SET new_claude_naming=1 WHERE launcher='claude' AND claude_naming=1;
ALTER TABLE terminal_groups DROP COLUMN claude_naming;
ALTER TABLE terminal_groups RENAME COLUMN new_claude_naming TO claude_naming;`)
	return err
}

func verifyTerminalGroupCatalogSchema(tx *sql.Tx, version int) error {
	tables, err := sqliteutil.ListUserTablesTx(tx)
	if err != nil {
		return err
	}
	if !slices.Equal(tables, []string{"terminal_group_catalog", "terminal_groups"}) {
		return fmt.Errorf("terminal group catalog table set mismatch: got %v", tables)
	}
	expectedColumns := map[string][]string{
		"terminal_group_catalog": {"singleton_id", "revision"},
		"terminal_groups":        {"group_id", "name", "default_working_dir", "sort_order", "created_at_unix_ms", "updated_at_unix_ms"},
	}
	if version == 3 {
		expectedColumns["terminal_groups"] = append(expectedColumns["terminal_groups"], "launcher", "agent_labels")
	} else {
		expectedColumns["terminal_groups"] = append(expectedColumns["terminal_groups"], "agent_labels", "launcher")
	}
	if version >= 5 {
		expectedColumns["terminal_groups"] = append(expectedColumns["terminal_groups"], "agent_preview")
		var invalid int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM terminal_groups WHERE agent_preview != 0 AND (launcher != 'pi' OR agent_labels != 1 OR agent_preview != 1)`).Scan(&invalid); err != nil {
			return err
		}
		if invalid != 0 {
			return fmt.Errorf("invalid terminal group preview permission")
		}
	}
	if version >= 6 {
		expectedColumns["terminal_groups"] = append(expectedColumns["terminal_groups"], "legacy_name")
	}
	if version == 7 || version == 8 {
		expectedColumns["terminal_groups"] = append(expectedColumns["terminal_groups"], "claude_naming")
	}
	if version >= 8 {
		expectedColumns["terminal_groups"] = append(expectedColumns["terminal_groups"], "shell", "scoped_alias")
	}
	if version >= 9 {
		expectedColumns["terminal_groups"] = append(expectedColumns["terminal_groups"], "claude_naming")
	}
	if version >= 10 {
		expectedColumns["terminal_groups"] = append(expectedColumns["terminal_groups"], "project_id")
	}
	for tableName, expected := range expectedColumns {
		columns, columnErr := sqliteutil.TableColumnNamesTx(tx, tableName)
		if columnErr != nil {
			return columnErr
		}
		if !slices.Equal(columns, expected) {
			return fmt.Errorf("terminal group catalog %s column mismatch: got %v, want %v", tableName, columns, expected)
		}
	}
	indexes, err := sqliteutil.ListUserIndexesTx(tx)
	if err != nil {
		return err
	}
	expectedIndexes := []string{"terminal_groups_name_nocase_idx", "terminal_groups_sort_order_idx"}
	if version >= 6 {
		expectedIndexes = []string{"terminal_groups_launcher_name_idx", "terminal_groups_legacy_name_idx", "terminal_groups_sort_order_idx"}
	}
	if version >= 8 {
		expectedIndexes = []string{"terminal_groups_launcher_name_idx", "terminal_groups_legacy_name_idx", "terminal_groups_scoped_alias_idx", "terminal_groups_sort_order_idx"}
	}
	if version >= 10 {
		expectedIndexes = []string{"terminal_groups_launcher_name_idx", "terminal_groups_legacy_name_idx", "terminal_groups_scoped_alias_idx", "terminal_groups_sort_order_idx"}
	}
	if !slices.Equal(indexes, expectedIndexes) {
		return fmt.Errorf("terminal group catalog index mismatch: got %v", indexes)
	}
	var catalogRows int
	var revision uint64
	if err := tx.QueryRow(`SELECT COUNT(*), COALESCE(MAX(revision), 0) FROM terminal_group_catalog WHERE singleton_id = 1`).Scan(&catalogRows, &revision); err != nil {
		return err
	}
	if catalogRows != 1 || revision < 1 {
		return fmt.Errorf("terminal group catalog singleton invariant is invalid")
	}
	projectColumn := "''"
	if version >= 10 {
		projectColumn = "project_id"
	}
	rows, err := tx.Query(`SELECT group_id, name, default_working_dir, sort_order, created_at_unix_ms, updated_at_unix_ms, launcher, agent_labels, ` + projectColumn + ` FROM terminal_groups`)
	if err != nil {
		return err
	}
	defer rows.Close()
	groupCount := 0
	defaultCount := 0
	for rows.Next() {
		var groupID, name, defaultWorkingDir, launcher, projectID string
		var sortOrder, labels int
		var createdAtMs, updatedAtMs int64
		if err := rows.Scan(&groupID, &name, &defaultWorkingDir, &sortOrder, &createdAtMs, &updatedAtMs, &launcher, &labels, &projectID); err != nil {
			return err
		}
		groupCount++
		if groupID != strings.TrimSpace(groupID) || groupID == "" ||
			name != strings.TrimSpace(name) || name == "" || utf8.RuneCountInString(name) > 64 ||
			defaultWorkingDir != strings.TrimSpace(defaultWorkingDir) || !filepath.IsAbs(defaultWorkingDir) ||
			sortOrder < 0 || createdAtMs <= 0 || updatedAtMs <= 0 || !validGroupLauncher(launcher) || (version == 3 && launcher == "opencode") ||
			(labels != 0 && (labels != 1 || !supportsGroupAgentLabels(launcher) || (version < 5 && (launcher == "opencode" || launcher == "")))) {
			return fmt.Errorf("terminal group %q data invariant is invalid", groupID)
		}
		if projectID != "" && uuid.Validate(projectID) != nil {
			return fmt.Errorf("terminal group %q has an invalid project scope", groupID)
		}
		if groupID == DefaultTerminalGroupID {
			defaultCount++
			if name != "Default" || sortOrder != 0 {
				return fmt.Errorf("default terminal group invariant is invalid")
			}
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if groupCount < 1 || defaultCount != 1 {
		return fmt.Errorf("terminal group catalog requires exactly one Default group")
	}
	if version >= 6 {
		groups, err := readTerminalGroupsTx(tx, version)
		if err != nil {
			return err
		}
		legacyNames := make(map[[2]string]bool)
		scopedNames := make(map[[4]string]bool)
		compatNames := make(map[[3]string]bool)
		for _, group := range groups {
			if group.ClaudeNaming && (!group.AgentLabels || (group.Launcher != "claude" && (version >= 9 || group.Launcher != ""))) {
				return fmt.Errorf("invalid Claude naming setting for terminal group %q", group.ID)
			}
			legacy := group.clientName(false)
			legacyKey := [2]string{group.ProjectID, legacyGroupNameKey(legacy)}
			scopedKey := [4]string{group.ProjectID, group.Launcher, group.Shell, groupNameKey(group.Name)}
			compat := group.forClient(true, false).Name
			compatKey := [3]string{group.ProjectID, group.Launcher, groupNameKey(compat)}
			if valid, err := validateTerminalGroupName(compat); err != nil || valid != compat || compatNames[compatKey] || (group.Shell != "" && (group.Launcher != "" || !validShellName(group.Shell))) {
				return fmt.Errorf("invalid terminal group shell or compatibility name for %q", group.ID)
			}
			compatNames[compatKey] = true
			if validated, err := validateTerminalGroupName(legacy); err != nil || validated != legacy || legacyNames[legacyKey] || scopedNames[scopedKey] || (!group.IsDefault && (strings.EqualFold(group.Name, "Default") || strings.EqualFold(legacy, "Default"))) || (group.IsDefault && group.legacyName != "") {
				return fmt.Errorf("invalid terminal group names for %q", group.ID)
			}
			legacyNames[legacyKey] = true
			scopedNames[scopedKey] = true
		}
	}
	return nil
}

func migrateLauncherGroupNames(tx *sql.Tx) error {
	if err := verifyTerminalGroupCatalogSchema(tx, 5); err != nil {
		return err
	}
	_, err := tx.Exec(`ALTER TABLE terminal_groups ADD COLUMN legacy_name TEXT NOT NULL DEFAULT '';
DROP INDEX terminal_groups_name_nocase_idx;
CREATE UNIQUE INDEX terminal_groups_launcher_name_idx ON terminal_groups(lower(name), CASE WHEN lower(name)='default' THEN '' ELSE launcher END);
CREATE UNIQUE INDEX terminal_groups_legacy_name_idx ON terminal_groups(lower(coalesce(nullif(legacy_name,''),name)));`)
	if err != nil {
		return err
	}
	rows, err := tx.Query(`SELECT group_id, name FROM terminal_groups ORDER BY sort_order`)
	if err != nil {
		return err
	}
	defer rows.Close()
	used := make(map[string]bool)
	var collisions []Group
	for rows.Next() {
		var group Group
		if err := rows.Scan(&group.ID, &group.Name); err != nil {
			return err
		}
		key := legacyGroupNameKey(group.Name)
		if used[key] {
			collisions = append(collisions, group)
		}
		used[key] = true
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, group := range collisions {
		alias := availableLegacyName(group.Name, used)
		if _, err := tx.Exec(`UPDATE terminal_groups SET legacy_name=? WHERE group_id=?`, alias, group.ID); err != nil {
			return err
		}
		used[legacyGroupNameKey(alias)] = true
	}
	return nil
}

func migrateAgentPreview(tx *sql.Tx) error {
	if err := verifyTerminalGroupCatalogSchema(tx, 4); err != nil {
		return err
	}
	_, err := tx.Exec(`ALTER TABLE terminal_groups ADD COLUMN agent_preview INTEGER NOT NULL DEFAULT 0 CHECK (agent_preview IN (0,1));
UPDATE terminal_groups SET agent_preview = 1 WHERE launcher = 'pi' AND agent_labels = 1;
UPDATE terminal_groups SET agent_labels = 1 WHERE launcher = ''`)
	return err
}
