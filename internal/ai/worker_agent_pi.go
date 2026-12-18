package ai

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

type piDialogue struct {
	input  io.WriteCloser
	output *bufio.Scanner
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
	scanner.Buffer(nil, 1<<20)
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

func (dialogue *piDialogue) prompt(ctx context.Context, round int, message string) (string, error) {
	id := strconv.Itoa(round)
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
		var event struct {
			Type, ID, Command           string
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
				return "", errors.New("Pi did not start the requested round")
			}
			accepted = true
		case "message_end":
			if event.Message.Role != "assistant" {
				continue
			}
			if finished || event.Message.StopReason != "stop" {
				return "", errors.New("Pi did not complete its answer")
			}
			var blocks []struct{ Type, Text string }
			if json.Unmarshal(event.Message.Content, &blocks) != nil {
				return "", errors.New("Pi returned invalid assistant content")
			}
			for _, block := range blocks {
				switch block.Type {
				case "text":
					answer.WriteString(block.Text)
				case "thinking":
				default:
					return "", errors.New("Pi returned unsupported assistant content")
				}
			}
			finished = true
		case "agent_end":
			if event.WillRetry {
				return "", errors.New("Pi did not complete its answer")
			}
		case "agent_settled":
			if event.Aborted || !finished || settled || answer.Len() == 0 {
				return "", errors.New("Pi stopped without a confirmed answer")
			}
			settled = true
		case "tool_execution_start", "extension_ui_request":
			return "", errors.New("Pi requested an unsupported operation")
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
