package ai

import (
	"bytes"
	"encoding/json"
	"io"
	"strings"
)

type openCodeWorkerOutput struct {
	answer                 io.Writer
	line                   []byte
	failed, finished, text bool
}

func (output *openCodeWorkerOutput) Write(data []byte) (int, error) {
	size := len(data)
	for len(data) > 0 && !output.failed {
		chunk, rest, complete := bytes.Cut(data, []byte{'\n'})
		if len(output.line)+len(chunk) > workerAgentMaxOutputBytes {
			output.failed = true
			break
		}
		output.line = append(output.line, chunk...)
		if complete {
			output.event(output.line)
			output.line = output.line[:0]
		}
		data = rest
	}
	return size, nil
}

func (output *openCodeWorkerOutput) event(line []byte) {
	var event struct {
		Type string                        `json:"type"`
		Part struct{ Text, Reason string } `json:"part"`
	}
	if json.Unmarshal(line, &event) != nil || output.finished {
		output.failed = true
		return
	}
	switch event.Type {
	case "text":
		if strings.TrimSpace(event.Part.Text) != "" {
			if output.text {
				_, _ = io.WriteString(output.answer, "\n")
			}
			_, _ = io.WriteString(output.answer, event.Part.Text)
			output.text = true
		}
	case "step_finish":
		output.finished = event.Part.Reason == "stop"
		output.failed = !output.finished
	case "step_start", "reasoning", "retry":
	default:
		output.failed = true
	}
}

func (output *openCodeWorkerOutput) completed() bool {
	return len(output.line) == 0 && !output.failed && output.finished && output.text
}
