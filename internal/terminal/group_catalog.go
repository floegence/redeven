package terminal

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"golang.org/x/text/cases"
	"golang.org/x/text/language"
)

const DefaultTerminalGroupID = "default"

var (
	ErrTerminalGroupNotFound      = errors.New("terminal group not found")
	ErrTerminalGroupNameConflict  = errors.New("terminal group name already exists")
	ErrDefaultTerminalGroupLocked = errors.New("default terminal group is protected")
)

type Group struct {
	legacyName        string
	scopedAlias       string
	Shell             string `json:"shell,omitempty"`
	Launcher          string `json:"launcher,omitempty"`
	AgentLabels       bool   `json:"agent_labels,omitempty"`
	AgentPreview      bool   `json:"agent_preview,omitempty"`
	ClaudeNaming      bool   `json:"claude_naming,omitempty"`
	ID                string `json:"id"`
	ProjectID         string `json:"project_id,omitempty"`
	Name              string `json:"name"`
	DefaultWorkingDir string `json:"default_working_dir"`
	SortOrder         int    `json:"sort_order"`
	CreatedAtMs       int64  `json:"created_at_ms"`
	UpdatedAtMs       int64  `json:"updated_at_ms"`
	IsDefault         bool   `json:"is_default"`
}

func (group Group) clientName(scoped bool) string {
	if !scoped && group.legacyName != "" {
		return group.legacyName
	}
	return group.Name
}

func (group Group) forClient(scoped, choices bool) Group {
	group.Name = group.clientName(scoped)
	if !choices {
		if scoped && group.scopedAlias != "" {
			group.Name = group.scopedAlias
		}
		group.Shell = ""
	}
	return group
}

type GroupCatalogSnapshot struct {
	ProjectID string  `json:"project_id,omitempty"`
	Revision  uint64  `json:"revision"`
	Groups    []Group `json:"groups"`
}

type groupCatalog struct {
	mu       sync.Mutex
	db       *sql.DB
	revision uint64
	groups   map[string]Group
}

func newMemoryGroupCatalog(home string) *groupCatalog {
	now := time.Now().UnixMilli()
	group := Group{
		ID:                DefaultTerminalGroupID,
		Name:              "Default",
		DefaultWorkingDir: strings.TrimSpace(home),
		SortOrder:         0,
		CreatedAtMs:       now,
		UpdatedAtMs:       now,
		IsDefault:         true,
		AgentLabels:       true,
	}
	return &groupCatalog{revision: 1, groups: map[string]Group{group.ID: group}}
}

func openPersistentGroupCatalog(path string, home string) (*groupCatalog, error) {
	db, err := sqliteutil.Open(path, terminalGroupCatalogSchemaSpec(home))
	if err != nil {
		return nil, err
	}
	catalog := &groupCatalog{db: db, groups: make(map[string]Group)}
	if err := catalog.load(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return catalog, nil
}

func (c *groupCatalog) load() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	tx, err := c.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var revision uint64
	if err := tx.QueryRow(`SELECT revision FROM terminal_group_catalog WHERE singleton_id = 1`).Scan(&revision); err != nil {
		return fmt.Errorf("read terminal group catalog revision: %w", err)
	}
	groups, err := readTerminalGroupsTx(tx, terminalGroupCatalogCurrentSchemaVersion)
	if err != nil {
		return err
	}
	defaultGroup, ok := groups[DefaultTerminalGroupID]
	if !ok || defaultGroup.Name != "Default" || defaultGroup.SortOrder != 0 {
		return errors.New("default terminal group invariant is invalid")
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	c.revision = revision
	c.groups = groups
	return nil
}

func readTerminalGroupsTx(tx *sql.Tx, version int) (map[string]Group, error) {
	namingColumn := "0"
	if version >= 7 {
		namingColumn = "claude_naming"
	}
	shellColumns := "'', ''"
	if version >= 8 {
		shellColumns = "shell, scoped_alias"
	}
	projectColumn := "''"
	if version >= 10 {
		projectColumn = "project_id"
	}
	rows, err := tx.Query(`SELECT group_id, name, default_working_dir, sort_order, created_at_unix_ms, updated_at_unix_ms, launcher, agent_labels, agent_preview, legacy_name, ` + namingColumn + `, ` + shellColumns + `, ` + projectColumn + ` FROM terminal_groups ORDER BY sort_order, lower(name), group_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	groups := make(map[string]Group)
	for rows.Next() {
		var group Group
		if err := rows.Scan(&group.ID, &group.Name, &group.DefaultWorkingDir, &group.SortOrder, &group.CreatedAtMs, &group.UpdatedAtMs, &group.Launcher, &group.AgentLabels, &group.AgentPreview, &group.legacyName, &group.ClaudeNaming, &group.Shell, &group.scopedAlias, &group.ProjectID); err != nil {
			return nil, err
		}
		group.IsDefault = group.ID == DefaultTerminalGroupID
		groups[group.ID] = group
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return groups, nil
}

func validateTerminalGroupName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", errors.New("group name is required")
	}
	if utf8.RuneCountInString(name) > 64 {
		return "", errors.New("group name must be at most 64 characters")
	}
	return name, nil
}

func newTerminalGroupID() (string, error) {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return "group_" + hex.EncodeToString(raw), nil
}

func (c *groupCatalog) Snapshot() GroupCatalogSnapshot {
	if c == nil {
		return GroupCatalogSnapshot{}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	groups := make([]Group, 0, len(c.groups))
	for _, group := range c.groups {
		groups = append(groups, group)
	}
	sort.Slice(groups, func(i, j int) bool {
		if groups[i].SortOrder != groups[j].SortOrder {
			return groups[i].SortOrder < groups[j].SortOrder
		}
		return groups[i].ID < groups[j].ID
	})
	return GroupCatalogSnapshot{Revision: c.revision, Groups: groups}
}

func (c *groupCatalog) Group(groupID string) (Group, bool) {
	if c == nil {
		return Group{}, false
	}
	c.mu.Lock()
	group, ok := c.groups[strings.TrimSpace(groupID)]
	c.mu.Unlock()
	return group, ok
}

func (c *groupCatalog) Create(name string, defaultWorkingDir string) (GroupCatalogSnapshot, Group, error) {
	return c.create(name, defaultWorkingDir, "", false, false, true)
}

func groupNameKey(name string) string {
	return strings.Map(func(char rune) rune {
		minimum := char
		for next := unicode.SimpleFold(char); next != char; next = unicode.SimpleFold(next) {
			minimum = min(minimum, next)
		}
		return minimum
	}, name)
}

func legacyGroupNameKey(name string) string { return cases.Lower(language.Und).String(name) }

func availableLegacyName(name string, used map[string]bool) string {
	return availableGroupName(name, used, legacyGroupNameKey)
}

func availableGroupName(name string, used map[string]bool, key func(string) string) string {
	base := []rune(name)
	alias := name
	for number := 2; used[key(alias)]; number++ {
		suffix := fmt.Sprintf(" %d", number)
		alias = string(base[:min(len(base), 64-len(suffix))]) + suffix
	}
	return alias
}

func (c *groupCatalog) assignNameLocked(group *Group, name string, scoped bool) error {
	if group.IsDefault && name != "Default" {
		return ErrDefaultTerminalGroupLocked
	}
	if !group.IsDefault && strings.EqualFold(name, "Default") {
		return ErrTerminalGroupNameConflict
	}
	used := make(map[string]bool, len(c.groups))
	scopedUsed := make(map[string]bool)
	key := groupNameKey(name)
	for _, existing := range c.groups {
		if group.ID == existing.ID {
			continue
		}
		if existing.ProjectID == group.ProjectID && existing.Launcher == group.Launcher {
			if existing.Shell == group.Shell && groupNameKey(existing.Name) == key {
				return ErrTerminalGroupNameConflict
			}
			scopedUsed[groupNameKey(existing.forClient(true, false).Name)] = true
		}
		if existing.ProjectID == group.ProjectID {
			used[legacyGroupNameKey(existing.clientName(false))] = true
		}
	}
	compat := name
	if group.Name == name && group.scopedAlias != "" {
		compat = group.scopedAlias
	}
	if scopedUsed[groupNameKey(compat)] {
		compat = availableGroupName(name, scopedUsed, groupNameKey)
	}
	group.scopedAlias = ""
	if compat != name {
		group.scopedAlias = compat
	}
	if group.Name == name {
		return nil
	}
	alias := availableLegacyName(name, used)
	if !scoped && alias != name {
		return ErrTerminalGroupNameConflict
	}
	group.Name, group.legacyName = name, ""
	if alias != name {
		group.legacyName = alias
	}
	return nil
}

func (c *groupCatalog) create(name string, defaultWorkingDir string, launcher string, labels, preview, scoped bool, naming ...bool) (GroupCatalogSnapshot, Group, error) {
	return c.createForProject("", name, defaultWorkingDir, launcher, labels, preview, scoped, naming...)
}

func (c *groupCatalog) createForProject(projectID, name string, defaultWorkingDir string, launcher string, labels, preview, scoped bool, naming ...bool) (GroupCatalogSnapshot, Group, error) {
	if c == nil {
		return GroupCatalogSnapshot{}, Group{}, errors.New("terminal group catalog is unavailable")
	}
	name, err := validateTerminalGroupName(name)
	if err != nil {
		return GroupCatalogSnapshot{}, Group{}, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	groupID, err := newTerminalGroupID()
	if err != nil {
		return GroupCatalogSnapshot{}, Group{}, err
	}
	now := time.Now().UnixMilli()
	maxOrder := 0
	for _, existing := range c.groups {
		if existing.SortOrder > maxOrder {
			maxOrder = existing.SortOrder
		}
	}
	launcher, shell := splitGroupChoice(launcher)
	group := Group{ID: groupID, ProjectID: strings.TrimSpace(projectID), DefaultWorkingDir: defaultWorkingDir, Launcher: launcher, Shell: shell, SortOrder: maxOrder + 1, CreatedAtMs: now, UpdatedAtMs: now}
	if err := c.assignNameLocked(&group, name, scoped); err != nil {
		return GroupCatalogSnapshot{}, Group{}, err
	}
	group.AgentLabels = labels && supportsGroupAgentLabels(launcher)
	group.AgentPreview = preview && group.AgentLabels && launcher == "pi"
	group.ClaudeNaming = len(naming) == 1 && naming[0] && group.AgentLabels && launcher == "claude"
	if err := c.mutateLocked(func(tx *sql.Tx, revision uint64) error {
		_, execErr := tx.Exec(`INSERT INTO terminal_groups(group_id, project_id, name, default_working_dir, sort_order, created_at_unix_ms, updated_at_unix_ms, launcher, agent_labels, agent_preview, legacy_name, claude_naming, shell, scoped_alias) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, group.ID, group.ProjectID, group.Name, group.DefaultWorkingDir, group.SortOrder, group.CreatedAtMs, group.UpdatedAtMs, group.Launcher, group.AgentLabels, group.AgentPreview, group.legacyName, group.ClaudeNaming, group.Shell, group.scopedAlias)
		return execErr
	}); err != nil {
		return GroupCatalogSnapshot{}, Group{}, err
	}
	c.groups[group.ID] = group
	return c.snapshotLocked(), group, nil
}

func (c *groupCatalog) Update(groupID string, name *string, defaultWorkingDir *string) (GroupCatalogSnapshot, Group, error) {
	return c.update(groupID, name, defaultWorkingDir, nil, nil, nil, true)
}

func (c *groupCatalog) update(groupID string, name *string, defaultWorkingDir *string, launcher *string, labels, preview *bool, scoped bool, naming ...*bool) (GroupCatalogSnapshot, Group, error) {
	if c == nil {
		return GroupCatalogSnapshot{}, Group{}, errors.New("terminal group catalog is unavailable")
	}
	groupID = strings.TrimSpace(groupID)
	c.mu.Lock()
	defer c.mu.Unlock()
	group, ok := c.groups[groupID]
	if !ok {
		return GroupCatalogSnapshot{}, Group{}, ErrTerminalGroupNotFound
	}
	nextName := group.Name
	if name != nil {
		validated, err := validateTerminalGroupName(*name)
		if err != nil {
			return GroupCatalogSnapshot{}, Group{}, err
		}
		if scoped || validated != group.clientName(false) {
			nextName = validated
		}
	}
	if defaultWorkingDir != nil {
		group.DefaultWorkingDir = strings.TrimSpace(*defaultWorkingDir)
	}
	group.UpdatedAtMs = time.Now().UnixMilli()
	if launcher != nil {
		group.Launcher, group.Shell = splitGroupChoice(*launcher)
	}
	if err := c.assignNameLocked(&group, nextName, scoped); err != nil {
		return GroupCatalogSnapshot{}, Group{}, err
	}
	if labels != nil {
		group.AgentLabels = *labels
	}
	if preview != nil {
		group.AgentPreview = *preview
	}
	group.AgentPreview = group.AgentPreview && group.AgentLabels && group.Launcher == "pi"
	if len(naming) == 1 && naming[0] != nil {
		group.ClaudeNaming = *naming[0]
	}
	group.ClaudeNaming = group.ClaudeNaming && group.AgentLabels && group.Launcher == "claude"
	if !supportsGroupAgentLabels(group.Launcher) {
		group.AgentLabels = false
	}
	if err := c.mutateLocked(func(tx *sql.Tx, revision uint64) error {
		_, execErr := tx.Exec(`UPDATE terminal_groups SET name = ?, default_working_dir = ?, updated_at_unix_ms = ?, launcher = ?, agent_labels = ?, agent_preview = ?, legacy_name = ?, claude_naming = ?, shell = ?, scoped_alias = ? WHERE group_id = ?`, group.Name, group.DefaultWorkingDir, group.UpdatedAtMs, group.Launcher, group.AgentLabels, group.AgentPreview, group.legacyName, group.ClaudeNaming, group.Shell, group.scopedAlias, group.ID)
		return execErr
	}); err != nil {
		return GroupCatalogSnapshot{}, Group{}, err
	}
	c.groups[group.ID] = group
	return c.snapshotLocked(), group, nil
}

func (c *groupCatalog) Reorder(groupID string, beforeGroupID string) (GroupCatalogSnapshot, error) {
	return c.ReorderForProject(groupID, beforeGroupID, "")
}

func (c *groupCatalog) ReorderForProject(groupID string, beforeGroupID string, projectID string) (GroupCatalogSnapshot, error) {
	if c == nil {
		return GroupCatalogSnapshot{}, errors.New("terminal group catalog is unavailable")
	}
	groupID = strings.TrimSpace(groupID)
	beforeGroupID = strings.TrimSpace(beforeGroupID)
	if groupID == "" {
		return GroupCatalogSnapshot{}, errors.New("group_id is required")
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" && (groupID == DefaultTerminalGroupID || beforeGroupID == DefaultTerminalGroupID) {
		return GroupCatalogSnapshot{}, ErrDefaultTerminalGroupLocked
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	group, ok := c.groups[groupID]
	if !ok || group.ProjectID != projectID {
		return GroupCatalogSnapshot{}, ErrTerminalGroupNotFound
	}
	if beforeGroupID != "" {
		before, ok := c.groups[beforeGroupID]
		if !ok || before.ProjectID != projectID {
			return GroupCatalogSnapshot{}, ErrTerminalGroupNotFound
		}
	}
	if beforeGroupID == groupID {
		return c.snapshotLocked(), nil
	}

	orderedGroups := make([]Group, 0, len(c.groups))
	for _, item := range c.groups {
		if item.ProjectID == projectID {
			orderedGroups = append(orderedGroups, item)
		}
	}
	sort.Slice(orderedGroups, func(i, j int) bool {
		if orderedGroups[i].SortOrder != orderedGroups[j].SortOrder {
			return orderedGroups[i].SortOrder < orderedGroups[j].SortOrder
		}
		return orderedGroups[i].ID < orderedGroups[j].ID
	})
	orderedMovableIDs := make([]string, 0, len(orderedGroups)-1)
	for _, group := range orderedGroups {
		if !group.IsDefault {
			orderedMovableIDs = append(orderedMovableIDs, group.ID)
		}
	}
	nextOrder := make([]string, 0, len(orderedMovableIDs))
	for _, candidate := range orderedMovableIDs {
		if candidate != groupID {
			nextOrder = append(nextOrder, candidate)
		}
	}
	insertIndex := len(nextOrder)
	if beforeGroupID != "" {
		for index, candidate := range nextOrder {
			if candidate == beforeGroupID {
				insertIndex = index
				break
			}
		}
	}
	nextOrder = append(nextOrder, "")
	copy(nextOrder[insertIndex+1:], nextOrder[insertIndex:])
	nextOrder[insertIndex] = groupID
	unchanged := len(nextOrder) == len(orderedMovableIDs)
	if unchanged {
		for index, candidate := range nextOrder {
			if candidate != orderedMovableIDs[index] {
				unchanged = false
				break
			}
		}
	}
	if unchanged {
		return c.snapshotLocked(), nil
	}

	now := time.Now().UnixMilli()
	nextGroups := make(map[string]Group, len(c.groups))
	for id, group := range c.groups {
		nextGroups[id] = group
	}
	for index, id := range nextOrder {
		group := nextGroups[id]
		group.SortOrder = index + 1
		if id == groupID {
			group.UpdatedAtMs = now
		}
		nextGroups[id] = group
	}
	if err := c.mutateLocked(func(tx *sql.Tx, revision uint64) error {
		maxSortOrder := 0
		for _, group := range c.groups {
			if group.ProjectID == projectID && group.SortOrder > maxSortOrder {
				maxSortOrder = group.SortOrder
			}
		}
		for index, id := range nextOrder {
			if _, execErr := tx.Exec(`UPDATE terminal_groups SET sort_order = ? WHERE group_id = ?`, maxSortOrder+index+1, id); execErr != nil {
				return execErr
			}
		}
		for _, id := range nextOrder {
			group := nextGroups[id]
			if _, execErr := tx.Exec(`UPDATE terminal_groups SET sort_order = ?, updated_at_unix_ms = ? WHERE group_id = ?`, group.SortOrder, group.UpdatedAtMs, group.ID); execErr != nil {
				return execErr
			}
		}
		return nil
	}); err != nil {
		return GroupCatalogSnapshot{}, err
	}
	c.groups = nextGroups
	return c.snapshotLocked(), nil
}

func (c *groupCatalog) Delete(groupID string) (GroupCatalogSnapshot, error) {
	if c == nil {
		return GroupCatalogSnapshot{}, errors.New("terminal group catalog is unavailable")
	}
	groupID = strings.TrimSpace(groupID)
	if groupID == DefaultTerminalGroupID {
		return GroupCatalogSnapshot{}, ErrDefaultTerminalGroupLocked
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, ok := c.groups[groupID]; !ok {
		return GroupCatalogSnapshot{}, ErrTerminalGroupNotFound
	}
	if err := c.mutateLocked(func(tx *sql.Tx, revision uint64) error {
		_, execErr := tx.Exec(`DELETE FROM terminal_groups WHERE group_id = ?`, groupID)
		return execErr
	}); err != nil {
		return GroupCatalogSnapshot{}, err
	}
	delete(c.groups, groupID)
	return c.snapshotLocked(), nil
}

func (c *groupCatalog) AdvanceRevision() (uint64, error) {
	if c == nil {
		return 0, errors.New("terminal group catalog is unavailable")
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.mutateLocked(nil); err != nil {
		return 0, err
	}
	return c.revision, nil
}

func (c *groupCatalog) mutateLocked(mutate func(*sql.Tx, uint64) error) error {
	nextRevision := c.revision + 1
	if c.db == nil {
		c.revision = nextRevision
		return nil
	}
	tx, err := c.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if mutate != nil {
		if err := mutate(tx, nextRevision); err != nil {
			return err
		}
	}
	result, err := tx.Exec(`UPDATE terminal_group_catalog SET revision = ? WHERE singleton_id = 1 AND revision = ?`, nextRevision, c.revision)
	if err != nil {
		return err
	}
	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows != 1 {
		return errors.New("terminal group catalog revision changed concurrently")
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	c.revision = nextRevision
	return nil
}

func (c *groupCatalog) snapshotLocked() GroupCatalogSnapshot {
	groups := make([]Group, 0, len(c.groups))
	for _, group := range c.groups {
		groups = append(groups, group)
	}
	sort.Slice(groups, func(i, j int) bool {
		if groups[i].SortOrder != groups[j].SortOrder {
			return groups[i].SortOrder < groups[j].SortOrder
		}
		return groups[i].ID < groups[j].ID
	})
	return GroupCatalogSnapshot{Revision: c.revision, Groups: groups}
}

func (c *groupCatalog) Close() error {
	if c == nil {
		return nil
	}
	c.mu.Lock()
	db := c.db
	c.db = nil
	c.mu.Unlock()
	if db != nil {
		return db.Close()
	}
	return nil
}
