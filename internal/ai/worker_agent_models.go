package ai

import (
	"bufio"
	"bytes"
	"context"
	"embed"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

// Build the SDK with the Runtime assets. Source-only Go builds contain the
// entry point, but must never resolve packages from a user's working directory.
//
//go:embed worker_models/*.mjs
var workerModelScripts embed.FS

var errWorkerModel = errors.New("Task Worker model unavailable. Check the Worker model in Project settings.")

// Redi uses the authenticated Environment model directory, including desktop
// and platform selections. Never resolve a model directory through a CLI.
func (s *Service) ProjectRediModels(ctx context.Context, meta *session.Meta) ([]string, error) {
	catalog, err := s.ListModelsForSession(ctx, meta)
	if err != nil {
		return nil, err
	}
	ids := []string{}
	for _, model := range catalog.Models {
		if projects.ValidWorkerModel(projects.NativeWorker, model.ID) {
			ids = append(ids, model.ID)
		}
	}
	slices.Sort(ids)
	return slices.Compact(ids), nil
}

// ProjectWorkerModels lists development models for an interactive settings request.
// Pass IDs across the API boundary, never CLI configuration or provider metadata.
func (s *Service) ProjectWorkerModels(ctx context.Context, worker string) ([]string, error) {
	s.mu.Lock()
	ready := s.workerAgents != nil && !s.serviceClosing
	s.mu.Unlock()
	if !ready || !(workerAgentCLI{id: worker}).supportsDevelopment() {
		return nil, ErrDeliveryWorker
	}
	cli, err := workerCLI(worker, s.shell, "")
	if err != nil {
		return nil, err
	}
	return workerModels(ctx, cli, s.stateDir, "")
}

func workerModels(ctx context.Context, cli workerAgentCLI, stateDir, repo string) ([]string, error) {
	dir, err := workerPrivateDir(stateDir, "models-")
	if err != nil {
		return nil, errWorkerModel
	}
	defer os.RemoveAll(dir)
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	var args []string
	var cmd *exec.Cmd
	var script []byte
	switch cli.id {
	case "codex":
		args = []string{"--no-daemon", "app-server", "--listen", "stdio://"}
	case "claude_code":
		node, err := exec.LookPath("node")
		if err != nil || !filepath.IsAbs(node) || insideWorkerRepository(repo, node) {
			return nil, errWorkerModel
		}
		script, err = workerModelScripts.ReadFile("worker_models/claude.bundle.mjs")
		if err != nil {
			return nil, errWorkerModel
		}
		argv := append([]string{"--input-type=module", "-", "/bin/sh"}, cli.invocation(dir, "", repo)...)
		cmd = workerCommandProcess(ctx, node, argv, dir, workerAgentEnvironment(os.Environ(), repo))
	case "antigravity":
		args = []string{"models"}
	case "opencode":
		args = []string{"models", "--standalone"}
	case "pi":
		args = []string{"--mode", "rpc"}
	default:
		return nil, errWorkerModel
	}
	if cmd == nil {
		cmd = cli.process(ctx, args, dir, "", repo)
	}
	var input io.WriteCloser
	if script != nil {
		cmd.Stdin = bytes.NewReader(script)
	} else if cli.id == "pi" || cli.id == "codex" {
		input, err = cmd.StdinPipe()
		if err != nil {
			return nil, errWorkerModel
		}
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		return nil, errWorkerModel
	}
	if err = cmd.Start(); err != nil {
		return nil, errWorkerModel
	}
	stop := context.AfterFunc(ctx, func() { _ = output.Close() })
	defer stop()
	reader := &io.LimitedReader{R: output, N: 8 << 20}
	var models []string
	switch cli.id {
	case "codex":
		models, err = codexModels(json.NewEncoder(input), json.NewDecoder(reader))
	case "pi":
		models, err = piModels(input, json.NewDecoder(reader))
	case "claude_code":
		models, err = claudeModels(reader)
	case "opencode", "antigravity":
		lines := bufio.NewScanner(reader)
		for lines.Scan() {
			id := lines.Text()
			if cli.id == "antigravity" {
				// agy models documents one slug and a display name per row.
				fields := strings.Fields(id)
				if len(fields) == 0 {
					continue
				}
				if len(fields) < 2 {
					err = errWorkerModel
					break
				}
				id = fields[0]
			}
			if !projects.ValidWorkerModel(cli.id, id) {
				err = errWorkerModel
				break
			}
			models = append(models, id)
		}
		if lines.Err() != nil {
			err = errWorkerModel
		}
	}
	if input != nil {
		_ = input.Close()
	}
	if err != nil {
		cancel()
	} else {
		_, err = io.Copy(io.Discard, reader)
	}
	if waitErr := cmd.Wait(); err != nil || waitErr != nil || reader.N == 0 || ctx.Err() != nil {
		return nil, errWorkerModel
	}
	slices.Sort(models)
	return slices.Compact(models), nil
}

func claudeModels(output io.Reader) ([]string, error) {
	data, err := io.ReadAll(output)
	var ids []string
	if err != nil || json.Unmarshal(data, &ids) != nil || ids == nil {
		return nil, errWorkerModel
	}
	for _, id := range ids {
		if !projects.ValidWorkerModel("claude_code", id) {
			return nil, errWorkerModel
		}
	}
	return ids, nil
}

func codexModels(send *json.Encoder, receive *json.Decoder) ([]string, error) {
	rpc := func(id int, method string, params any, result any) error {
		if err := send.Encode(map[string]any{"id": id, "method": method, "params": params}); err != nil {
			return err
		}
		for {
			var reply struct {
				ID     *int
				Result json.RawMessage
				Method string
			}
			if err := receive.Decode(&reply); err != nil {
				return err
			}
			if reply.ID == nil && reply.Method != "" {
				continue
			}
			if reply.ID == nil || *reply.ID != id || len(reply.Result) == 0 || string(reply.Result) == "null" {
				return errWorkerModel
			}
			return json.Unmarshal(reply.Result, result)
		}
	}
	info := map[string]string{"name": "redeven", "title": "Redeven", "version": "1"}
	if err := rpc(1, "initialize", map[string]any{"clientInfo": info}, &struct{}{}); err != nil {
		return nil, err
	}
	if err := send.Encode(map[string]string{"method": "initialized"}); err != nil {
		return nil, err
	}
	params := map[string]any{"includeHidden": false, "limit": 50}
	var models []string
	for id := 2; id < 66; id++ {
		var page struct {
			Data []struct {
				Model  string
				Hidden bool
			}
			NextCursor string
		}
		if err := rpc(id, "model/list", params, &page); err != nil || page.Data == nil {
			return nil, errWorkerModel
		}
		for _, model := range page.Data {
			if !model.Hidden && projects.ValidWorkerModel("codex", model.Model) {
				models = append(models, model.Model)
			}
		}
		if page.NextCursor == "" {
			return models, nil
		}
		params["cursor"] = page.NextCursor
	}
	return nil, errWorkerModel
}

func piModels(input io.Writer, receive *json.Decoder) ([]string, error) {
	if err := json.NewEncoder(input).Encode(map[string]string{"id": "1", "type": "get_available_models"}); err != nil {
		return nil, err
	}
	for {
		var reply struct {
			Type, Command, ID, Method string
			Success                   bool
			Data                      struct {
				Models []struct{ Provider, ID string }
			}
		}
		if err := receive.Decode(&reply); err != nil {
			return nil, err
		}
		if piNeedsInput(reply.Type, reply.Method) {
			return nil, errWorkerInputRequired
		}
		if reply.Type != "response" {
			continue
		}
		if reply.ID != "1" || reply.Command != "get_available_models" || !reply.Success || reply.Data.Models == nil {
			return nil, errWorkerModel
		}
		var models []string
		for _, model := range reply.Data.Models {
			id := model.Provider + "/" + model.ID
			if !strings.Contains(model.Provider, "/") && projects.ValidWorkerModel("pi", id) {
				models = append(models, id)
			}
		}
		return models, nil
	}
}

func workerModelInvocation(cli workerAgentCLI, model string) ([]string, error) {
	args, err := workerAgentInvocation(cli)
	if err != nil || model == "" {
		return args, err
	}
	if !projects.ValidWorkerModel(cli.id, model) {
		return nil, errWorkerModel
	}
	switch cli.id {
	case "codex":
		return slices.Insert(args, len(args)-1, "--model", model), nil
	case "opencode", "claude_code", "antigravity":
		return append(args, "--model", model), nil
	case "pi":
		// The RPC session selects the exact model before the first prompt.
		return args, nil
	}
	return nil, errWorkerModel
}
