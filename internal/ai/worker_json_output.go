package ai

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

type workerJSONOutput struct {
	worker                 string
	activity               *workerActivity
	resultDir              string
	stream, discard        bool
	answer                 io.Writer
	result                 string
	line                   []byte
	failed, finished, text bool
}

func (output *workerJSONOutput) Write(data []byte) (int, error) {
	size := len(data)
	for len(data) > 0 && !output.failed {
		chunk, rest, complete := data, []byte(nil), false
		if output.worker != "claude_code" || output.stream {
			chunk, rest, complete = bytes.Cut(data, []byte{'\n'})
		}
		if !output.discard && len(output.line)+len(chunk) > workerAgentMaxOutputBytes {
			prefix := output.line
			if len(prefix) < 1024 {
				prefix = append(prefix, chunk[:min(1024, len(chunk))]...)
			}
			if output.worker != "codex" && !largeToolEvent(output.worker, prefix) {
				output.failed = true
				break
			}
			output.discard = true
			output.line = nil
		}
		if output.discard {
			output.discard = !complete
			data = rest
			continue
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

// Only a recognized optional envelope can bypass the message size guard.
func largeToolEvent(worker string, prefix []byte) bool {
	d := json.NewDecoder(bytes.NewReader(prefix))
	open, _ := d.Token()
	key, _ := d.Token()
	value, _ := d.Token()
	if open != json.Delim('{') {
		return false
	}
	switch worker {
	case "antigravity":
		return key == "event" && value == "step_update"
	case "pi":
		return key == "type" && (value == "tool_execution_start" || value == "tool_execution_update" || value == "tool_execution_end")
	case "opencode":
		return key == "type" && value == "tool_use"
	case "claude_code":
		return key == "type" && (value == "assistant" || value == "user")
	}
	return false
}

// Decode progress independently of result fields. Unknown notifications never
// become reports. Missing, duplicate or invalid terminal answers still fail.
func (output *workerJSONOutput) event(line []byte) {
	var header struct{ Type, Event json.RawMessage }
	if !utf8.Valid(line) || json.Unmarshal(line, &header) != nil {
		output.failed = output.worker != "codex"
		return
	}
	var kind string
	field := header.Type
	if output.worker == "antigravity" {
		field = header.Event
	}
	_ = json.Unmarshal(field, &kind)
	if output.worker == "codex" {
		output.activity.codexEvent(kind, line)
		return
	}
	if kind == "error" || kind == "" {
		output.failed = true
		return
	}
	switch output.worker {
	case "antigravity":
		if kind != "result" {
			if kind == "step_update" {
				output.activity.antigravityEvent(line)
			}
			return
		}
		var event struct {
			Result struct{ Status, Response, Error string }
		}
		output.failed = output.finished || json.Unmarshal(line, &event) != nil || event.Result.Status != "SUCCESS" || event.Result.Error != ""
		output.finished = true
		output.result = event.Result.Response
	case "claude_code":
		if output.stream && kind != "result" {
			output.activity.claudeEvent(kind, line)
			return
		}
		var event struct {
			Subtype, Result string
			IsError         *bool `json:"is_error"`
		}
		output.failed = output.finished || kind != "result" || json.Unmarshal(line, &event) != nil || event.Subtype != "success" || event.IsError == nil || *event.IsError
		output.finished = true
		output.result = event.Result
	case "opencode":
		switch kind {
		case "tool_use":
			output.activity.openCodeEvent(line)
		case "text", "step_finish":
			if output.finished {
				output.failed = true
				return
			}
			output.openCodeEvent(line)
		}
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
	}
}

func (output *workerJSONOutput) completed() bool {
	if output.worker == "codex" {
		if output.resultDir == "" {
			return false
		}
		name := filepath.Join(output.resultDir, "report")
		info, err := os.Lstat(name)
		if err != nil || !info.Mode().IsRegular() || info.Size() > workerAgentMaxOutputBytes {
			return false
		}
		file, err := os.Open(name)
		if err != nil {
			return false
		}
		defer file.Close()
		if opened, err := file.Stat(); err != nil || !os.SameFile(info, opened) {
			return false
		}
		data, err := io.ReadAll(io.LimitReader(file, workerAgentMaxOutputBytes+1))
		if err != nil || !utf8.Valid(data) || len(data) > workerAgentMaxOutputBytes || len(bytes.TrimSpace(data)) == 0 {
			return false
		}
		_, err = output.answer.Write(data)
		return err == nil
	}
	// Claude also supports a single JSON document.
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
