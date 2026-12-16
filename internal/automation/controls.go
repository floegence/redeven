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
func conditionMatch(r Run, c *Condition) (bool, bool) {
	if c == nil {
		return false, false
	}
	values := latestAttempts(r, c.NodeID)
	if len(values) != 1 || values[0].State != "completed" || values[0].Stale {
		return false, false
	}
	result := values[0].Result
	if n, ok := r.Node(c.NodeID); ok && n.Kind == "trigger" {
		var receipt map[string]json.RawMessage
		if json.Unmarshal(result, &receipt) != nil || receipt == nil {
			return false, false
		}
		if _, ok := receipt["input_ref"]; ok {
			receipt["input"] = r.Input
			result = json.RawMessage(jsonText(receipt))
		}
	}
	if !json.Valid(result) {
		return false, false
	}
	source, found := conditionValue(result, c.Field)
	if !found {
		return false, true
	}
	var expected any
	decoder := json.NewDecoder(bytes.NewReader(c.Equals))
	decoder.UseNumber()
	if decoder.Decode(&expected) != nil {
		return false, false
	}
	return jsonschema.Equal(source, expected), true
}
func conditionValue(result json.RawMessage, field string) (any, bool) {
	var source any
	decoder := json.NewDecoder(bytes.NewReader(result))
	decoder.UseNumber()
	if decoder.Decode(&source) != nil {
		return nil, false
	}
	for _, part := range strings.Split(field, ".") {
		m, ok := source.(map[string]any)
		if !ok {
			return nil, false
		}
		var exists bool
		source, exists = m[part]
		if !exists {
			return nil, false
		}
	}
	return source, true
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
	if len(r.Execution)+len(items)*expandedSize(n.Steps) > maxExpandedSteps {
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
	if state == "completed" && !a.Stale {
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
				controlResult(r, a, "completed", "", map[string]any{"source": r.Source, "entry": r.Entry, "input_ref": "input", "received_at": r.ReceivedAt})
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
			if a.Invalidated || a.Stale || a.State != "waiting" {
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
					if v.State == "completed" && !v.Stale {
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
			if !success && (n.JoinPolicy != "partial" || completed < max(1, n.MinimumSuccess)) {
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
					local := c.NodeID
					c.NodeID = childID(*a, key, a.Iteration, local)
					for _, child := range a.Children {
						if v, found := r.Node(child); found && strings.HasSuffix(v.Origin, "/"+local) {
							c.NodeID = child
							break
						}
					}
					var valid bool
					stop, valid = conditionMatch(*r, &c)
					if !valid {
						controlResult(r, a, "failed", "condition_source_unavailable", result)
						continue
					}
				}
				if !stop && a.Iteration < n.Loop.MaxIterations {
					a.Iteration++
					if err := expandBlock(r, a, n); err != nil {
						controlResult(r, a, "failed", "expansion_limit", map[string]any{})
					}
					continue
				}
				if !stop && n.Loop.Until != nil {
					result["condition"] = n.Loop.Until
					result["limit"] = n.Loop.MaxIterations
					for _, child := range a.Children {
						if v, found := r.Node(child); found && strings.HasSuffix(v.Origin, "/"+n.Loop.Until.NodeID) {
							if attempts := latestAttempts(*r, child); len(attempts) == 1 {
								result["source_attempt"] = attempts[0].ID
								if value, ok := conditionValue(attempts[0].Result, n.Loop.Until.Field); ok {
									result["field_present"] = true
									if len(jsonText(value)) <= 256 {
										result["last_value"] = value
									}
								} else {
									result["field_present"] = false
								}
							}
						}
					}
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
			if a.Stale || terminal(r.Status) || time.Now().After(r.DeadlineAt) {
				return ErrConflict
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
