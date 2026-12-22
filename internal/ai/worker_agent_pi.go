package ai

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os/exec"
	"strings"
	"time"
)

var errWorkerInputRequired = errors.New("Pi requested interactive input. Review the request in the CLI. Redeven did not respond or retry.")

// Pi RPC sends notifications and blocking dialogs on the same channel.
func piNeedsInput(kind, method string) bool {
	if kind != "extension_ui_request" {
		return false
	}
	switch method {
	case "notify", "setStatus", "setWidget", "setTitle", "set_editor_text":
		return false
	}
	return true
}

type piDialogue struct {
	activity *workerActivity
	input    io.WriteCloser
	output   *bufio.Scanner
}

func preparePiDialogue(cmd *exec.Cmd) (*piDialogue, error) {
	input, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		input.Close()
		return nil, err
	}
	scanner := bufio.NewScanner(output)
	scanner.Buffer(nil, 2<<20)
	// A large tool update must not hide a later RPC result or dialog.
	dropping := false
	scanner.Split(func(data []byte, atEOF bool) (int, []byte, error) {
		if dropping || len(data) >= 1<<20 && !bytes.Contains(data, []byte{'\n'}) && largeToolEvent("pi", data) {
			if i := bytes.IndexByte(data, '\n'); i >= 0 {
				dropping = false
				return i + 1, nil, nil
			}
			dropping = true
			return len(data), nil, nil
		}
		return bufio.ScanLines(data, atEOF)
	})
	return &piDialogue{input: input, output: scanner}, nil
}

func (dialogue *piDialogue) finish(cmd *exec.Cmd, success bool) error {
	dialogue.input.Close()
	if !success {
		_ = terminateWorkerProcessGroup(cmd)
	}
	timer := time.AfterFunc(2*time.Second, func() { _ = terminateWorkerProcessGroup(cmd) })
	defer timer.Stop()
	return cmd.Wait()
}

// set_model uses an exact provider/ID. Pi's CLI --model flag also accepts
// fuzzy matches, which could silently substitute a different approved model.
func (dialogue *piDialogue) selectModel(model string) error {
	provider, id, _ := strings.Cut(model, "/")
	if err := json.NewEncoder(dialogue.input).Encode(map[string]string{"type": "set_model", "id": "model", "provider": provider, "modelId": id}); err != nil {
		return errWorkerModel
	}
	for dialogue.output.Scan() {
		var event struct {
			Type, ID, Command, Method string
			Success                   bool
			Data                      json.RawMessage
		}
		if json.Unmarshal(dialogue.output.Bytes(), &event) != nil {
			return errWorkerModel
		}
		if piNeedsInput(event.Type, event.Method) {
			return errWorkerInputRequired
		}
		if event.Type != "response" {
			continue
		}
		var selected struct{ Provider, ID string }
		if !event.Success || event.ID != "model" || event.Command != "set_model" || json.Unmarshal(event.Data, &selected) != nil || selected.Provider != provider || selected.ID != id {
			return errWorkerModel
		}
		return nil
	}
	return errWorkerModel
}

func (dialogue *piDialogue) run(ctx context.Context, cmd *exec.Cmd, request workerAgentStartRequest, capture *workerAgentOutputCapture) (err error) {
	// A forced shutdown after an RPC rejection must not replace the rejection
	// with a misleading signal interruption.
	defer func() {
		if waitErr := dialogue.finish(cmd, err == nil); err == nil || errors.Is(waitErr, exec.ErrWaitDelay) {
			err = waitErr
		}
	}()
	if request.WorkerModel != "" {
		if err := dialogue.selectModel(request.WorkerModel); err != nil {
			return err
		}
	}
	dialogue.activity = capture.activity
	answer, err := dialogue.prompt(ctx, buildWorkerAgentPrompt(request))
	if err != nil {
		return err
	}
	_, err = io.WriteString(capture, answer)
	return err
}

func (dialogue *piDialogue) prompt(ctx context.Context, message string) (string, error) {
	const id = "1"
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if err := json.NewEncoder(dialogue.input).Encode(map[string]string{"type": "prompt", "id": id, "message": message}); err != nil {
		return "", errors.New("Pi could not receive the prompt")
	}
	var answer strings.Builder
	var accepted, settled, finished bool
	for dialogue.output.Scan() {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		var header struct{ Type string }
		if json.Unmarshal(dialogue.output.Bytes(), &header) == nil {
			switch header.Type {
			case "tool_execution_start", "tool_execution_update", "tool_execution_end":
				dialogue.activity.piEvent(header.Type, dialogue.output.Bytes())
				continue
			case "response", "message_end", "agent_end", "agent_settled", "extension_ui_request":
			default:
				continue
			}
		}
		var event struct {
			Type, ID, Command, Method   string
			Success, Aborted, WillRetry bool
			Data                        struct{ Disposition string }
			Message                     struct {
				Role, StopReason string
				Content          json.RawMessage
			}
		}
		if err := json.Unmarshal(dialogue.output.Bytes(), &event); err != nil {
			return "", errors.New("Pi returned an invalid RPC event")
		}
		switch event.Type {
		case "response":
			if event.ID != id || event.Command != "prompt" || !event.Success || event.Data.Disposition != "started" || accepted {
				return "", errors.New("Pi did not start the requested assignment")
			}
			accepted = true
		case "message_end":
			if event.Message.Role != "assistant" {
				continue
			}
			// The latest assistant message supersedes an earlier run. Pi
			// may recover, retry or process a follow-up before agent_settled.
			answer.Reset()
			finished = false
			if event.Message.StopReason != "stop" {
				continue
			}
			var blocks []struct{ Type, Text string }
			if json.Unmarshal(event.Message.Content, &blocks) != nil {
				return "", errors.New("Pi returned invalid assistant content")
			}
			for _, block := range blocks {
				if block.Type == "text" {
					answer.WriteString(block.Text)
				}
			}
			finished = true
		case "agent_end":
			if event.WillRetry {
				finished = false
			}
		case "agent_settled":
			if event.Aborted || !finished || settled || strings.TrimSpace(answer.String()) == "" {
				return "", errors.New("Pi stopped without a confirmed answer")
			}
			settled = true
		case "extension_ui_request":
			if piNeedsInput(event.Type, event.Method) {
				return "", errWorkerInputRequired
			}
		}
		if accepted && settled {
			return answer.String(), nil
		}
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	return "", errors.New("Pi closed its RPC stream before the answer was confirmed")
}
