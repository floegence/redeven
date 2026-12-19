package ai

import (
	"bytes"
	"encoding/json"
	"io"
	"strings"
	"unicode/utf8"
)

type workerJSONOutput struct {
	worker                 string
	answer                 io.Writer
	result                 string
	line                   []byte
	failed, finished, text bool
}

func (output *workerJSONOutput) Write(data []byte) (int, error) {
	size := len(data)
	for len(data) > 0 && !output.failed {
		chunk, rest, complete := data, []byte(nil), false
		if output.worker != "claude_code" {
			chunk, rest, complete = bytes.Cut(data, []byte{'\n'})
		}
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

// Keep native tool events private. Only the terminal answer is a report.
func (output *workerJSONOutput) event(line []byte) {
	if output.finished || !utf8.Valid(line) {
		output.failed = true
		return
	}
	switch output.worker {
	case "antigravity":
		var event struct {
			Event  string
			Result struct{ Status, Response, Error string }
		}
		if json.Unmarshal(line, &event) != nil || event.Event == "" || event.Event == "error" {
			output.failed = true
			return
		}
		if event.Event == "result" {
			output.finished = true
			output.failed = event.Result.Status != "SUCCESS" || event.Result.Error != ""
			output.result = event.Result.Response
		}
	case "claude_code":
		var event struct {
			Type, Subtype, Result string
			IsError               *bool `json:"is_error"`
		}
		output.finished = true
		output.failed = json.Unmarshal(line, &event) != nil || event.Type != "result" || event.Subtype != "success" || event.IsError == nil || *event.IsError
		output.result = event.Result
	case "opencode":
		output.openCodeEvent(line)
	default:
		output.failed = true
	}
}

func (output *workerJSONOutput) openCodeEvent(line []byte) {
	var event struct {
		Type string                        `json:"type"`
		Part struct{ Text, Reason string } `json:"part"`
	}
	if json.Unmarshal(line, &event) != nil {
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
		if !output.finished {
			output.text = false
		}
	case "error":
		output.failed = true
	}
}

func (output *workerJSONOutput) completed() bool {
	// Claude prints a single JSON document. The other protocols use NDJSON.
	if output.worker == "claude_code" && !output.failed && len(output.line) > 0 {
		output.event(output.line)
		output.line = nil
	}
	if len(output.line) != 0 || output.failed || !output.finished {
		return false
	}
	if output.worker != "opencode" && !output.text && strings.TrimSpace(output.result) != "" {
		_, err := io.WriteString(output.answer, output.result)
		output.text = err == nil
	}
	return output.text
}
