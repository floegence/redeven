package ai

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/storagecontract"
)

var ErrWorkerSandbox = errors.New("sandbox_unavailable")

type WorkerAgentCatalog struct {
	Items []WorkerAgentCatalogItem `json:"items"`
}
type WorkerAgentCatalogItem struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Version         string `json:"version,omitempty"`
	Available       bool   `json:"available"`
	Reason          string `json:"reason,omitempty"`
	TaskMode        string `json:"task_mode,omitempty"`
	MagpieAvailable bool   `json:"magpie_available,omitempty"`
}

type workerAgentCLI struct {
	id, name, version string
	magpie            bool
}

// Magpie owns its provider configuration and resolves agy on PATH. Use the
// same entry point for version checks, model discovery and task execution.
func (cli workerAgentCLI) arguments(args []string) []string {
	if cli.magpie {
		return append([]string{"agy", "run"}, args...)
	}
	return args
}

var workerAgentNames = map[string]string{
	"codex": "Codex", "opencode": "OpenCode", "pi": "Pi", "claude_code": "Claude Code", "antigravity": "Antigravity CLI",
}

func (cli workerAgentCLI) command() string {
	switch cli.id {
	case "claude_code":
		return "claude"
	case "antigravity":
		return "agy"
	default:
		return cli.id
	}
}

func (s *Service) WorkerAgentCatalog() WorkerAgentCatalog {
	ready := false
	if s != nil {
		s.mu.Lock()
		ready = s.workerAgents != nil && !s.serviceClosing
		s.mu.Unlock()
	}
	items := make([]WorkerAgentCatalogItem, 0, len(workerAgentNames))
	for _, id := range projects.DevelopmentWorkers() {
		item := WorkerAgentCatalogItem{ID: id, Name: workerAgentNames[id]}
		if !ready {
			item.Reason = "runtime_unavailable"
			items = append(items, item)
			continue
		}
		cli, _, err := resolveWorkerAgent(id, "", s.stateDir)
		if err != nil {
			item.Reason = err.Error()
		} else {
			item.Available = true
			item.Version = cli.version
			item.TaskMode = cli.taskMode()
			if id == "antigravity" {
				_, err := workerExecutable("magpie", "")
				item.MagpieAvailable = err == nil
			}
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

func findWorkerAgent(id, repo string, launcher projects.AntigravityLauncher) (workerAgentCLI, string, error) {
	cli := workerAgentCLI{id: id, name: workerAgentNames[id]}
	if !cli.supportsDevelopment() || (runtime.GOOS != "linux" && runtime.GOOS != "darwin") {
		return workerAgentCLI{}, "", errors.New("unsupported_adapter")
	}
	binary, err := workerExecutable(cli.command(), repo)
	if err != nil {
		return workerAgentCLI{}, "", err
	}
	if id == "antigravity" {
		if !launcher.Valid() {
			return workerAgentCLI{}, "", projects.ErrInvalid
		}
		if launcher == projects.Magpie {
			cli.magpie = true
			binary, err = workerExecutable("magpie", repo)
			if err != nil {
				return workerAgentCLI{}, "", err
			}
		}
	}
	return cli, binary, nil
}

func workerExecutable(name, repo string) (string, error) {
	binary, err := exec.LookPath(name)
	if err != nil || !filepath.IsAbs(binary) {
		return "", errors.New("not_installed")
	}
	if insideWorkerRepository(repo, binary) {
		return "", errors.New("untrusted_executable")
	}
	binary, err = filepath.EvalSymlinks(binary)
	if err != nil || insideWorkerRepository(repo, binary) {
		return "", errors.New("not_installed")
	}
	return binary, nil
}

func resolveWorkerAgent(id, repo, stateDir string) (workerAgentCLI, string, error) {
	return resolveProjectWorker(id, repo, stateDir, "")
}

func resolveProjectWorker(id, repo, stateDir string, launcher projects.AntigravityLauncher) (workerAgentCLI, string, error) {
	cli, binary, err := findWorkerAgent(id, repo, launcher)
	if err != nil {
		return workerAgentCLI{}, "", err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	probeDir, err := workerPrivateDir(stateDir, "probe-")
	if err != nil {
		return workerAgentCLI{}, "", errors.New("probe_failed")
	}
	defer os.RemoveAll(probeDir)
	// The version identifies the executable reviewed by the user. Let the CLI
	// validate its invocation, without interpreting help text or guessing tools.
	cmd := workerCommandProcess(ctx, binary, cli.arguments([]string{"--version"}), probeDir, []string{"PATH=" + trustedWorkerPath(repo), "LC_ALL=C", "HOME=" + probeDir, "TMPDIR=" + probeDir})
	var output boundedProbeOutput
	cmd.Stdout = &output
	err = cmd.Run()
	cli.version = strings.TrimSpace(output.buffer.String())
	if err != nil || cli.version == "" || len(cli.version) > 128 || strings.ContainsAny(cli.version, "\r\n\x00") {
		return workerAgentCLI{}, "", errors.New("probe_failed")
	}
	if cli.id == "antigravity" && strings.HasPrefix(cli.version, projects.MagpieVersionPrefix) {
		return workerAgentCLI{}, "", errors.New("probe_failed")
	}
	if cli.magpie {
		cli.version = projects.MagpieVersionPrefix + cli.version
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
	if slices.Contains(projects.DevelopmentWorkers(), cli.id) {
		return "development"
	}
	return ""
}

func workerAgentInvocation(cli workerAgentCLI) ([]string, error) {
	switch cli.id {
	case "claude_code":
		return []string{"--print", "--output-format", "json"}, nil
	case "antigravity":
		// Stream a single assignment over stdin without exposing it in argv.
		return []string{"--no-server", "--input-format", "stream-json", "--output-format", "stream-json"}, nil
	case "pi":
		return []string{"--mode", "rpc"}, nil
	case "opencode":
		// A private server ties the process lifetime and environment to this job.
		return []string{"run", "--standalone", "--format", "json"}, nil
	case "codex":
		// Do not attach to a shared server outside the cancellable job.
		return []string{"--no-daemon", "exec", "-"}, nil
	default:
		return nil, errors.New("unsupported_adapter")
	}
}

// Preserve local provider, extension, shell and account settings. Keep the
// host's internal environment private and resolve PATH outside the checkout.
func workerAgentEnvironment(environment []string, repo string) []string {
	result := make([]string, 0, len(environment))
	for _, entry := range environment {
		key, _, ok := strings.Cut(entry, "=")
		if !ok || key == "PATH" || key == "PWD" || strings.HasPrefix(key, "REDEVEN_") {
			continue
		}
		result = append(result, entry)
	}
	return append(result, "PATH="+trustedWorkerPath(repo))
}
