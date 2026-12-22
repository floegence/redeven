package ai

import (
	"encoding/json"
	"strconv"
	"strings"
)

// Native event payloads are optional. Decode them separately from protocol
// control messages so an evolving tool shape cannot invalidate an answer.
func (a *workerActivity) codexEvent(kind string, data []byte) {
	if kind != "item.started" && kind != "item.updated" && kind != "item.completed" {
		return
	}
	var event struct {
		Item struct {
			ID, Type, Command string
			Output            string `json:"aggregated_output"`
			ExitCode          *int   `json:"exit_code"`
			Status            string
			Changes           []struct{ Path string }
		}
	}
	if json.Unmarshal(data, &event) != nil {
		return
	}
	item := event.Item
	step := workerStepEvent{key: item.ID, tool: item.Type, state: "running"}
	switch item.Type {
	case "command_execution":
		step.detail = item.Command
		step.output = item.Output
	case "file_change":
		if len(item.Changes) == 1 {
			step.detail = item.Changes[0].Path
		}
	case "web_search", "mcp_tool_call":
	default:
		return
	}
	if kind == "item.completed" {
		step.exit = item.ExitCode
		switch item.Status {
		case "failed", "declined":
			step.state = "failed"
		case "completed":
			step.state = "completed"
		default:
			step.state = "finished"
		}
	}
	a.observe(step)
}

type workerContent struct{ Type, Text string }

func workerTextBlocks(content []workerContent) string {
	var text []string
	for _, b := range content {
		if b.Type == "text" {
			text = append(text, b.Text)
		}
	}
	return strings.Join(text, "\n")
}

func (a *workerActivity) piEvent(kind string, data []byte) {
	var event struct {
		ToolCallID, ToolName  string
		Args                  json.RawMessage
		PartialResult, Result struct{ Content []workerContent }
		IsError               *bool
	}
	if json.Unmarshal(data, &event) != nil {
		return
	}
	step := workerStepEvent{key: event.ToolCallID, tool: event.ToolName, state: "running", detail: workerStepDetail(event.ToolName, event.Args)}
	switch kind {
	case "tool_execution_update":
		step.output = workerTextBlocks(event.PartialResult.Content)
	case "tool_execution_end":
		step.output = workerTextBlocks(event.Result.Content)
		step.state = "finished"
		if event.IsError != nil {
			step.state = "completed"
			if *event.IsError {
				step.state = "failed"
			}
		}
	}
	a.observe(step)
}

func (a *workerActivity) claudeEvent(kind string, data []byte) {
	if kind != "assistant" && kind != "user" {
		return
	}
	var event struct {
		Message struct {
			Content []struct {
				Type, Name, ID string
				Input, Content json.RawMessage
				ToolUseID      string `json:"tool_use_id"`
				Error          bool   `json:"is_error"`
			}
		}
	}
	if json.Unmarshal(data, &event) != nil {
		return
	}
	for _, block := range event.Message.Content {
		if kind == "assistant" && block.Type == "tool_use" {
			a.observe(workerStepEvent{key: block.ID, tool: block.Name, detail: workerStepDetail(block.Name, block.Input), state: "running"})
		}
		if kind == "user" && block.Type == "tool_result" {
			step := workerStepEvent{key: block.ToolUseID, state: "completed"}
			if block.Error {
				step.state = "failed"
			}
			if json.Unmarshal(block.Content, &step.output) != nil {
				var blocks []workerContent
				if json.Unmarshal(block.Content, &blocks) == nil {
					step.output = workerTextBlocks(blocks)
				}
			}
			a.observe(step)
		}
	}
}

func (a *workerActivity) openCodeEvent(data []byte) {
	var event struct {
		Part struct {
			Tool, CallID, ID string
			State            struct {
				Status, Output string
				Input          json.RawMessage
				Metadata       struct{ Exit *int }
			}
		}
	}
	if json.Unmarshal(data, &event) != nil {
		return
	}
	p := event.Part
	if p.CallID == "" {
		p.CallID = p.ID
	}
	step := workerStepEvent{key: p.CallID, tool: p.Tool, detail: workerStepDetail(p.Tool, p.State.Input), output: p.State.Output}
	switch p.State.Status {
	case "running":
		step.state = "running"
	case "completed":
		step.state = "completed"
		step.exit = p.State.Metadata.Exit
	case "error":
		step.state = "failed"
	default:
		return
	}
	a.observe(step)
}

func (a *workerActivity) antigravityEvent(data []byte) {
	var event struct {
		Step struct {
			Index *int   `json:"step_index"`
			Type  string `json:"step_type"`
			Tool  string `json:"tool_name"`
			State string
			Info  struct {
				Parameters, Error json.RawMessage
				Output            string
			} `json:"tool_info"`
		} `json:"step_update"`
	}
	if json.Unmarshal(data, &event) != nil {
		return
	}
	p := event.Step
	if p.Index == nil || *p.Index < 0 || p.Type != "tool" {
		return
	}
	step := workerStepEvent{key: strconv.Itoa(*p.Index), tool: p.Tool, state: "running", detail: workerStepDetail(p.Tool, p.Info.Parameters), output: p.Info.Output}
	switch p.State {
	case "ACTIVE":
	case "DONE":
		step.state = "completed"
		if len(p.Info.Error) > 0 && string(p.Info.Error) != "null" {
			step.state = "failed"
		}
	default:
		return
	}
	a.observe(step)
}
