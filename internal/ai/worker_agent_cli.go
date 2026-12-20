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
	"sync"
	"time"

	"github.com/floegence/redeven/internal/projects"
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

type workerAgentCLI struct{ id, name, version, shell string }

// Command words may appear in shell source. Only use these fixed literals.
var workerAgentNames = map[string]struct{ display, command string }{
	projects.NativeWorker: {"Redi Worker", ""},
	"codex":               {"Codex", "codex"},
	"opencode":            {"OpenCode", "opencode"},
	"pi":                  {"Pi", "pi"},
	"claude_code":         {"Claude Code", "claude"},
	"antigravity":         {"Antigravity CLI", "agy"},
}

func (cli workerAgentCLI) command() string { return workerAgentNames[cli.id].command }

func (s *Service) WorkerAgentCatalog(ctx context.Context) WorkerAgentCatalog {
	ready := false
	if s != nil {
		s.mu.Lock()
		ready = s.workerAgents != nil && !s.serviceClosing
		s.mu.Unlock()
	}
	ids := projects.DevelopmentWorkers()
	if ready {
		return WorkerAgentCatalog{Items: probeWorkerAgents(ctx, ids, s.shell, "", s.stateDir)}
	}
	items := make([]WorkerAgentCatalogItem, len(ids))
	for i, id := range ids {
		items[i] = WorkerAgentCatalogItem{ID: id, Name: workerAgentNames[id].display, Reason: "runtime_unavailable"}
	}
	return WorkerAgentCatalog{Items: items}
}

// Probe only the eligible subset of the fixed registry. Slow shell startup
// should cost one timeout for the whole list. Keep the stable routing order.
func probeWorkerAgents(ctx context.Context, ids []string, shell, repo, stateDir string) []WorkerAgentCatalogItem {
	items := make([]WorkerAgentCatalogItem, len(ids))
	var probes sync.WaitGroup
	for i, id := range ids {
		probes.Go(func() {
			cli, err := resolveWorkerAgent(ctx, id, shell, repo, stateDir)
			item := WorkerAgentCatalogItem{ID: id, Name: cli.name}
			if err != nil {
				item.Reason = err.Error()
			} else {
				item.Available = true
				item.Version = cli.version
				item.TaskMode = cli.taskMode()
			}
			items[i] = item
		})
	}
	probes.Wait()
	return items
}

type boundedProbeOutput struct{ buffer bytes.Buffer }

func (output *boundedProbeOutput) Write(data []byte) (int, error) {
	size := len(data)
	output.buffer.Write(data[:min(size, 65536-output.buffer.Len())])
	return size, nil
}

// workerCLI resolves the Environment shell, not the command it will run.
// A user function or alias need not have an executable of the same name.
func workerCLI(id, shell, repo string) (workerAgentCLI, error) {
	cli := workerAgentCLI{id: id, name: workerAgentNames[id].display}
	if cli.command() == "" || !cli.supportsDevelopment() || (runtime.GOOS != "linux" && runtime.GOOS != "darwin") {
		return cli, errors.New("unsupported_adapter")
	}
	if shell == "" {
		shell = strings.TrimSpace(os.Getenv("SHELL"))
	}
	if shell == "" {
		shell = "/bin/bash"
	}
	path, err := exec.LookPath(shell)
	if err != nil || !filepath.IsAbs(path) {
		return cli, errors.New("probe_failed")
	}
	switch filepath.Base(path) {
	case "bash", "zsh", "sh", "dash", "ksh", "fish":
	default:
		return cli, errors.New("unsupported_adapter")
	}
	// Check both the path and its target. Keep the original shell name because
	// shells can use argv[0] to choose their startup behavior.
	for _, file := range []string{path, cli.command()} {
		candidate, err := exec.LookPath(file)
		if err != nil {
			if errors.Is(err, exec.ErrDot) {
				return cli, errors.New("untrusted_executable")
			}
			continue
		}
		real, err := filepath.EvalSymlinks(candidate)
		if err != nil || !filepath.IsAbs(candidate) || insideWorkerRepository(repo, candidate) || insideWorkerRepository(repo, real) {
			return cli, errors.New("untrusted_executable")
		}
	}
	cli.shell = path
	return cli, nil
}

func resolveWorkerAgent(ctx context.Context, id, shell, repo, stateDir string) (workerAgentCLI, error) {
	if id == projects.NativeWorker {
		return workerAgentCLI{id: id, name: workerAgentNames[id].display, version: "native"}, nil
	}
	cli, err := workerCLI(id, shell, repo)
	if err != nil {
		return cli, err
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	dir, err := workerPrivateDir(stateDir, "probe-")
	if err != nil {
		return cli, errors.New("probe_failed")
	}
	defer os.RemoveAll(dir)
	// The same shell profile must supply the version, catalog and assignment.
	cmd := cli.process(ctx, []string{"--version"}, dir, "", repo)
	var output boundedProbeOutput
	cmd.Stdout = &output
	err = cmd.Run()
	cli.version = strings.TrimSpace(output.buffer.String())
	if cmd.ProcessState != nil && cmd.ProcessState.ExitCode() == 127 {
		return cli, errors.New("not_installed")
	}
	if err != nil || cli.version == "" || len(cli.version) > 128 || strings.ContainsAny(cli.version, "\r\n\x00") {
		return cli, errors.New("probe_failed")
	}
	return cli, nil
}

func workerPrivateDir(stateDir, prefix string) (string, error) {
	if !filepath.IsAbs(stateDir) {
		return "", errors.New("worker storage unavailable")
	}
	root := filepath.Join(storagecontract.LocationPath(stateDir, "cache"), "worker-agents")
	if err := os.MkdirAll(root, 0700); err != nil {
		return "", err
	}
	// Keep the checked working directory identical to the shell's physical path
	// even when the Environment state root is a symlink.
	physical, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", err
	}
	return os.MkdirTemp(physical, prefix)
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
