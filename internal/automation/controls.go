package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/jsonschema-go/jsonschema"
)

func groupCapacity(r Run, n Node) bool {
	for _, group := range n.Groups {
		parent, ok := r.Node(group)
		if !ok {
			return false
		}
		active := 0
		for _, a := range r.Attempts {
			if a.Invalidated || a.State != "submitted" && a.State != "unknown" {
				continue
			}
			child, ok := r.Node(a.NodeID)
			if ok && contains(child.Groups, group) {
				active++
			}
		}
		if active >= parent.Concurrency {
			return false
		}
	}
	return true
}
func conditionMatch(r Run, c *Condition) bool {
	if c == nil {
		return false
	}
	values := latestAttempts(r, c.NodeID)
	if len(values) != 1 {
		return false
	}
	var source any
	decoder := json.NewDecoder(bytes.NewReader(values[0].Result))
	decoder.UseNumber()
	if decoder.Decode(&source) != nil {
		return false
	}
	for _, part := range strings.Split(c.Field, ".") {
		m, ok := source.(map[string]any)
		if !ok {
			return false
		}
		var exists bool
		source, exists = m[part]
		if !exists {
			return false
		}
	}
	var expected any
	decoder = json.NewDecoder(bytes.NewReader(c.Equals))
	decoder.UseNumber()
	if decoder.Decode(&expected) != nil {
		return false
	}
	return jsonschema.Equal(source, expected)
}
func childID(a Attempt, item string, iteration int, id string) string {
	return stableID("step_", a.ID, item, fmt.Sprint(iteration), id)
}
func expandBlock(r *Run, a *Attempt, n Node) error {
	items := []*Item{n.AssignedItem}
	if n.Kind == "parallel" && (n.ItemsFrom != "" || n.Items != nil) {
		source := n.Items
		if n.ItemsFrom != "" {
			values := latestAttempts(*r, n.ItemsFrom)
			if len(values) != 1 || json.Unmarshal(values[0].Result, &source) != nil {
				return ErrInvalid
			}
		}
		if len(source) > 500 {
			return ErrInvalid
		}
		seen := map[string]bool{}
		items = nil
		for _, item := range source {
			if !identityPattern.MatchString(item.ID) || seen[item.ID] || !json.Valid(item.Data) {
				return ErrInvalid
			}
			seen[item.ID] = true
			copy := item
			items = append(items, &copy)
		}
	}
	if len(r.Execution)+len(items)*len(n.Steps) > 10000 {
		return fmt.Errorf("expanded flow exceeds 10000 steps: %w", ErrInvalid)
	}
	a.Children = []string{}
	for _, item := range items {
		key := ""
		if item != nil {
			key = item.ID
		}
		id := func(local string) string { return childID(*a, key, a.Iteration, local) }
		for _, original := range n.Steps {
			child := original
			child.ID = id(original.ID)
			child.Origin = n.Origin
			if child.Origin == "" {
				child.Origin = n.ID
			}
			child.Origin += "/" + original.ID
			child.Groups = append(append([]string(nil), n.Groups...), n.ID)
			child.AssignedItem = item
			child.Iteration = a.Iteration
			child.DependsOn = nil
			for _, dep := range original.DependsOn {
				child.DependsOn = append(child.DependsOn, id(dep))
			}
			if original.ItemsFrom != "" {
				child.ItemsFrom = id(original.ItemsFrom)
			}
			if original.Condition != nil {
				copy := *original.Condition
				copy.NodeID = id(copy.NodeID)
				child.Condition = &copy
			}
			child.Branches = map[string]string{}
			for dep, exit := range original.Branches {
				child.Branches[id(dep)] = exit
			}
			r.Execution = append(r.Execution, child)
			a.Children = append(a.Children, child.ID)
		}
	}
	return nil
}
func controlResult(r *Run, a *Attempt, state, reason string, result any) {
	a.State = state
	a.Error = reason
	a.Result = json.RawMessage(jsonText(result))
	a.FinishedAt = time.Now().UTC()
	if state == "completed" {
		r.ContextRevision++
		r.Contributions = append(r.Contributions, Contribution{ID: stableID("result_", a.ID), Kind: "result", NodeID: a.NodeID, AttemptID: a.ID, Data: a.Result, Basis: a.ContextRevision, Revision: r.ContextRevision, CreatedAt: a.FinishedAt})
	}
}
func (e *Engine) executeControl(ctx context.Context, o Owner, r Run, attempt Attempt, n Node) error {
	_, err := e.Store.UpdateRun(ctx, o, r.ID, func(r *Run) error {
		for i := range r.Attempts {
			a := &r.Attempts[i]
			if a.ID != attempt.ID || a.Invalidated || a.State != "submitted" {
				continue
			}
			switch n.Kind {
			case "trigger":
				controlResult(r, a, "completed", "", map[string]any{"source": r.Source, "entry": r.Entry, "input": r.Input, "received_at": r.ReceivedAt})
			case "wait":
				a.State = "waiting"
				if n.Wait.Mode == "approval" {
					a.State = "review"
				}
				if n.Wait.Mode == "duration" {
					a.WakeAt = time.Now().UTC().Add(time.Duration(n.Wait.Seconds) * time.Second)
				}
				a.Result = json.RawMessage(`{}`)
			case "parallel", "loop":
				a.Iteration = 1
				a.State = "waiting"
				if err := expandBlock(r, a, n); err != nil {
					controlResult(r, a, "failed", "invalid_block_input", map[string]any{})
				}
			}
			return nil
		}
		return ErrConflict
	})
	return err
}
func (e *Engine) reconcileControls(ctx context.Context, o Owner, current Run) error {
	_, err := e.Store.UpdateRun(ctx, o, current.ID, func(r *Run) error {
		for i := range r.Attempts {
			a := &r.Attempts[i]
			if a.Invalidated || a.State != "waiting" {
				continue
			}
			n, ok := r.Node(a.NodeID)
			if !ok {
				return ErrInvalid
			}
			if n.Kind == "wait" {
				if n.Wait.Mode == "duration" && !time.Now().Before(a.WakeAt) {
					controlResult(r, a, "completed", "", map[string]any{"resumed_at": time.Now().UTC()})
				}
				continue
			}
			if n.Kind != "parallel" && n.Kind != "loop" {
				continue
			}
			done, success := true, true
			completed, skipped, gapCount := 0, 0, 0
			gaps := []string{}
			for _, id := range a.Children {
				settled, ok := nodeStatus(*r, id)
				done = done && settled
				success = success && ok
				values := latestAttempts(*r, id)
				for _, v := range values {
					if v.State == "completed" {
						completed++
					} else if v.State == "skipped" && v.Error == "condition_branch" {
						skipped++
					} else if settled {
						gapCount++
						if len(gaps) < 64 {
							gaps = append(gaps, id)
						}
					}
				}
			}
			if !done {
				continue
			}
			// Child result contributions are already canonical shared evidence. Keep
			// the control receipt bounded instead of copying whole nested outputs.
			result := map[string]any{"completed": completed, "skipped": skipped, "gap_count": gapCount, "gaps": gaps, "gaps_truncated": gapCount > len(gaps), "iterations": a.Iteration, "context_revision": r.ContextRevision}
			if !success && n.JoinPolicy != "partial" {
				controlResult(r, a, "failed", "block_incomplete", result)
				continue
			}
			if n.Kind == "loop" {
				stop := false
				if n.Loop.Until != nil {
					c := *n.Loop.Until
					key := ""
					if n.AssignedItem != nil {
						key = n.AssignedItem.ID
					}
					c.NodeID = childID(*a, key, a.Iteration, c.NodeID)
					stop = conditionMatch(*r, &c)
				}
				if !stop && a.Iteration < n.Loop.MaxIterations {
					a.Iteration++
					if err := expandBlock(r, a, n); err != nil {
						controlResult(r, a, "failed", "expansion_limit", map[string]any{})
					}
					continue
				}
				if !stop && n.Loop.Until != nil {
					controlResult(r, a, "failed", "loop_limit", result)
					continue
				}
			}
			controlResult(r, a, "completed", "", result)
		}
		return nil
	})
	return err
}
func (s *Store) ResumeWait(ctx context.Context, o Owner, id, attempt, event string, data json.RawMessage) (Run, error) {
	var inputErr error
	data, inputErr = normalizeRunInput(data)
	if inputErr != nil {
		return Run{}, inputErr
	}
	return s.UpdateRun(ctx, o, id, func(r *Run) error {
		g, err := s.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
		if err != nil || !g.Enabled || !g.ExpiresAt.After(time.Now()) {
			return ErrUnauthorized
		}
		if r.CancelRequested {
			return ErrConflict
		}
		for i := range r.Attempts {
			a := &r.Attempts[i]
			if a.ID != attempt || a.Invalidated {
				continue
			}
			n, ok := r.Node(a.NodeID)
			if !ok || n.Wait == nil {
				return ErrInvalid
			}
			if a.State == "completed" {
				var retained struct {
					Event string          `json:"event"`
					Input json.RawMessage `json:"input"`
				}
				if json.Unmarshal(a.Result, &retained) != nil || retained.Event != event {
					return ErrConflict
				}
				input, err := normalizeRunInput(retained.Input)
				if err != nil || !bytes.Equal(input, data) {
					return ErrConflict
				}
				return nil
			}
			if a.State != "waiting" && a.State != "review" {
				return ErrConflict
			}
			if n.Wait.Mode == "event" && n.Wait.Event != event {
				return ErrConflict
			}
			if n.Wait.Mode == "duration" {
				return ErrConflict
			}
			controlResult(r, a, "completed", "", map[string]any{"event": event, "input": data})
			r.Status = "running"
			return nil
		}
		return ErrNotFound
	})
}
