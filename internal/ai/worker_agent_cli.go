package ai

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/storagecontract"
)

var ErrWorkerSandbox = errors.New("sandbox_unavailable")

type WorkerAgentCatalog struct {
	Items []WorkerAgentCatalogItem `json:"items"`
}
type WorkerAgentCatalogItem struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Version   string `json:"version,omitempty"`
	Available bool   `json:"available"`
	Reason    string `json:"reason,omitempty"`
	TaskMode  string `json:"task_mode,omitempty"`
}

type workerAgentCLI struct{ id, name, version string }

var workerAgentNames = []workerAgentCLI{{id: "claude_code", name: "Claude Code"}, {id: "codex", name: "Codex"}, {id: "opencode", name: "OpenCode"}, {id: "pi", name: "Pi"}, {id: "antigravity", name: "Antigravity"}}
var workerClaudeVersion = regexp.MustCompile(`^2\.[0-9]+\.[0-9]+ \(Claude Code\)$`)
var workerLongOption = regexp.MustCompile(`(?m)^ {0,8}(?:-[A-Za-z],[ \t]+)?(--[a-z][a-z0-9-]*)(?:[, \t]|$)`)

const openCodeWorkerPolicy = `{"share":"disabled","permissions":[{"action":"*","resource":"*","effect":"deny"}],"policies":[{"action":"tool.use","resource":"*","effect":"deny"},{"action":"integration.connect","resource":"*","effect":"deny"},{"action":"mcp.use","resource":"*","effect":"deny"},{"action":"plugin.use","resource":"*","effect":"deny"},{"action":"skill.use","resource":"*","effect":"deny"},{"action":"websearch.use","resource":"*","effect":"deny"}]}`

func (s *Service) WorkerAgentCatalog() WorkerAgentCatalog {
	ready := false
	if s != nil {
		s.mu.Lock()
		ready = s.workerAgents != nil && !s.serviceClosing
		s.mu.Unlock()
	}
	items := make([]WorkerAgentCatalogItem, 0, len(workerAgentNames))
	for _, candidate := range workerAgentNames {
		item := WorkerAgentCatalogItem{ID: candidate.id, Name: candidate.name}
		if !ready {
			item.Reason = "runtime_unavailable"
			items = append(items, item)
			continue
		}
		cli, _, err := resolveWorkerAgent(candidate.id, "", s.stateDir)
		if err != nil {
			item.Reason = err.Error()
		} else {
			item.Available = true
			item.Version = cli.version
			item.TaskMode = cli.taskMode()
		}
		items = append(items, item)
	}
	return WorkerAgentCatalog{Items: items}
}

type boundedProbeOutput struct{ buffer bytes.Buffer }

func (output *boundedProbeOutput) Write(data []byte) (int, error) {
	size := len(data)
	output.buffer.Write(data[:min(size, 65536-output.buffer.Len())])
	return size, nil
}

func resolveWorkerAgent(id, repo, stateDir string) (workerAgentCLI, string, error) {
	index := slices.IndexFunc(workerAgentNames, func(cli workerAgentCLI) bool { return cli.id == id })
	if index < 0 || (runtime.GOOS != "linux" && runtime.GOOS != "darwin") {
		return workerAgentCLI{}, "", errors.New("unsupported_adapter")
	}
	cli := workerAgentNames[index]
	command := id
	if id == "claude_code" {
		command = "claude"
	}
	if id == "antigravity" {
		if _, err := exec.LookPath("agy"); err != nil {
			if _, err := exec.LookPath("antigravity"); err != nil {
				return workerAgentCLI{}, "", errors.New("not_installed")
			}
		}
		return workerAgentCLI{}, "", errors.New("unsupported_adapter")
	}
	binary, err := exec.LookPath(command)
	if err != nil || !filepath.IsAbs(binary) {
		return workerAgentCLI{}, "", errors.New("not_installed")
	}
	if insideWorkerRepository(repo, binary) {
		return workerAgentCLI{}, "", errors.New("untrusted_executable")
	}
	binary, err = filepath.EvalSymlinks(binary)
	if err != nil || insideWorkerRepository(repo, binary) {
		return workerAgentCLI{}, "", errors.New("not_installed")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	probeDir, err := workerPrivateDir(stateDir, "probe-")
	if err != nil {
		return workerAgentCLI{}, "", errors.New("probe_failed")
	}
	defer os.RemoveAll(probeDir)
	probe := func(args ...string) (string, error) {
		cmd := exec.CommandContext(ctx, binary, args...)
		cmd.Dir = probeDir
		cmd.Env = []string{"PATH=" + trustedWorkerPath(repo), "LC_ALL=C", "HOME=" + probeDir, "PI_OFFLINE=1", "OPENCODE_DISABLE_MODELS_FETCH=1", "TMPDIR=" + probeDir}
		cmd.WaitDelay = time.Second
		var output boundedProbeOutput
		cmd.Stdout = &output
		err := cmd.Run()
		return strings.TrimSpace(output.buffer.String()), err
	}
	version, err := probe("--version")
	if err != nil || version == "" || len(version) > 128 || strings.ContainsAny(version, "\r\n") {
		return workerAgentCLI{}, "", errors.New("probe_failed")
	}
	cli.version = version
	var subcommand string
	switch {
	case id == "codex" && (version == "codex-cli 0.172.0" || version == "codex-cli 0.177.4"):
		subcommand = "exec"
	case id == "opencode" && (version == "opencode v2.4.5" || version == "opencode v2.5.1"):
		subcommand = "run"
	case id == "pi" && version == "1.6.0", id == "claude_code" && workerClaudeVersion.MatchString(version):
	default:
		return workerAgentCLI{}, "", errors.New("unsupported_version")
	}
	help, err := probe("--help")
	if err != nil {
		return workerAgentCLI{}, "", errors.New("probe_failed")
	}
	if subcommand != "" {
		specific, err := probe(subcommand, "--help")
		if err != nil {
			return workerAgentCLI{}, "", errors.New("probe_failed")
		}
		help += "\n" + specific
	}
	options := make(map[string]bool)
	for _, match := range workerLongOption.FindAllStringSubmatch(help, -1) {
		options[match[1]] = true
	}
	args, err := workerAgentInvocation(cli)
	if err != nil {
		return workerAgentCLI{}, "", err
	}
	for _, arg := range args {
		if strings.HasPrefix(arg, "--") && !options[arg] {
			return workerAgentCLI{}, "", errors.New("unsupported_version")
		}
	}
	if cli.usesCommandProtocol() {
		identity, err := workerDirectoryIdentity(probeDir)
		if err != nil {
			return workerAgentCLI{}, "", ErrWorkerSandbox
		}
		observation, err := runRepositoryCommand(ctx, probeDir, probeDir, identity, `printf 'worker-sandbox-ready'`)
		if err != nil || observation.Code != 0 || observation.Output != "worker-sandbox-ready" {
			return workerAgentCLI{}, "", ErrWorkerSandbox
		}
	}
	return cli, binary, nil
}

func workerPrivateDir(stateDir, prefix string) (string, error) {
	if !filepath.IsAbs(stateDir) {
		return "", errors.New("worker storage unavailable")
	}
	root := filepath.Join(storagecontract.LocationPath(stateDir, "cache"), "worker-agents")
	if err := os.MkdirAll(root, 0700); err != nil {
		return "", err
	}
	return os.MkdirTemp(root, prefix)
}

func insideWorkerRepository(repo, path string) bool {
	if repo == "" {
		return false
	}
	rel, err := filepath.Rel(repo, path)
	return err == nil && filepath.IsLocal(rel)
}

func trustedWorkerPath(repo string) string {
	var dirs []string
	for _, dir := range filepath.SplitList(os.Getenv("PATH")) {
		if !filepath.IsAbs(dir) || insideWorkerRepository(repo, dir) {
			continue
		}
		real, err := filepath.EvalSymlinks(dir)
		if err == nil && !insideWorkerRepository(repo, real) {
			dirs = append(dirs, real)
		}
	}
	return strings.Join(dirs, string(os.PathListSeparator))
}

func (cli workerAgentCLI) taskMode() string {
	if (cli.id == "codex" || cli.id == "opencode" || cli.id == "pi") && runtime.GOOS == "darwin" {
		return "development"
	}
	if cli.id == "claude_code" {
		return "repository"
	}
	return "text_only"
}

func workerAgentInvocation(cli workerAgentCLI) ([]string, error) {
	switch cli.id {
	case "claude_code":
		return claudeWorkerArgs(), nil
	case "pi":
		mode := []string{"--print"}
		if cli.usesCommandProtocol() {
			mode = []string{"--mode", "rpc"}
		}
		return append(mode, piWorkerOptions()...), nil
	case "opencode":
		return []string{"run", "--standalone", "--format", "json", "--title", "Project Worker", "--archived"}, nil
	case "codex":
		args := []string{"--no-daemon", "--ask-for-approval", "never", "exec", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--strict-config", "--skip-git-repo-check", "-c", `web_search="disabled"`, "-c", "project_doc_max_bytes=0", "-c", "skills.include_instructions=false", "-c", "tools.experimental_request_user_input.enabled=false"}
		if cli.version == "codex-cli 0.177.4" && runtime.GOOS == "darwin" {
			args = append(args, "--enable", "respect_system_proxy")
		}
		args = append(args, "--sandbox", "read-only", "--disable", "shell_tool", "--disable", "unified_exec", "--disable", "code_mode_host")
		for _, feature := range []string{"apps", "plugins", "hooks", "browser_use", "computer_use", "multi_agent", "multi_agent_v2", "image_generation", "view_image", "skill_search", "tool_suggest", "workspace_dependencies", "goals"} {
			args = append(args, "--disable", feature)
		}
		return append(args, "-"), nil
	default:
		return nil, errors.New("unsupported_adapter")
	}
}

func piWorkerOptions() []string {
	return []string{"--no-session", "--no-tools", "--no-extensions", "--no-mcp", "--no-skills", "--no-prompt-templates", "--no-context-files", "--no-themes", "--no-approve", "--offline"}
}

func claudeWorkerArgs() []string {
	return []string{"--restricted", "--safe-mode", "--strict-mcp-config", "--mcp-config", `{"mcpServers":{}}`, "--tools", "Read,Edit,Write,Grep,Glob", "--permission-mode", "acceptEdits", "--permission-prompts", "none", "--no-session-persistence", "--disable-slash-commands", "--print", "--input-format", "text", "--output-format", "text"}
}
