package automation

import (
	"encoding/json"
	"net/url"
	"path/filepath"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
)

const FlowFormat = 2

// Reference contains user data, never tool authority. Fixed text is retained in
// the definition; fixed files are captured at publication. Latest paths are
// resolved and captured for each run before any task is admitted.
type Reference struct {
	ID      string `json:"id"`
	Kind    string `json:"kind"`
	Label   string `json:"label"`
	Value   string `json:"value"`
	Mode    string `json:"mode"`
	Content []byte `json:"content,omitempty"`
	Digest  string `json:"digest,omitempty"`
}
type Trigger struct {
	Input             json.RawMessage   `json:"input,omitempty"`
	Mode              string            `json:"mode"`
	Cadence           *schedule.Cadence `json:"cadence,omitempty"`
	Overlap           string            `json:"overlap"`
	Capacity          int               `json:"capacity"`
	QueueLimit        int               `json:"queue_limit"`
	MaxRuns           int               `json:"max_runs,omitempty"`
	StopAt            time.Time         `json:"stop_at,omitempty"`
	ContinueOnFailure bool              `json:"continue_on_failure,omitempty"`
}
type Loop struct {
	MaxIterations int        `json:"max_iterations"`
	Until         *Condition `json:"until,omitempty"`
}
type Wait struct {
	Mode    string `json:"mode"`
	Seconds int    `json:"seconds,omitempty"`
	Event   string `json:"event,omitempty"`
}

func (d Definition) AllNodes() []Node {
	var out []Node
	var walk func([]Node)
	walk = func(nodes []Node) {
		for _, n := range nodes {
			out = append(out, n)
			walk(n.Steps)
		}
	}
	walk(d.Nodes)
	return out
}
func (r Run) Nodes() []Node {
	if r.Definition.Format == FlowFormat {
		return r.Execution
	}
	return r.Definition.Nodes
}
func (r Run) Node(id string) (Node, bool) {
	for _, n := range r.Nodes() {
		if n.ID == id {
			return n, true
		}
	}
	return Node{}, false
}
func (d Definition) validateFlow() []ValidationIssue {
	var issues []ValidationIssue
	scope := []string{}
	add := func(id, field, code string) {
		path := append([]string{}, scope...)
		if id != "" {
			path = append(path, id)
		}
		issues = append(issues, ValidationIssue{NodePath: path, NodeID: id, Field: field, Code: code})
	}
	if d.Format != FlowFormat {
		add("", "format", "unsupported")
	}
	if strings.TrimSpace(d.Title) == "" || len(d.Title) > 240 {
		add("", "title", "required")
	}
	if strings.TrimSpace(d.Goal) == "" || len(d.Goal) > 16000 {
		add("", "goal", "required")
	}
	if d.MaxConcurrent < 1 || d.MaxConcurrent > 16 {
		add("", "max_concurrent", "bounds")
	}
	if d.TimeoutSeconds < 1 || d.TimeoutSeconds > 86400*7 {
		add("", "timeout_seconds", "bounds")
	}
	if d.OutputDirectory != "" && !filepath.IsAbs(d.OutputDirectory) {
		add("", "output_directory", "invalid")
	}
	if len(d.InputSchema) > 32768 || len(d.InputSchema) > 0 && validateSchema(d.InputSchema) != nil {
		add("", "input_schema", "invalid_json")
	}
	refs := func(id string, values []Reference) {
		seen := map[string]bool{}
		if len(values) > 32 {
			add(id, "references", "bounds")
		}
		for _, v := range values {
			if !identityPattern.MatchString(v.ID) || seen[v.ID] || strings.TrimSpace(v.Label) == "" || len(v.Label) > 240 || len(v.Value) > 65536 || len(v.Content) > 2<<20 {
				add(id, "references", "invalid")
			}
			seen[v.ID] = true
			if v.Mode != "fixed" && v.Mode != "latest" {
				add(id, "references", "invalid_mode")
			}
			switch v.Kind {
			case "text":
				if v.Mode != "fixed" {
					add(id, "references", "invalid_mode")
				}
			case "file", "directory":
				if !filepath.IsAbs(v.Value) {
					add(id, "references", "absolute_path_required")
				}
			case "url":
				u, e := url.Parse(v.Value)
				if e != nil || u.Host == "" || u.User != nil || (u.Scheme != "https" && u.Scheme != "http") {
					add(id, "references", "invalid_url")
				}
			default:
				add(id, "references", "unsupported")
			}
		}
	}
	refs("", d.References)
	refs("", d.Attachments)
	attachments := map[string]bool{}
	for _, r := range d.Attachments {
		if r.Kind != "file" || r.Mode != "fixed" {
			add("", "attachments", "unsupported")
		}
		attachments[r.ID] = true
	}
	total := 0
	var walk func([]Node, int)
	walk = func(nodes []Node, depth int) {
		if depth > 6 {
			add("", "steps", "depth")
			return
		}
		if len(nodes) == 0 {
			add("", "nodes", "required")
		}
		ids := map[string]Node{}
		for _, n := range nodes {
			if n.Origin != "" || len(n.Groups) > 0 || n.AssignedItem != nil || n.Iteration != 0 {
				add(n.ID, "configuration", "runtime_fields_forbidden")
			}
			total++
			if !identityPattern.MatchString(n.ID) {
				add(n.ID, "id", "invalid")
			}
			if _, ok := ids[n.ID]; ok {
				add(n.ID, "id", "duplicate")
			}
			ids[n.ID] = n
			if strings.TrimSpace(n.Title) == "" || len(n.Title) > 240 {
				add(n.ID, "title", "required")
			}
			if len(n.Instruction) > 16000 || len(n.Parameters) > 65536 || len(n.OutputSchema) > 32768 {
				add(n.ID, "configuration", "too_large")
			}
			if len(n.Parameters) > 0 && !json.Valid(n.Parameters) {
				add(n.ID, "parameters", "invalid_json")
			}
			if len(n.OutputSchema) > 0 && validateSchema(n.OutputSchema) != nil {
				add(n.ID, "output_schema", "invalid_json")
			}
			refs(n.ID, n.References)
			if n.Kind != "task" && (n.Model != "" || n.ReasoningLevel != "" || len(n.AttachmentIDs) > 0) {
				add(n.ID, "configuration", "unsupported")
			}
			seenAttachments := map[string]bool{}
			for _, id := range n.AttachmentIDs {
				if !attachments[id] || seenAttachments[id] {
					add(n.ID, "attachment_ids", "invalid_reference")
				}
				seenAttachments[id] = true
			}
			switch n.Kind {
			case "task":
				if strings.TrimSpace(n.Instruction) == "" && n.Tool == "" {
					add(n.ID, "instruction", "required")
				}
				if n.Tool != "" && len(n.OutputSchema) > 0 {
					add(n.ID, "output_schema", "fixed_tool_receipt")
				}
				if n.Tool != "" && (!identityPattern.MatchString(n.Tool) || !json.Valid(n.Parameters)) {
					add(n.ID, "tool", "invalid")
				}
			case "trigger":
				if depth != 0 || len(n.DependsOn) > 0 || n.Trigger == nil {
					add(n.ID, "trigger", "required")
					break
				}
				t := n.Trigger
				if len(t.Input) > 65536 || len(t.Input) > 0 && ValidateOutput(d.InputSchema, t.Input) != nil {
					add(n.ID, "input", "invalid")
				}
				if t.Mode != "manual" && t.Mode != "schedule" && t.Mode != "event" && t.Mode != "call" && t.Mode != "completion" {
					add(n.ID, "trigger", "unsupported")
				}
				if t.Mode == "schedule" || t.Mode == "completion" {
					input := t.Input
					if len(input) == 0 {
						input = json.RawMessage(`{}`)
					}
					if ValidateOutput(d.InputSchema, input) != nil {
						add(n.ID, "input", "required")
					}
					if t.Cadence == nil || t.Cadence.Validate() != nil || (t.Mode == "completion") != (t.Cadence.Kind == "completion") {
						add(n.ID, "cadence", "invalid")
					}
				}
				if t.Overlap != "allow" && t.Overlap != "queue" && t.Overlap != "skip" {
					add(n.ID, "overlap", "unsupported")
				}
				if t.Capacity < 1 || t.Capacity > 16 || (t.Mode == "completion" && t.Capacity != 1) || t.QueueLimit < 1 || t.QueueLimit > 100 || t.MaxRuns < 0 {
					add(n.ID, "trigger", "bounds")
				}
			case "parallel", "loop":
				if n.Concurrency < 1 || n.Concurrency > 16 {
					add(n.ID, "concurrency", "bounds")
				}
				if n.Kind == "loop" && (n.Loop == nil || n.Loop.MaxIterations < 1 || n.Loop.MaxIterations > 100) {
					add(n.ID, "loop", "required")
				}
				if len(n.Items) > 500 {
					add(n.ID, "items", "bounds")
				}
				seen := map[string]bool{}
				for _, i := range n.Items {
					if !identityPattern.MatchString(i.ID) || seen[i.ID] || !json.Valid(i.Data) {
						add(n.ID, "items", "invalid_identity_or_data")
					}
					seen[i.ID] = true
				}
				scope = append(scope, n.ID)
				walk(n.Steps, depth+1)
				scope = scope[:len(scope)-1]
			case "condition":
				if n.Condition == nil || n.Condition.NodeID == "" || n.Condition.Field == "" || !json.Valid(n.Condition.Equals) {
					add(n.ID, "condition", "required")
				}
			case "wait":
				if n.Wait == nil {
					add(n.ID, "wait", "required")
					break
				}
				switch n.Wait.Mode {
				case "duration":
					if n.Wait.Seconds < 1 || n.Wait.Seconds > 86400*7 {
						add(n.ID, "wait", "bounds")
					}
				case "event":
					if !identityPattern.MatchString(n.Wait.Event) {
						add(n.ID, "wait", "invalid_event")
					}
				case "approval":
				default:
					add(n.ID, "wait", "unsupported")
				}
			default:
				add(n.ID, "kind", "unsupported")
			}
			if n.Kind != "trigger" && n.Trigger != nil || n.Kind != "wait" && n.Wait != nil || n.Kind != "loop" && n.Loop != nil || n.Kind != "condition" && n.Condition != nil || n.Kind != "task" && n.Tool != "" {
				add(n.ID, "configuration", "unsupported")
			}
			if n.Kind == "parallel" && n.ItemsFrom != "" && n.Items != nil {
				add(n.ID, "items", "ambiguous_source")
			}
			if n.JoinPolicy != "" && n.JoinPolicy != "all" && n.JoinPolicy != "partial" {
				add(n.ID, "join_policy", "unsupported")
			}
			if n.Kind != "parallel" && n.Kind != "loop" && len(n.Steps) > 0 {
				add(n.ID, "steps", "unsupported")
			}
			if n.Template != "" || n.RequireReview {
				add(n.ID, "configuration", "unsupported")
			}
		}
		state := map[string]int{}
		var visit func(string)
		visit = func(id string) {
			if state[id] == 1 {
				add(id, "depends_on", "cycle")
				return
			}
			if state[id] == 2 {
				return
			}
			state[id] = 1
			seen := map[string]bool{}
			for _, dep := range ids[id].DependsOn {
				if _, ok := ids[dep]; !ok || seen[dep] {
					add(id, "depends_on", "invalid_reference")
					continue
				}
				seen[dep] = true
				visit(dep)
			}
			state[id] = 2
		}
		for _, n := range nodes {
			visit(n.ID)
			if n.ItemsFrom != "" && !contains(n.DependsOn, n.ItemsFrom) {
				add(n.ID, "items_from", "requires_dependency")
			}
			if n.Condition != nil && !contains(n.DependsOn, n.Condition.NodeID) {
				add(n.ID, "condition", "requires_dependency")
			}
			for id, exit := range n.Branches {
				if !contains(n.DependsOn, id) || ids[id].Kind != "condition" || (exit != "true" && exit != "false") {
					add(n.ID, "branches", "invalid_reference")
				}
			}
			if n.Kind == "condition" {
				exits := map[string]bool{}
				for _, child := range nodes {
					if contains(child.DependsOn, n.ID) {
						exits[child.Branches[n.ID]] = true
					}
				}
				if !exits["true"] || !exits["false"] || exits[""] {
					add(n.ID, "branches", "required")
				}
			}
			if n.Loop != nil && n.Loop.Until != nil {
				found := false
				for _, c := range n.Steps {
					found = found || c.ID == n.Loop.Until.NodeID
				}
				if !found || n.Loop.Until.Field == "" || !json.Valid(n.Loop.Until.Equals) {
					add(n.ID, "loop", "invalid_condition")
				}
			}
		}
	}
	walk(d.Nodes, 0)
	if set := reachable(d.Nodes, ""); set != nil {
		for _, n := range d.Nodes {
			if !set[n.ID] {
				add(n.ID, "depends_on", "unreachable")
			}
		}
	}
	if expandedSize(d.Nodes) > maxExpandedSteps {
		add("", "nodes", "expansion_limit")
	}
	if total > 128 {
		add("", "nodes", "bounds")
	}
	return issues
}

const maxExpandedSteps = 10000

// Count statically known work, saturating before multiplying nested bounds.
// Dynamic lists are measured when their producer has settled.
func expandedSize(nodes []Node) int {
	total := len(nodes)
	for _, n := range nodes {
		if len(n.Steps) == 0 || n.ItemsFrom != "" {
			continue
		}
		count := 1
		if n.Kind == "parallel" && n.Items != nil {
			count = len(n.Items)
		}
		if n.Loop != nil {
			count = n.Loop.MaxIterations
		}
		if count <= 0 {
			continue
		}
		children := expandedSize(n.Steps)
		if children > (maxExpandedSteps-total)/count {
			return maxExpandedSteps + 1
		}
		total += children * count
	}
	return total
}
