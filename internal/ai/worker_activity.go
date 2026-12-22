package ai

import (
	"context"
	"encoding/json"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/toolnames"
	"github.com/floegence/redeven/internal/projects"
)

// Keep the report, model-visible receipts and optional progress independent.
// IDs correlate updates within one process and never leave the observer.
const workerActivityLimit = 96

type workerActivity struct {
	mu      sync.Mutex
	keys    []string
	view    projects.WorkerActivity
	changed func()
}

type workerOutputPage struct {
	flruntime.HostWorkOutputChunkPage
	Activity *projects.WorkerActivity `json:"activity,omitempty"`
}

var workerToolName = regexp.MustCompile(`^[a-zA-Z0-9_.:-]{1,80}$`)
var workerSensitive = regexp.MustCompile(`(?i)(?:\b\w*_(?:TOKEN|PASSWORD|SECRET|KEY)\b|\b(?:password|passwd|token|secret|cookie|credentials?|authorization|bearer|private[ _-]?key|api[ _-]?key)\b|(?:token|secret|password|key)["']?\s*[:=]|(?:gh[pousr]_|github_pat_|sk-|AKIA|xox[baprs]-)[a-zA-Z0-9_-]+|://[^\s/]+@|-----BEGIN |[\x00-\x08\x0b\x0c\x0e-\x1f\x7f])`)

// Drop credential-shaped fields as a whole. Never serialize general tool
// arguments, file contents, provider diagnostics, stdin or thinking blocks.
func workerDisplayText(value string, limit int) (string, bool) {
	if value == "" {
		return "", false
	}
	if !utf8.ValidString(value) || len(value) > 256<<10 || workerSensitive.MatchString(value) || diagnosticSecretPattern.MatchString(value) {
		return "", true
	}
	if len(value) <= limit {
		return value, false
	}
	return strings.Clone(workerBoundedText(value, limit)), true
}

type workerStepEvent struct {
	key, tool, state, detail, output string
	exit                             *int
	clipped, verifier                bool
}

func workerStepKind(tool string) string {
	switch strings.ToLower(tool) {
	case "bash", "shell", "run_command", toolnames.CommandRun, "command_execution", "verification":
		return "command"
	case "read", "view_file", "file_read", "file_read_many":
		return "read"
	case "write", "write_to_file", "file_write":
		return "write"
	case "edit", "file_change", "file_apply_patch", "apply_patch", "multiedit", "replace_file_content", "multi_replace_file_content":
		return "edit"
	case "search", "glob", "grep", "web_search", "file_search", "path_find", "grep_search":
		return "search"
	}
	return "tool"
}

func (a *workerActivity) observe(e workerStepEvent) {
	if a == nil || e.key == "" || len(e.key) > 256 || strings.ContainsRune(e.key, 0) {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if e.verifier {
		e.key = "\x00verification"
	} else if e.tool == "verification" {
		return
	}
	i := slices.Index(a.keys, e.key)
	var step projects.WorkerStep
	if i >= 0 {
		step = a.view.Steps[i]
		if step.State != "running" || e.tool != "" && e.tool != step.Tool {
			return
		}
	} else {
		if !workerToolName.MatchString(e.tool) || workerSensitive.MatchString(e.tool) {
			return
		}
		if len(a.keys) == workerActivityLimit {
			a.keys = slices.Delete(a.keys, 0, 1)
			a.view.Steps = slices.Delete(a.view.Steps, 0, 1)
			a.view.Omitted++
		}
		i = len(a.keys)
		step = projects.WorkerStep{Seq: a.view.Omitted + i + 1, Tool: e.tool, Kind: workerStepKind(e.tool)}
		a.keys = append(a.keys, e.key)
		a.view.Steps = append(a.view.Steps, projects.WorkerStep{})
	}
	step.State = e.state
	if e.detail != "" {
		switch step.Kind {
		case "command":
			detail, clipped := workerDisplayText(e.detail, 640)
			step.Detail = detail
			step.Clipped = step.Clipped || clipped
		case "read", "write", "edit", "search":
			step.Detail, step.Clipped = workerDisplayText(strings.Clone(filepath.Base(e.detail)), 200)
		}
	}
	if step.Kind == "command" {
		if step.Detail == "" {
			step.Output = ""
		} else if e.output != "" {
			output, clipped := workerDisplayText(e.output, 256<<10)
			if len(output) > 2048 {
				output = output[len(output)-2048:]
				for !utf8.RuneStart(output[0]) {
					output = output[1:]
				}
				clipped = true
			}
			step.Output = strings.Clone(output)
			step.Clipped = step.Clipped || clipped
		}
		if e.exit != nil {
			step.ExitCode = e.exit
			if *e.exit != 0 {
				step.State = "failed"
			}
		}
	}
	step.Clipped = step.Clipped || e.clipped
	if step == a.view.Steps[i] {
		return
	}
	a.view.Steps[i] = step
	if a.changed != nil {
		a.changed()
	}
}

func (a *workerActivity) snapshot() *projects.WorkerActivity {
	if a == nil {
		return nil
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if len(a.view.Steps) == 0 {
		return nil
	}
	return &projects.WorkerActivity{Steps: slices.Clone(a.view.Steps), Omitted: a.view.Omitted}
}

func (m *workerAgentManager) retainActivity(process *workerAgentProcess) {
	snapshot := process.activity.snapshot()
	if snapshot == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	if err := m.store.SaveWorkerActivity(ctx, process.workID, snapshot); err != nil && m.logger != nil {
		m.logger.Error("Worker activity could not be retained", "work_id", process.workID)
	}
}

// Read only the fields used for display from known tool contracts.
func workerStepDetail(tool string, raw json.RawMessage) string {
	var input map[string]json.RawMessage
	if json.Unmarshal(raw, &input) != nil {
		return ""
	}
	fields := []string{"file_path", "path", "filePath", "TargetFile", "AbsolutePath"}
	if workerStepKind(tool) == "command" {
		fields = []string{"command", "CommandLine"}
	}
	for _, key := range fields {
		var value string
		if json.Unmarshal(input[key], &value) == nil && value != "" {
			return value
		}
	}
	return ""
}
