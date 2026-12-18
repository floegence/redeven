package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/ai/agentplugins"
	"github.com/floegence/redeven/internal/storagecontract"
	"gopkg.in/yaml.v3"
)

type SkillMCPDependency struct {
	Name      string `json:"name,omitempty" yaml:"name"`
	Transport string `json:"transport,omitempty" yaml:"transport"`
	Command   string `json:"command,omitempty" yaml:"command"`
	URL       string `json:"url,omitempty" yaml:"url"`
}

type SkillMeta struct {
	PluginID       string `json:"plugin_id,omitempty"`
	PluginName     string `json:"plugin_name,omitempty"`
	ComponentKey   string `json:"-"`
	PluginRevision int64  `json:"-"`
	PluginEnabled  bool   `json:"-"`

	Name                    string               `json:"name"`
	Description             string               `json:"description"`
	Path                    string               `json:"path"`
	Scope                   string               `json:"scope"`
	Priority                int                  `json:"priority,omitempty"`
	PermissionHints         []string             `json:"permission_hints,omitempty"`
	AllowImplicitInvocation bool                 `json:"allow_implicit_invocation"`
	Dependencies            []SkillMCPDependency `json:"dependencies,omitempty"`
}

type SkillActivation struct {
	ActivationID    string               `json:"activation_id"`
	Name            string               `json:"name"`
	RootDir         string               `json:"root_dir"`
	Priority        int                  `json:"priority"`
	Content         string               `json:"content"`
	ContentRef      string               `json:"content_ref"`
	PermissionHints []string             `json:"permission_hints,omitempty"`
	Dependencies    []SkillMCPDependency `json:"dependencies,omitempty"`
	ActivatedAt     int64                `json:"activated_at_unix_ms"`
}

// skillActivationState records activation identity, never reusable instructions.
type skillActivationState struct {
	ActivationID string
	ContentRef   string
	ActivatedAt  int64
}

type SkillCatalog struct {
	CatalogVersion int64                `json:"catalog_version"`
	Skills         []SkillCatalogEntry  `json:"skills"`
	Conflicts      []SkillCatalogNotice `json:"conflicts,omitempty"`
	Errors         []SkillCatalogNotice `json:"errors,omitempty"`
}

type SkillCatalogEntry struct {
	PluginID   string `json:"plugin_id,omitempty"`
	PluginName string `json:"plugin_name,omitempty"`

	ID                      string               `json:"id"`
	Icons                   []ExtensionIcon      `json:"icons,omitempty"`
	Name                    string               `json:"name"`
	Description             string               `json:"description"`
	Path                    string               `json:"path"`
	Scope                   string               `json:"scope"`
	Priority                int                  `json:"priority,omitempty"`
	PermissionHints         []string             `json:"permission_hints,omitempty"`
	AllowImplicitInvocation bool                 `json:"allow_implicit_invocation"`
	Dependencies            []SkillMCPDependency `json:"dependencies,omitempty"`
	DependencyState         string               `json:"dependency_state,omitempty"`
	Enabled                 bool                 `json:"enabled"`
	Effective               bool                 `json:"effective"`
	ShadowedBy              string               `json:"shadowed_by,omitempty"`
}

type SkillCatalogNotice struct {
	Name       string `json:"name,omitempty"`
	Path       string `json:"path,omitempty"`
	Message    string `json:"message,omitempty"`
	WinnerPath string `json:"winner_path,omitempty"`
}

type SkillTogglePatch struct {
	Path    string `json:"path"`
	Enabled bool   `json:"enabled"`
}

type skillDiscoveryRoot struct {
	Path  string
	Scope string
}

type skillFrontmatter struct {
	Name           string   `yaml:"name"`
	Description    string   `yaml:"description"`
	Priority       int      `yaml:"priority"`
	PermissionHint []string `yaml:"permission_hint"`
	Policy         struct {
		AllowImplicitInvocation *bool `yaml:"allow_implicit_invocation"`
	} `yaml:"policy"`
	Dependencies struct {
		MCPServers []SkillMCPDependency `yaml:"mcp_servers"`
	} `yaml:"dependencies"`
}

type skillStateFile struct {
	SchemaVersion int      `json:"schema_version"`
	DisabledPaths []string `json:"disabled_paths,omitempty"`
}

type skillManager struct {
	plugins *agentplugins.Manager

	mu               sync.RWMutex
	workspace        string
	userHome         string
	managedRoot      string
	statePath        string
	sourcePath       string
	discovered       map[string]SkillMeta
	candidatesByName map[string][]SkillMeta
	active           map[string]skillActivationState

	disabledPaths map[string]struct{}
	sources       map[string]SkillSourceRecord
	embedded      map[string]string

	catalogVersion  int64
	catalogEntries  []SkillCatalogEntry
	catalogConflict []SkillCatalogNotice
	catalogErrors   []SkillCatalogNotice

	githubAPIBaseURL  string
	githubRawBaseURL  string
	githubRepoBaseURL string
	httpClient        *http.Client
	mcpManager        *mcpManager
}

var skillNameRE = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`)

func newSkillManager(workspace string, stateDir string) *skillManager {
	home, _ := os.UserHomeDir()
	path := ""
	sourcePath := ""
	embedded := map[string]string{}
	for _, skill := range embeddedSystemSkills() {
		p := filepath.Clean(strings.TrimSpace(skill.Path))
		content := strings.TrimSpace(skill.Content)
		if p == "" || content == "" {
			continue
		}
		embedded[p] = content
	}
	stateDir = strings.TrimSpace(stateDir)
	if stateDir != "" {
		path = filepath.Join(storagecontract.SkillsRoot(stateDir), "state.json")
		sourcePath = filepath.Join(storagecontract.SkillsRoot(stateDir), "sources.json")
	}
	if path != "" {
		path = filepath.Clean(path)
	}
	if sourcePath != "" {
		sourcePath = filepath.Clean(sourcePath)
	}
	return &skillManager{
		workspace:        strings.TrimSpace(workspace),
		managedRoot:      filepath.Join(storagecontract.SkillsRoot(stateDir), "packages"),
		userHome:         strings.TrimSpace(home),
		statePath:        path,
		sourcePath:       sourcePath,
		discovered:       map[string]SkillMeta{},
		candidatesByName: map[string][]SkillMeta{},
		active:           map[string]skillActivationState{},
		disabledPaths:    map[string]struct{}{},
		sources:          map[string]SkillSourceRecord{},
		embedded:         embedded,
		githubAPIBaseURL: firstNonEmpty(
			strings.TrimSpace(os.Getenv("REDEVEN_AGENT_AI_SKILLS_GITHUB_API_BASE_URL")),
			"https://api.github.com",
		),
		githubRawBaseURL: firstNonEmpty(
			strings.TrimSpace(os.Getenv("REDEVEN_AGENT_AI_SKILLS_GITHUB_RAW_BASE_URL")),
			"https://raw.githubusercontent.com",
		),
		githubRepoBaseURL: firstNonEmpty(
			strings.TrimSpace(os.Getenv("REDEVEN_AGENT_AI_SKILLS_GITHUB_REPO_BASE_URL")),
			"https://github.com",
		),
		httpClient: &http.Client{Timeout: 60 * time.Second},
	}
}

func (m *skillManager) roots() []skillDiscoveryRoot {
	// IMPORTANT: Redeven-managed skills follow the selected Environment.
	// The explicit user_agents scope remains shared external user content.
	roots := []skillDiscoveryRoot{{Path: m.managedRoot, Scope: "user"}}
	if home := strings.TrimSpace(m.userHome); home != "" {
		roots = append(roots,
			skillDiscoveryRoot{Path: filepath.Join(home, ".agents", "skills"), Scope: "user_agents"},
		)
	}
	return roots
}

func (m *skillManager) Discover() {
	if m == nil {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	_ = m.discoverLocked(context.Background())
}

func (m *skillManager) Reload() SkillCatalog {
	if m == nil {
		return SkillCatalog{}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	_ = m.discoverLocked(context.Background())
	return m.catalogLocked()
}

func (m *skillManager) Catalog() SkillCatalog {
	if m == nil {
		return SkillCatalog{}
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.catalogLocked()
}

func (m *skillManager) PatchToggles(patches []SkillTogglePatch) (SkillCatalog, error) {
	if m == nil {
		return SkillCatalog{}, fmt.Errorf("nil skill manager")
	}
	if len(patches) == 0 {
		return SkillCatalog{}, fmt.Errorf("missing patches")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	_ = m.discoverLocked(context.Background())

	for _, patch := range patches {
		for _, entry := range m.catalogEntries {
			if entry.Path == patch.Path && entry.PluginID != "" {
				return SkillCatalog{}, fmt.Errorf("plugin_component_managed")
			}
		}
	}
	for i := range patches {
		path := filepath.Clean(strings.TrimSpace(patches[i].Path))
		if path == "" {
			return SkillCatalog{}, fmt.Errorf("invalid skill path")
		}
		if !m.hasCatalogPathLocked(path) {
			return SkillCatalog{}, fmt.Errorf("unknown skill path: %s", path)
		}
		if patches[i].Enabled {
			delete(m.disabledPaths, path)
		} else {
			m.disabledPaths[path] = struct{}{}
		}
	}
	if err := m.saveStateLocked(); err != nil {
		return SkillCatalog{}, err
	}
	_ = m.discoverLocked(context.Background())
	return m.catalogLocked(), nil
}

func (m *skillManager) Create(scope string, name string, description string, body string) (SkillCatalog, error) {
	if m == nil {
		return SkillCatalog{}, fmt.Errorf("nil skill manager")
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	skillRoot, err := m.scopeRootLocked(scope)
	if err != nil {
		return SkillCatalog{}, err
	}
	name = strings.TrimSpace(name)
	description = strings.TrimSpace(description)
	if !skillNameRE.MatchString(name) {
		return SkillCatalog{}, fmt.Errorf("invalid skill name: %s", name)
	}
	if description == "" {
		return SkillCatalog{}, fmt.Errorf("missing description")
	}
	description = strings.ReplaceAll(description, "\n", " ")
	description = strings.ReplaceAll(description, "\r", " ")
	description = strings.TrimSpace(description)

	skillDir := filepath.Join(skillRoot, name)
	skillFile := filepath.Join(skillDir, "SKILL.md")
	if err := os.MkdirAll(skillRoot, 0o755); err != nil {
		return SkillCatalog{}, err
	}
	if err := os.Mkdir(skillDir, 0o755); os.IsExist(err) {
		return SkillCatalog{}, fmt.Errorf("skill already exists: %s", name)
	} else if err != nil {
		return SkillCatalog{}, err
	}

	body = strings.TrimSpace(body)
	if body == "" {
		body = fmt.Sprintf("# %s\n\nAdd instructions for this skill.", name)
	}
	quoted, _ := json.Marshal(description)
	content := fmt.Sprintf("---\nname: %s\ndescription: %s\n---\n\n%s\n", name, quoted, body)
	root, err := os.OpenRoot(skillDir)
	if err != nil {
		return SkillCatalog{}, err
	}
	defer root.Close()
	f, err := root.OpenFile("SKILL.md", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return SkillCatalog{}, err
	}
	_, err = f.WriteString(content)
	ce := f.Close()
	if err == nil {
		err = ce
	}
	if err != nil {
		return SkillCatalog{}, err
	}
	now := time.Now().UnixMilli()
	m.sources[filepath.Clean(skillFile)] = SkillSourceRecord{
		SkillPath:           filepath.Clean(skillFile),
		SourceType:          SkillSourceTypeLocalManual,
		SourceID:            "local:" + scope + ":" + name,
		InstalledAtUnixMs:   now,
		LastCheckedAtUnixMs: now,
	}
	if err := m.saveSourcesLocked(); err != nil {
		return SkillCatalog{}, err
	}

	_ = m.discoverLocked(context.Background())
	return m.catalogLocked(), nil
}

func (m *skillManager) Delete(scope string, name string) (SkillCatalog, error) {
	if m == nil {
		return SkillCatalog{}, fmt.Errorf("nil skill manager")
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	skillRoot, err := m.scopeRootLocked(scope)
	if err != nil {
		return SkillCatalog{}, err
	}
	name = strings.TrimSpace(name)
	if !skillNameRE.MatchString(name) {
		return SkillCatalog{}, fmt.Errorf("invalid skill name: %s", name)
	}
	skillDir := filepath.Join(skillRoot, name)
	skillFile := filepath.Join(skillDir, "SKILL.md")
	if _, err := os.Stat(skillFile); err != nil {
		if os.IsNotExist(err) {
			return SkillCatalog{}, fmt.Errorf("skill not found: %s", name)
		}
		return SkillCatalog{}, err
	}
	if err := os.RemoveAll(skillDir); err != nil {
		return SkillCatalog{}, err
	}
	delete(m.disabledPaths, filepath.Clean(skillFile))
	delete(m.sources, filepath.Clean(skillFile))
	if err := m.saveStateLocked(); err != nil {
		return SkillCatalog{}, err
	}
	if err := m.saveSourcesLocked(); err != nil {
		return SkillCatalog{}, err
	}
	_ = m.discoverLocked(context.Background())
	return m.catalogLocked(), nil
}

func (m *skillManager) scopeRootLocked(scope string) (string, error) {
	switch strings.TrimSpace(strings.ToLower(scope)) {
	case "user":
		if strings.TrimSpace(m.managedRoot) == "" {
			return "", fmt.Errorf("user scope unavailable")
		}
		return m.managedRoot, nil
	case "user_agents":
		if strings.TrimSpace(m.userHome) == "" {
			return "", fmt.Errorf("user scope unavailable")
		}
		return filepath.Join(m.userHome, ".agents", "skills"), nil
	default:
		return "", fmt.Errorf("invalid scope: %s", scope)
	}
}

func (m *skillManager) discoverLocked(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if m == nil {
		return fmt.Errorf("skill manager unavailable")
	}
	allErrors := make([]SkillCatalogNotice, 0, 8)
	if err := m.loadStateLocked(); err != nil {
		allErrors = append(allErrors, SkillCatalogNotice{Path: m.statePath, Message: err.Error()})
	}
	if err := m.loadSourcesLocked(); err != nil {
		allErrors = append(allErrors, SkillCatalogNotice{Path: m.sourcePath, Message: err.Error()})
	}

	grouped := make(map[string][]SkillMeta)
	for _, root := range m.roots() {
		if err := ctx.Err(); err != nil {
			return err
		}
		skills, errors := scanSkillRoot(ctx, root)
		allErrors = append(allErrors, errors...)
		for i := range skills {
			meta := skills[i]
			grouped[meta.Name] = append(grouped[meta.Name], meta)
		}
	}
	embeddedPaths := make([]string, 0, len(m.embedded))
	for p := range m.embedded {
		embeddedPaths = append(embeddedPaths, p)
	}
	sort.Strings(embeddedPaths)
	for _, p := range embeddedPaths {
		if err := ctx.Err(); err != nil {
			return err
		}
		meta, _, err := parseSkillContent(p, string(SkillSourceTypeSystem), m.embedded[p])
		if err != nil {
			allErrors = append(allErrors, SkillCatalogNotice{Path: p, Message: err.Error()})
			continue
		}
		grouped[meta.Name] = append(grouped[meta.Name], meta)
	}

	m.discoverPluginSkillsLocked(grouped)
	effectiveByName := make(map[string]SkillMeta)
	entries := make([]SkillCatalogEntry, 0, len(grouped))
	conflicts := make([]SkillCatalogNotice, 0)
	for _, name := range sortedSkillNames(grouped) {
		if err := ctx.Err(); err != nil {
			return err
		}
		items := grouped[name]
		if len(items) == 0 {
			continue
		}
		effectiveIndex := -1
		for i := range items {
			if m.skillEnabledLocked(items[i]) {
				effectiveIndex = i
				break
			}
		}
		if effectiveIndex >= 0 {
			effectiveByName[name] = items[effectiveIndex]
		}
		if len(items) > 1 {
			for i := 1; i < len(items); i++ {
				conflicts = append(conflicts, SkillCatalogNotice{
					Name:       name,
					Path:       items[i].Path,
					WinnerPath: items[0].Path,
					Message:    "shadowed by higher-precedence skill",
				})
			}
		}

		winnerPath := ""
		if effectiveIndex >= 0 {
			winnerPath = items[effectiveIndex].Path
		}
		for i := range items {
			item := items[i]
			enabled := m.skillEnabledLocked(item)
			effective := i == effectiveIndex
			shadowedBy := ""
			if i != effectiveIndex && winnerPath != "" {
				shadowedBy = winnerPath
			}
			dependencyState := "ok"
			if len(item.Dependencies) > 0 {
				dependencyState = "degraded"
			}
			entries = append(entries, SkillCatalogEntry{
				ID:       skillID(item.Scope, item.Path),
				PluginID: item.PluginID, PluginName: item.PluginName,
				Icons:                   skillCatalogIcons(item.Path),
				Name:                    item.Name,
				Description:             item.Description,
				Path:                    item.Path,
				Scope:                   item.Scope,
				Priority:                item.Priority,
				PermissionHints:         append([]string(nil), item.PermissionHints...),
				AllowImplicitInvocation: item.AllowImplicitInvocation,
				Dependencies:            append([]SkillMCPDependency(nil), item.Dependencies...),
				DependencyState:         dependencyState,
				Enabled:                 enabled,
				Effective:               effective,
				ShadowedBy:              shadowedBy,
			})
		}
	}

	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Effective != entries[j].Effective {
			return entries[i].Effective
		}
		if entries[i].Priority == entries[j].Priority {
			if entries[i].Name == entries[j].Name {
				return entries[i].Path < entries[j].Path
			}
			return entries[i].Name < entries[j].Name
		}
		return entries[i].Priority > entries[j].Priority
	})
	sort.Slice(conflicts, func(i, j int) bool {
		if conflicts[i].Name == conflicts[j].Name {
			return conflicts[i].Path < conflicts[j].Path
		}
		return conflicts[i].Name < conflicts[j].Name
	})
	sort.Slice(allErrors, func(i, j int) bool {
		if allErrors[i].Path == allErrors[j].Path {
			return allErrors[i].Message < allErrors[j].Message
		}
		return allErrors[i].Path < allErrors[j].Path
	})

	if err := ctx.Err(); err != nil {
		return err
	}
	m.discovered = effectiveByName
	m.candidatesByName = grouped
	for name, activation := range m.active {
		meta, ok := m.resolveCandidateLocked(name, "", false)
		if !ok || meta.Path != activation.ContentRef {
			delete(m.active, name)
		}
	}

	m.catalogEntries = entries
	m.catalogConflict = conflicts
	m.catalogErrors = allErrors
	m.pruneSourcesLocked()
	m.catalogVersion++
	return nil
}

func scanSkillRoot(ctx context.Context, root skillDiscoveryRoot) ([]SkillMeta, []SkillCatalogNotice) {
	rootPath := filepath.Clean(strings.TrimSpace(root.Path))
	if rootPath == "" {
		return nil, nil
	}
	entries, err := os.ReadDir(rootPath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, []SkillCatalogNotice{{Path: rootPath, Message: err.Error()}}
	}
	out := make([]SkillMeta, 0, len(entries))
	notices := make([]SkillCatalogNotice, 0)
	for _, entry := range entries {
		if err := ctx.Err(); err != nil {
			return nil, []SkillCatalogNotice{{Path: rootPath, Message: err.Error()}}
		}
		if entry == nil || !entry.IsDir() {
			continue
		}
		dirName := strings.TrimSpace(entry.Name())
		if dirName == "" {
			continue
		}
		skillFile := filepath.Join(rootPath, dirName, "SKILL.md")
		if _, err := os.Stat(skillFile); err != nil {
			if os.IsNotExist(err) {
				continue
			}
			notices = append(notices, SkillCatalogNotice{Path: skillFile, Message: err.Error()})
			continue
		}
		meta, _, err := parseSkillFile(skillFile, root.Scope)
		if err != nil {
			notices = append(notices, SkillCatalogNotice{Path: skillFile, Message: err.Error()})
			continue
		}
		if meta.Name != dirName {
			notices = append(notices, SkillCatalogNotice{Path: skillFile, Message: fmt.Sprintf("skill name %q does not match directory %q", meta.Name, dirName)})
			continue
		}
		out = append(out, meta)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Priority == out[j].Priority {
			return out[i].Name < out[j].Name
		}
		return out[i].Priority > out[j].Priority
	})
	return out, notices
}

func parseSkillFile(path string, scope string) (SkillMeta, string, error) {
	content, err := os.ReadFile(path)
	if err != nil {
		return SkillMeta{}, "", err
	}
	return parseSkillContent(path, scope, string(content))
}

func parseSkillContent(skillPath string, scope string, raw string) (SkillMeta, string, error) {
	frontmatterRaw, body, ok := splitFrontmatter(raw)
	if !ok {
		return SkillMeta{}, "", fmt.Errorf("missing frontmatter")
	}
	var fm skillFrontmatter
	if err := yaml.Unmarshal([]byte(frontmatterRaw), &fm); err != nil {
		return SkillMeta{}, "", err
	}
	fm.Name = strings.TrimSpace(fm.Name)
	fm.Description = strings.TrimSpace(fm.Description)
	if fm.Name == "" || fm.Description == "" {
		return SkillMeta{}, "", fmt.Errorf("invalid frontmatter")
	}
	allowImplicit := true
	if fm.Policy.AllowImplicitInvocation != nil {
		allowImplicit = *fm.Policy.AllowImplicitInvocation
	}
	permissionHints := make([]string, 0, len(fm.PermissionHint))
	for _, hint := range fm.PermissionHint {
		v := strings.TrimSpace(strings.ToLower(hint))
		if !isKnownPermissionTypeString(v) {
			continue
		}
		permissionHints = append(permissionHints, v)
	}
	deps := make([]SkillMCPDependency, 0, len(fm.Dependencies.MCPServers))
	for _, dep := range fm.Dependencies.MCPServers {
		name := strings.TrimSpace(dep.Name)
		if name == "" {
			continue
		}
		deps = append(deps, SkillMCPDependency{
			Name:      name,
			Transport: strings.TrimSpace(dep.Transport),
			Command:   strings.TrimSpace(dep.Command),
			URL:       strings.TrimSpace(dep.URL),
		})
	}
	meta := SkillMeta{
		Name:                    fm.Name,
		Description:             fm.Description,
		Path:                    filepath.Clean(strings.TrimSpace(skillPath)),
		Scope:                   strings.TrimSpace(scope),
		Priority:                fm.Priority,
		PermissionHints:         permissionHints,
		AllowImplicitInvocation: allowImplicit,
		Dependencies:            deps,
	}
	return meta, strings.TrimSpace(body), nil
}

func splitFrontmatter(raw string) (frontmatter string, body string, ok bool) {
	raw = strings.ReplaceAll(raw, "\r\n", "\n")
	raw = strings.ReplaceAll(raw, "\r", "\n")
	if !strings.HasPrefix(raw, "---\n") {
		return "", strings.TrimSpace(raw), false
	}
	lines := strings.Split(raw, "\n")
	end := -1
	for i := 1; i < len(lines); i++ {
		if strings.TrimSpace(lines[i]) == "---" {
			end = i
			break
		}
	}
	if end <= 0 {
		return "", strings.TrimSpace(raw), false
	}
	front := strings.Join(lines[1:end], "\n")
	bodyPart := ""
	if end+1 < len(lines) {
		bodyPart = strings.Join(lines[end+1:], "\n")
	}
	return strings.TrimSpace(front), strings.TrimSpace(bodyPart), true
}

func (m *skillManager) List(mode string) []SkillMeta {
	if m == nil {
		return nil
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.listLocked(mode)
}

func (m *skillManager) modelContextCatalog(ctx context.Context, mode string) ([]SkillMeta, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.discoverLocked(ctx); err != nil {
		return nil, err
	}
	if len(m.catalogErrors) != 0 {
		return nil, fmt.Errorf("skill catalog source %q: %s", m.catalogErrors[0].Path, m.catalogErrors[0].Message)
	}
	return m.listLocked(mode), nil
}

func (m *skillManager) listLocked(mode string) []SkillMeta {
	out := make([]SkillMeta, 0, len(m.candidatesByName))
	for _, name := range sortedSkillNames(m.candidatesByName) {
		meta, ok := m.resolveCandidateLocked(name, mode, false)
		if !ok {
			continue
		}
		out = append(out, meta)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Priority == out[j].Priority {
			return out[i].Name < out[j].Name
		}
		return out[i].Priority > out[j].Priority
	})
	return out
}

func (m *skillManager) bundledCandidate(name string) bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	meta, ok := m.resolveCandidateLocked(name, string(FlowerPermissionApprovalRequired), false)
	return ok && m.isBundledSkill(meta)
}

func (m *skillManager) isBundledSkill(meta SkillMeta) bool {
	return meta.Scope == string(SkillSourceTypeSystem) && meta.PluginID == "" && m.embedded[meta.Path] != ""
}

func (m *skillManager) Activate(ctx context.Context, name string, mode string, implicit bool) (SkillActivation, bool, error) {
	return m.activateSelected(ctx, name, mode, implicit, nil)
}

func (m *skillManager) activateSelected(ctx context.Context, name string, mode string, implicit bool, selected func(SkillMeta) bool) (SkillActivation, bool, error) {
	if m == nil {
		return SkillActivation{}, false, fmt.Errorf("nil skill manager")
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return SkillActivation{}, false, fmt.Errorf("missing skill name")
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.discoverLocked(ctx); err != nil {
		return SkillActivation{}, false, err
	}
	if len(m.catalogErrors) != 0 {
		return SkillActivation{}, false, fmt.Errorf("skill catalog source %q: %s", m.catalogErrors[0].Path, m.catalogErrors[0].Message)
	}
	meta, ok := m.resolveCandidateLocked(name, mode, implicit)
	if !ok || (selected != nil && !selected(meta)) {
		return SkillActivation{}, false, fmt.Errorf("unknown skill: %s", name)
	}
	current, body, err := m.skillContentLocked(meta)
	if err != nil {
		delete(m.active, name)
		return SkillActivation{}, false, err
	}
	if current.Name != name || !skillMatchesPermission(current.PermissionHints, mode) || (implicit && !current.AllowImplicitInvocation) {
		delete(m.active, name)
		return SkillActivation{}, false, fmt.Errorf("skill is no longer available: %s", name)
	}
	if err := ctx.Err(); err != nil {
		return SkillActivation{}, false, err
	}
	if check, ok := ctx.Value(skillDependencyCheckKey{}).(skillDependencyCheck); ok {
		if err := check(ctx, current.Dependencies); err != nil {
			delete(m.active, name)
			return SkillActivation{}, false, err
		}
	}
	state, alreadyActive := m.active[name]
	alreadyActive = alreadyActive && state.ContentRef == current.Path
	if !alreadyActive {
		state = skillActivationState{
			ActivationID: fmt.Sprintf("skill_%d", time.Now().UnixNano()),
			ContentRef:   current.Path,
			ActivatedAt:  time.Now().UnixMilli(),
		}
	}
	activation := SkillActivation{
		ActivationID:    state.ActivationID,
		Name:            current.Name,
		RootDir:         filepath.Dir(current.Path),
		Priority:        current.Priority,
		Content:         body,
		ContentRef:      current.Path,
		PermissionHints: append([]string(nil), current.PermissionHints...),
		Dependencies:    append([]SkillMCPDependency(nil), current.Dependencies...),
		ActivatedAt:     state.ActivatedAt,
	}
	m.active[name] = state
	return activation, alreadyActive, nil
}

func (m *skillManager) skillContentLocked(meta SkillMeta) (SkillMeta, string, error) {
	if meta.PluginID != "" {
		return m.pluginSkillContentLocked(meta)
	}
	p := filepath.Clean(strings.TrimSpace(meta.Path))
	if content := strings.TrimSpace(m.embedded[p]); content != "" {
		return parseSkillContent(p, meta.Scope, content)
	}
	return parseSkillFile(p, meta.Scope)
}

func (m *skillManager) loadStateLocked() error {
	if m == nil {
		return nil
	}
	disabled := map[string]struct{}{}
	if strings.TrimSpace(m.statePath) == "" {
		return nil
	}
	raw, err := os.ReadFile(m.statePath)
	if err != nil {
		if os.IsNotExist(err) {
			m.disabledPaths = disabled
			return nil
		}
		return err
	}
	var payload skillStateFile
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&payload); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); err != nil {
		if err != io.EOF {
			return err
		}
	}
	for _, path := range payload.DisabledPaths {
		path = filepath.Clean(strings.TrimSpace(path))
		if path == "" {
			continue
		}
		disabled[path] = struct{}{}
	}
	m.disabledPaths = disabled
	return nil
}

func (m *skillManager) saveStateLocked() error {
	if m == nil || strings.TrimSpace(m.statePath) == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(m.statePath), 0o700); err != nil {
		return err
	}
	paths := make([]string, 0, len(m.disabledPaths))
	for path := range m.disabledPaths {
		path = filepath.Clean(strings.TrimSpace(path))
		if path == "" {
			continue
		}
		paths = append(paths, path)
	}
	sort.Strings(paths)
	payload := skillStateFile{SchemaVersion: 1}
	if len(paths) > 0 {
		payload.DisabledPaths = paths
	}
	buf, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return err
	}
	tmp := m.statePath + ".tmp"
	if err := os.WriteFile(tmp, append(buf, '\n'), 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, m.statePath); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func (m *skillManager) isDisabledLocked(path string) bool {
	if m == nil {
		return false
	}
	path = filepath.Clean(strings.TrimSpace(path))
	if path == "" {
		return false
	}
	_, ok := m.disabledPaths[path]
	return ok
}

func (m *skillManager) catalogLocked() SkillCatalog {
	if m == nil {
		return SkillCatalog{}
	}
	entries := make([]SkillCatalogEntry, 0, len(m.catalogEntries))
	for _, item := range m.catalogEntries {
		cloned := item
		cloned.Icons = append([]ExtensionIcon(nil), item.Icons...)
		cloned.PermissionHints = append([]string(nil), item.PermissionHints...)
		cloned.Dependencies = append([]SkillMCPDependency(nil), item.Dependencies...)
		cloned.DependencyState = "ok"
		for _, dependency := range cloned.Dependencies {
			if !m.mcpManager.HasDependency(dependency) {
				cloned.DependencyState = "degraded"
				break
			}
		}
		entries = append(entries, cloned)
	}
	conflicts := make([]SkillCatalogNotice, 0, len(m.catalogConflict))
	conflicts = append(conflicts, m.catalogConflict...)
	errors := make([]SkillCatalogNotice, 0, len(m.catalogErrors))
	errors = append(errors, m.catalogErrors...)
	return SkillCatalog{
		CatalogVersion: m.catalogVersion,
		Skills:         entries,
		Conflicts:      conflicts,
		Errors:         errors,
	}
}

func (m *skillManager) hasCatalogPathLocked(path string) bool {
	path = filepath.Clean(strings.TrimSpace(path))
	if path == "" {
		return false
	}
	for _, item := range m.catalogEntries {
		if item.Path == path {
			return true
		}
	}
	return false
}

func sortedSkillNames(grouped map[string][]SkillMeta) []string {
	out := make([]string, 0, len(grouped))
	for name := range grouped {
		out = append(out, name)
	}
	sort.Strings(out)
	return out
}

func skillID(scope string, path string) string {
	scope = strings.TrimSpace(scope)
	path = filepath.Clean(strings.TrimSpace(path))
	if scope == "" {
		scope = "unknown"
	}
	return scope + ":" + path
}

func (m *skillManager) resolveCandidateLocked(name string, mode string, implicit bool) (SkillMeta, bool) {
	items := m.candidatesByName[strings.TrimSpace(name)]
	for i := range items {
		item := items[i]
		if !m.skillEnabledLocked(item) {
			continue
		}
		if !skillMatchesPermission(item.PermissionHints, mode) {
			continue
		}
		if implicit && !item.AllowImplicitInvocation {
			continue
		}
		return item, true
	}
	return SkillMeta{}, false
}

func skillMatchesPermission(hints []string, permission string) bool {
	if len(hints) == 0 {
		return true
	}
	permission = strings.TrimSpace(strings.ToLower(permission))
	if permission == "" {
		return true
	}
	if !isKnownPermissionTypeString(permission) {
		return false
	}
	for _, hint := range hints {
		normalizedHint := strings.TrimSpace(strings.ToLower(hint))
		if normalizedHint == permission {
			return true
		}
	}
	return false
}

func isKnownPermissionTypeString(value string) bool {
	switch strings.TrimSpace(strings.ToLower(value)) {
	case string(FlowerPermissionWorkspace), string(FlowerPermissionAutoApproval), string(FlowerPermissionReadonly), string(FlowerPermissionApprovalRequired), string(FlowerPermissionFullAccess):
		return true
	default:
		return false
	}
}
