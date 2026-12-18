package ai

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/projects"
)

var errWorkerModel = errors.New("task Worker model unavailable; refresh the model list in Project settings")

// ProjectWorkerModels lists development models for an interactive settings request.
// Pass IDs across the API boundary, never CLI configuration or provider metadata.
func (s *Service) ProjectWorkerModels(ctx context.Context, worker string) ([]string, error) {
	s.mu.Lock()
	ready := s.workerAgents != nil && !s.serviceClosing
	s.mu.Unlock()
	if !ready || !(workerAgentCLI{id: worker}).usesCommandProtocol() {
		return nil, ErrDeliveryWorker
	}
	cli, binary, err := resolveWorkerAgent(worker, "", s.stateDir)
	if err != nil {
		return nil, err
	}
	return workerModels(ctx, cli, binary, s.stateDir, "")
}

func workerModels(ctx context.Context, cli workerAgentCLI, binary, stateDir, repo string) ([]string, error) {
	var args []string
	switch cli.id {
	case "codex":
		args = []string{"--no-daemon", "app-server", "--listen", "stdio://"}
	case "opencode":
		args = []string{"models", "--standalone"}
	case "pi":
		args = append([]string{"--mode", "rpc"}, piWorkerOptions()...)
	default:
		return nil, errWorkerModel
	}
	dir, err := workerPrivateDir(stateDir, "models-")
	if err != nil {
		return nil, errWorkerModel
	}
	defer os.RemoveAll(dir)
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	cmd := workerCommandProcess(ctx, binary, args, dir, workerAgentEnvironment(cli.id, os.Environ(), dir, repo))
	input, err := cmd.StdinPipe()
	if err != nil {
		return nil, errWorkerModel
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
	case "opencode":
		// The standalone models command emits one qualified ID per line.
		lines := bufio.NewScanner(reader)
		for lines.Scan() {
			if !projects.ValidWorkerModel(cli.id, lines.Text()) {
				err = errWorkerModel
				break
			}
			models = append(models, lines.Text())
		}
		if lines.Err() != nil {
			err = errWorkerModel
		}
	}
	_ = input.Close()
	if err != nil {
		cancel()
	} else {
		_, err = io.Copy(io.Discard, reader)
	}
	if waitErr := cmd.Wait(); err != nil || waitErr != nil || reader.N == 0 || ctx.Err() != nil {
		return nil, errWorkerModel
	}
	if cli.id == "codex" {
		models = slices.DeleteFunc(models, func(id string) bool { return !qualifiedCodexWorkerModel(cli.version, id) })
	}
	slices.Sort(models)
	return slices.Compact(models), nil
}

// model/list describes availability, but does not report the tools that exec
// exposes. Require a verified tool-free request for this CLI/model pair (see
// TestInstalledCodexModelTools). Never synthesize an entry absent from model/list.
func qualifiedCodexWorkerModel(version, model string) bool {
	switch model {
	case "gpt-5.6-luna", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-6-astra", "gpt-6-luna", "gpt-6-sol", "gpt-6.1-sol", "gpt-6.1-terra", "gpt-6.2-astra", "gpt-6.2-sol":
		return version == "codex-cli 0.172.0" || version == "codex-cli 0.177.4"
	case "gpt-6.3-astra":
		return version == "codex-cli 0.177.4"
	}
	return false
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
			Type, Command, ID string
			Success           bool
			Data              struct {
				Models []struct{ Provider, ID string }
			}
		}
		if err := receive.Decode(&reply); err != nil {
			return nil, err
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
	case "opencode":
		return append(args, "--model", model), nil
	case "pi":
		provider, id, _ := strings.Cut(model, "/")
		return append(args, "--provider", provider, "--model", id), nil
	}
	return nil, errWorkerModel
}
