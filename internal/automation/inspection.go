package automation

import (
	"context"
	"slices"
	"strings"
	"time"
)

type Actions struct {
	Terminal   bool     `json:"terminal"`
	Stop       bool     `json:"stop"`
	Contribute bool     `json:"contribute"`
	Retry      bool     `json:"retry"`
	Reason     string   `json:"reason,omitempty"`
	Steps      []string `json:"steps,omitempty"`
	Approve    []string `json:"approve,omitempty"`
}

type QueuePosition struct {
	Ahead    int `json:"ahead"`
	Capacity int `json:"capacity"`
}
type RunDetail struct {
	ExportDirectory string         `json:"export_directory,omitempty"`
	Queue           *QueuePosition `json:"queue,omitempty"`
	Run
	Actions Actions `json:"actions"`
}

func (s *Store) Detail(ctx context.Context, o Owner, r Run) (RunDetail, error) {
	w, err := s.Get(ctx, o, r.WorkflowID)
	if err != nil {
		return RunDetail{}, err
	}
	g, err := s.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
	if err != nil && err != ErrNotFound {
		return RunDetail{}, err
	}
	r.Attempts = slices.Clone(r.Attempts)
	r.Contributions = slices.Clone(r.Contributions)
	r.Artifacts = slices.Clone(r.Artifacts)
	r.Definition.Nodes = slices.Clone(r.Definition.Nodes)
	r.Execution = slices.Clone(r.Execution)
	done := terminal(r.Status)
	valid := g.Enabled && g.ExpiresAt.After(time.Now())
	active := !done && !r.CancelRequested && r.ExportState == "" && (r.Status == "queued" || time.Now().Before(r.DeadlineAt))
	actions := Actions{Terminal: done, Stop: !done && !r.CancelRequested, Contribute: active && valid && r.acceptsContribution(1)}
	if affected, _, err := r.recovery(); err == nil && valid && !w.Archived {
		actions.Retry = true
		for _, n := range r.Nodes() {
			if affected[n.ID] {
				actions.Steps = append(actions.Steps, n.ID)
			}
		}
		if t := r.entryTrigger(); t != nil {
			if _, e := slot(ctx, s.db, w, r.Entry, *t, "", true); e != nil {
				actions.Retry = false
				actions.Reason = "capacity"
			}
		}
	} else if r.Status == "failed" || r.Status == "partial" {
		actions.Reason = "unavailable"
		if !valid {
			actions.Reason = "denied"
		}
	}
	for i := range r.Attempts {
		a := &r.Attempts[i]
		if a.Invalidated {
			continue
		}
		if a.State == "review" && !a.Stale && active && valid {
			actions.Approve = append(actions.Approve, a.ID)
		}
		if a.State == "unknown" {
			actions.Reason = "unknown"
		} else if actions.Reason == "unavailable" {
			if a.Error == "loop_limit" {
				actions.Reason = "loopLimit"
			} else if a.HasEffects() {
				actions.Reason = "effect"
			}
		}
	}
	// Inspection never embeds task inputs or output bodies in the poll response.
	for i := range r.Contributions {
		c := &r.Contributions[i]
		if len(c.Origin) == 0 {
			c.Origin = r.SourcePath(c.NodeID, c.AttemptID)
		}
		if len(c.Data) > 0 || len(c.Text) > 1024 {
			c.BodyBytes = len(jsonText(c))
			c.Data = nil
			if len(c.Text) > 1024 {
				c.Text = ""
			}
		}
	}
	for i := range r.Attempts {
		a := &r.Attempts[i]
		if len(a.Result) > 1024 {
			a.ResultBytes = len(a.Result)
			a.Result = nil
		}
		if a.Item != nil {
			a.Item = &Item{ID: a.Item.ID, Label: a.Item.Label}
		}
		a.Children = nil
	}
	for i := range r.Artifacts {
		r.Artifacts[i].Content = ""
	}
	r.Input = nil
	r.Definition.Goal = ""
	r.Definition.Attachments = nil
	r.Definition.References = nil
	r.Definition.InputSchema = nil
	for _, nodes := range [][]Node{r.Definition.Nodes, r.Execution} {
		for i := range nodes {
			n := &nodes[i]
			n.Steps = nil
			n.Items = nil
			n.Instruction = ""
			n.References = nil
			n.Template = ""
			n.Parameters = nil
			n.OutputSchema = nil
			if n.Trigger != nil {
				t := *n.Trigger
				t.Input = nil
				n.Trigger = &t
			}
			if n.AssignedItem != nil {
				n.AssignedItem = &Item{ID: n.AssignedItem.ID, Label: n.AssignedItem.Label}
			}
		}
	}
	// Machine errors can contain private paths or provider details. Expose only
	// actionable reasons and the destination explicitly selected by the user.
	workspaceError := strings.HasPrefix(r.Error, "workspace_unavailable")
	r.Error = ""
	if r.Status == "blocked" && !r.Unresolved {
		actions.Reason = "denied"
		if workspaceError && valid {
			actions.Reason = "workspace"
		}
	}
	detail := RunDetail{Run: r, Actions: actions}
	if r.ExportState != "" {
		detail.ExportDirectory = g.ExportDirectory
		if r.Status == "failed" {
			detail.Actions.Reason = "exportStopped"
		}
	}
	if r.Status == "queued" {
		queue := &QueuePosition{Capacity: r.Capacity}
		if t := w.TriggerStates[r.Entry]; t.Enabled && t.Capacity > 0 {
			queue.Capacity = min(t.Capacity, r.Capacity)
		}
		if err = s.db.QueryRowContext(ctx, `SELECT count(*) FROM runs WHERE `+activeRunPredicate+` AND workflow_id=? AND coalesce(json_extract(body,'$.entry'),'')=? AND json_extract(body,'$.status')='queued' AND json_extract(body,'$.queue_order')<?`, r.WorkflowID, r.Entry, r.QueueOrder).Scan(&queue.Ahead); err != nil {
			return RunDetail{}, err
		}
		detail.Queue = queue
	}
	return detail, nil
}
