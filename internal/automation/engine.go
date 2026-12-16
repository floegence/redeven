package automation

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/flowerwork"
)

// Executor is an adapter to existing invocation authority. Started requests are
// reconciled by their stable identity; errors alone never authorize replay.
var ErrAdmissionRejected = errors.New("automation task rejected before submission")

type Executor interface {
	Start(context.Context, Owner, Run, Attempt) (string, error)
	Inspect(context.Context, Owner, Run, Attempt) (ExecutionStatus, error)
	Cancel(context.Context, Owner, Attempt) error
	Tool(context.Context, Owner, Run, Attempt, Node) (json.RawMessage, error)
	Authorize(context.Context, Owner, Run) error
}
type ToolFailure struct {
	Cause             error
	ConfirmedReadOnly bool
}

// NodeResultContract is shared by Flower's model-facing profile and the
// existing domain publication boundary below.
var NodeResultContract = flowerwork.ResultContract{Kind: "node-result", Required: true, SubmissionTool: "automation_submit_result", Description: "The result must satisfy the assigned node's JSON Schema. Submission remains a candidate until canonical success and current requirements are verified."}

func (e *ToolFailure) Error() string { return e.Cause.Error() }
func (e *ToolFailure) Unwrap() error { return e.Cause }

type ExecutionStatus struct {
	Terminal bool
	Outcome  string
	Context  any
	Result   json.RawMessage
}
type Engine struct {
	Store    *Store
	Executor Executor
	locks    [256]sync.Mutex
}

func terminal(state string) bool {
	return state == "completed" || state == "partial" || state == "failed" || state == "canceled" || state == "skipped"
}
func latestAttempts(r Run, node string) []Attempt {
	index := map[string]int{}
	out := []Attempt{}
	for j := range r.Attempts {
		a := &r.Attempts[j]
		if a.NodeID != node || a.Invalidated {
			continue
		}
		key := ""
		if a.Item != nil {
			key = a.Item.ID
		}
		if i, ok := index[key]; ok {
			out[i] = *a
		} else {
			index[key] = len(out)
			out = append(out, *a)
		}
	}
	return out
}
func nodeStatus(r Run, id string) (done, success bool) {
	as := latestAttempts(r, id)
	if len(as) == 0 {
		return false, false
	}
	success = true
	for _, a := range as {
		if a.Stale && a.State != "submitted" && a.State != "unknown" {
			success = false
			continue
		}
		if a.State == "pending" || a.State == "submitted" || a.State == "review" || a.State == "waiting" || a.State == "unknown" {
			return false, false
		}
		if a.State != "completed" && !(a.State == "skipped" && (a.Error == "condition_not_met" || a.Error == "condition_branch")) {
			success = false
		}
	}
	return true, success
}
func (s *Store) validateNodeResult(w Workflow, node Node, data json.RawMessage) error {
	if err := ValidateOutput(node.OutputSchema, data); err != nil {
		return err
	}
	if w.Plugin != nil {
		policy := s.workPolicy()
		if policy == nil {
			return ErrUnauthorized
		}
		if err := policy.ValidateResult(data); err != nil {
			return errors.Join(ErrInvalid, err)
		}
	}
	return nil
}
func (s *Store) SubmitResult(ctx context.Context, o Owner, id, attempt string, data json.RawMessage) (Run, error) {
	if !json.Valid(data) || len(data) > 65536 {
		return Run{}, ErrInvalid
	}
	return s.UpdateRun(ctx, o, id, func(r *Run) error {
		w, err := s.Get(ctx, o, r.WorkflowID)
		if err != nil {
			return err
		}
		for i := range r.Attempts {
			a := &r.Attempts[i]
			if a.ID != attempt {
				continue
			}
			node, ok := r.Node(a.NodeID)
			if !ok {
				return ErrNotFound
			}
			if err := s.validateNodeResult(w, node, data); err != nil {
				return err
			}
			if len(a.Result) > 0 {
				if string(a.Result) == string(data) {
					return nil
				}
				return ErrConflict
			}
			if a.State != "submitted" {
				return ErrConflict
			}
			if room, _ := r.evidenceRoom(); room < len(data) {
				return ErrInvalid
			}
			a.Result = append(json.RawMessage(nil), data...)
			return nil
		}
		return ErrNotFound
	})
}
func (e *Engine) Step(ctx context.Context, o Owner, id string) error {
	// Fixed stripes bound memory while preserving mutual exclusion for a run.
	key := sha256.Sum256([]byte(id))
	mu := &e.locks[key[0]]
	mu.Lock()
	defer mu.Unlock()

	r, err := e.Store.Run(ctx, o, id)
	if err != nil || terminal(r.Status) {
		return err
	}
	if r.Status == "queued" && !r.CancelRequested {
		r, err = e.Store.admitQueued(ctx, o, id)
		if err != nil || r.Status == "queued" || terminal(r.Status) {
			return err
		}
	}
	w, err := e.Store.Get(ctx, o, r.WorkflowID)
	if err != nil {
		return err
	}
	authorized := e.Executor.Authorize(ctx, o, r) == nil
	if !authorized {
		r.Status = "blocked"
	}
	if time.Now().After(r.DeadlineAt) {
		r.CancelRequested = true
	}
	if !authorized || r.CancelRequested {
		_, err = e.Store.UpdateRun(ctx, o, id, func(current *Run) error {
			current.CancelRequested = current.CancelRequested || r.CancelRequested
			if !authorized {
				current.Status = "blocked"
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	r, err = e.Store.Run(ctx, o, id)
	if err != nil {
		return err
	}
	for _, a := range r.Attempts {
		if a.Invalidated {
			continue
		}
		if a.State != "submitted" && a.State != "unknown" {
			continue
		}
		n, _ := r.Node(a.NodeID)
		if !remoteNode(n) && n.Kind != "tool" {
			if r.CancelRequested {
				_, err = e.Store.UpdateRun(ctx, o, id, func(current *Run) error {
					for i := range current.Attempts {
						item := &current.Attempts[i]
						if item.ID == a.ID && !item.Invalidated && (item.State == "submitted" || item.State == "unknown") {
							item.State = "canceled"
							item.FinishedAt = time.Now().UTC()
						}
					}
					return nil
				})
				if err != nil {
					return err
				}
				continue
			}
			if authorized && !r.CancelRequested {
				if err := e.executeLocal(ctx, o, r, a, n); err != nil {
					return err
				}
			}
			continue
		}
		if r.CancelRequested || !authorized || a.Stale {
			_ = e.Executor.Cancel(ctx, o, a)
		}
		status, readErr := e.Executor.Inspect(ctx, o, r, a)
		if readErr != nil {
			continue
		}
		if !status.Terminal {
			continue
		}
		_, err = e.Store.UpdateRun(ctx, o, id, func(current *Run) error {
			for i := range current.Attempts {
				item := &current.Attempts[i]
				if item.ID != a.ID {
					continue
				}
				// A new effect binding after inspection needs its own observation.
				if !slices.Equal(a.Effects, item.Effects) || (a.FixedInvocation == nil && item.FixedInvocation != nil) {
					return nil
				}
				if item.Invalidated || (item.State != "submitted" && item.State != "unknown") {
					return nil
				}
				if status.Outcome == "unknown" || (status.Outcome == "not_started" && (item.FixedInvocation != nil || item.HasEffects())) {
					item.State = "unknown"
					item.Error = "execution_outcome_unknown"
					return nil
				}
				item.Error = ""
				if status.Outcome == "not_started" {
					item.State = "failed"
					item.Error = "not_started"
					item.FinishedAt = time.Now().UTC()
					return nil
				}
				if len(status.Result) > 0 {
					node, _ := current.Node(item.NodeID)
					if err := ValidateOutput(node.OutputSchema, status.Result); err != nil {
						item.FinishedAt = time.Now().UTC()
						item.State = "failed"
						item.Error = "invalid_result"
						return nil
					}
					item.Result = status.Result
				}
				item.FinishedAt = time.Now().UTC()
				if status.Outcome == "completed" {
					node, _ := current.Node(item.NodeID)
					if err := NodeResultContract.Validate(item.Result, func(value json.RawMessage) error {
						return e.Store.validateNodeResult(w, node, value)
					}); err != nil {
						item.State = "failed"
						item.Error = "invalid_result"
						if errors.Is(err, flowerwork.ErrResultRequired) {
							item.Error = "result_not_submitted"
						}
						return nil
					}
					item.State = "completed"
					if item.Stale || current.CancelRequested {
						return nil
					}
					current.ContextRevision++
					current.Contributions = append(current.Contributions, Contribution{ID: stableID("result_", item.ID), Kind: "result", NodeID: item.NodeID, AttemptID: item.ID, Data: item.Result, Basis: item.ContextRevision, Revision: current.ContextRevision, CreatedAt: item.FinishedAt})
				} else {
					item.State = "failed"
					item.Error = status.Outcome
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	r, err = e.Store.Run(ctx, o, id)
	if err != nil {
		return err
	}
	if !authorized && !r.CancelRequested {
		return nil
	}
	if r.CancelRequested {
		pending := false
		for _, a := range r.Attempts {
			if a.State == "submitted" || a.State == "unknown" {
				pending = true
			}
		}
		_, err = e.Store.UpdateRun(ctx, o, id, func(r *Run) error {
			r.Status = "canceling"
			if !pending {
				r.Status = "canceled"
				r.FinishedAt = time.Now().UTC()
			}
			return nil
		})
		return err
	}
	if r.Definition.Format == FlowFormat {
		if err = e.reconcileControls(ctx, o, r); err != nil {
			return err
		}
		r, err = e.Store.Run(ctx, o, id)
		if err != nil {
			return err
		}
	}
	if r.Directory != "" || r.Definition.Format == FlowFormat {
		if err = e.Store.prepareWorkspace(ctx, o, r); err != nil {
			_, saveErr := e.Store.UpdateRun(ctx, o, id, func(current *Run) error {
				current.Status = "blocked"
				current.Error = "workspace_unavailable: " + err.Error()
				return nil
			})
			return saveErr
		}
		r, err = e.Store.Run(ctx, o, id)
		if err != nil {
			return err
		}
	}
	r, err = e.Store.UpdateRun(ctx, o, id, planAttempts)
	if err != nil {
		return err
	}
	active := 0
	pending := map[string][]Attempt{}
	inFlight := map[string]int{}
	for _, a := range r.Attempts {
		if a.Invalidated {
			continue
		}
		switch a.State {
		case "submitted", "unknown":
			active++
			inFlight[a.NodeID]++
		case "pending":
			pending[a.NodeID] = append(pending[a.NodeID], a)
		}
	}
	for _, n := range r.Nodes() {
		perNode := inFlight[n.ID]
		for _, a := range pending[n.ID] {
			ready, reason := prerequisites(r, n)
			if !ready {
				continue
			}
			if reason != "" {
				_, err = e.Store.UpdateRun(ctx, o, id, func(current *Run) error {
					for i := range current.Attempts {
						if current.Attempts[i].ID == a.ID {
							current.Attempts[i].State = "skipped"
							current.Attempts[i].Error = reason
						}
					}
					return nil
				})
				if err != nil {
					return err
				}
				continue
			}
			if (active >= r.Definition.MaxConcurrent || !groupCapacity(r, n)) && remoteNode(n) {
				continue
			}
			if n.Kind == "parallel" && remoteNode(n) && perNode >= n.Concurrency {
				continue
			}
			admissionStopped := errors.New("run no longer admits work")
			r, err = e.Store.UpdateRun(ctx, o, id, func(current *Run) error {
				// This retained transition is the admission boundary. A cancellation
				// received during an earlier node must stop the remaining batch.
				if current.CancelRequested || time.Now().After(current.DeadlineAt) {
					return admissionStopped
				}
				if ready, reason := prerequisites(*current, n); !ready || reason != "" {
					return admissionStopped
				}
				for i := range current.Attempts {
					item := &current.Attempts[i]
					if item.ID == a.ID && !item.Invalidated && item.State == "pending" {
						item.ContextRevision = current.ContextRevision
						item.StartedAt = time.Now().UTC()
						item.State = "submitted"
						a = *item
						return nil
					}
				}
				return ErrConflict
			})
			if errors.Is(err, admissionStopped) {
				return nil
			}
			if err != nil {
				return err
			}
			if r.Directory != "" || r.Definition.Format == FlowFormat {
				var prepareErr error
				r, a, prepareErr = e.Store.prepareAttempt(ctx, o, r, a, n)
				if prepareErr != nil {
					_, err = e.Store.UpdateRun(ctx, o, id, func(current *Run) error {
						current.Status = "blocked"
						current.Error = "workspace_unavailable: " + prepareErr.Error()
						for i := range current.Attempts {
							if current.Attempts[i].ID == a.ID {
								current.Attempts[i].State = "pending"
							}
						}
						return nil
					})
					return err
				}
			}
			if remoteNode(n) {
				thread, startErr := e.Executor.Start(ctx, o, r, a)
				_, err = e.Store.UpdateRun(ctx, o, id, func(r *Run) error {
					for i := range r.Attempts {
						if r.Attempts[i].ID == a.ID {
							r.Attempts[i].ThreadID = thread
							if errors.Is(startErr, ErrAdmissionRejected) {
								r.Attempts[i].State = "failed"
								r.Attempts[i].Error = "admission_rejected"
								r.Attempts[i].FinishedAt = time.Now().UTC()
							} else if startErr != nil {
								r.Attempts[i].State = "unknown"
								r.Attempts[i].Error = "admission_unconfirmed"
							}
						}
					}
					return nil
				})
				active++
				perNode++
			} else {
				err = e.executeLocal(ctx, o, r, a, n)
			}
			if err != nil {
				return err
			}
		}
	}
	r, err = e.Store.Run(ctx, o, id)
	if err != nil {
		return err
	}
	all, complete, review := true, true, false
	for _, n := range r.Nodes() {
		done, ok := nodeStatus(r, n.ID)
		all = all && done
		complete = complete && ok
		for _, a := range latestAttempts(r, n.ID) {
			review = review || a.State == "review" && !a.Stale
		}
	}
	if all {
		settledRevision := r.Revision
		if complete && r.Definition.Format == FlowFormat {
			g, err := e.Store.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
			if err != nil {
				return err
			}
			if g.ExportDirectory != "" {
				if err = e.Store.exportOutputs(ctx, o, r, g.ExportDirectory); err != nil {
					return err
				}
				if current, err := e.Store.Run(ctx, o, id); err != nil {
					return err
				} else if current.ExportState != "complete" || current.ContextRevision != r.ContextRevision {
					return ErrConflict
				} else {
					settledRevision = current.Revision
				}
			}
		}
		_, err = e.Store.UpdateRun(ctx, o, id, func(r *Run) error {
			if r.Revision != settledRevision || r.CancelRequested {
				return ErrConflict
			}
			r.Status = "completed"
			if !complete {
				r.Status = "failed"
				if r.Definition.AllowPartial {
					r.Status = "partial"
				}
			}
			r.FinishedAt = time.Now().UTC()
			return nil
		})
	} else if review || r.Status == "blocked" || r.Status == "review" {
		_, err = e.Store.UpdateRun(ctx, o, id, func(current *Run) error {
			if current.Revision != r.Revision || current.CancelRequested {
				return nil
			}
			current.Error = ""
			current.Status = "running"
			if review {
				current.Status = "review"
			}
			return nil
		})
	}
	return err
}
func (r *Run) recordDecision(node, state, reason string) {
	number := 1
	for _, a := range r.Attempts {
		if a.NodeID == node {
			number = max(a.Number+1, number)
		}
	}
	r.Attempts = append(r.Attempts, Attempt{ID: stableID("attempt_", r.ID, node, state, fmt.Sprint(number)), NodeID: node, Number: number, State: state, Error: reason, FinishedAt: time.Now().UTC()})
}

// Create a bounded batch of pending tasks in one store mutation. Each actual
// admission still checks the current graph, grant, deadline and cancellation.
func planAttempts(r *Run) error {
	if r.CancelRequested {
		return nil
	}
	active := 0
	existing := map[string]bool{}
	prior := map[[2]string]int{}
	for _, a := range r.Attempts {
		key := [2]string{a.NodeID, a.ItemID()}
		prior[key] = max(a.Number, prior[key])
		if a.Invalidated {
			continue
		}
		existing[a.NodeID] = true
		if a.State == "submitted" || a.State == "unknown" || a.State == "pending" {
			active++
		}
	}
nodes:
	for _, n := range r.Nodes() {
		if active >= r.Definition.MaxConcurrent && remoteNode(n) {
			continue
		}
		if existing[n.ID] {
			continue
		}
		ready, reason := prerequisites(*r, n)
		if !ready {
			continue
		}
		if reason != "" {
			r.recordDecision(n.ID, "skipped", reason)
			continue
		}
		items := []*Item{nil}
		if n.Kind == "parallel" && len(n.Steps) == 0 {
			source := n.Items
			if n.ItemsFrom != "" {
				values := latestAttempts(*r, n.ItemsFrom)
				if len(values) != 1 || json.Unmarshal(values[0].Result, &source) != nil {
					r.recordDecision(n.ID, "failed", "invalid_item_list")
					continue
				}
			}
			if len(source) == 0 || len(source) > 500 {
				r.recordDecision(n.ID, "failed", "empty_or_oversized_item_list")
				continue
			}
			seen := map[string]bool{}
			items = nil
			for _, item := range source {
				if !identityPattern.MatchString(item.ID) || seen[item.ID] {
					r.recordDecision(n.ID, "failed", "duplicate_item_identity")
					continue nodes
				}
				seen[item.ID] = true
				copy := item
				items = append(items, &copy)
			}
		}
		for _, item := range items {
			key := ""
			if item != nil {
				key = item.ID
			}
			number := prior[[2]string{n.ID, key}] + 1
			if number > 10 {
				return ErrInvalid
			}
			attemptID := stableID("attempt_", r.ID, n.ID, key, fmt.Sprint(number))
			r.Attempts = append(r.Attempts, Attempt{ID: attemptID, NodeID: n.ID, Item: item, Number: number, RequestID: attemptID, State: "pending", ContextRevision: r.ContextRevision})
		}
		r.Status = "running"
		if remoteNode(n) {
			active++
		}
	}
	return nil
}

func (e *Engine) executeLocal(ctx context.Context, o Owner, r Run, a Attempt, n Node) error {
	inputs := map[string]any{}
	for _, dep := range n.DependsOn {
		values := []any{}
		for _, item := range latestAttempts(r, dep) {
			if item.State == "completed" && len(item.Result) > 0 {
				var v any
				decoder := json.NewDecoder(bytes.NewReader(item.Result))
				decoder.UseNumber()
				_ = decoder.Decode(&v)
				values = append(values, v)
			}
		}
		inputs[dep] = values
	}
	var result json.RawMessage
	var artifact *Artifact
	state := "completed"
	reason := ""
	switch n.Kind {
	case "trigger", "wait", "loop", "parallel":
		return e.executeControl(ctx, o, r, a, n)
	case "join":
		coverage := map[string]int{"total": 0, "completed": 0, "failed": 0, "skipped": 0, "unknown": 0}
		gaps := []map[string]string{}
		for _, dep := range n.DependsOn {
			for _, item := range latestAttempts(r, dep) {
				coverage["total"]++
				coverage[item.State]++
				if item.State != "completed" {
					gaps = append(gaps, map[string]string{"node_id": dep, "item_id": item.ItemID(), "state": item.State, "reason": item.Error})
				}
			}
		}
		result = json.RawMessage(jsonText(map[string]any{"results": inputs, "coverage": coverage, "gaps": gaps, "complete": coverage["completed"] == coverage["total"]}))
	case "condition":
		match, valid := conditionMatch(r, n.Condition)
		if !valid {
			state, reason = "failed", "condition_source_unavailable"
		} else if !match && r.Definition.Format != FlowFormat {
			state, reason = "skipped", "condition_not_met"
		}
		result = json.RawMessage(jsonText(map[string]bool{"matched": match}))
	case "render":
		t, err := template.New("report").Option("missingkey=error").Parse(n.Template)
		output := boundedBuffer{limit: 2 << 20}
		if err == nil {
			err = t.Execute(&output, map[string]any{"Title": r.Definition.Title, "Run": r.ID, "ScheduledAt": r.ScheduledAt, "Inputs": inputs, "Context": r.Contributions})
		}
		if err != nil || output.Len() > 2<<20 {
			state = "failed"
			reason = "template_invalid"
		} else {
			digest := sha256.Sum256(output.Bytes())
			artifact = &Artifact{ID: stableID("artifact_", r.ID, a.ID), NodeID: n.ID, MediaType: "text/html", Content: output.String(), Digest: hex.EncodeToString(digest[:]), ContextRevision: r.ContextRevision, CreatedAt: time.Now().UTC()}
			result = json.RawMessage(jsonText(map[string]any{"artifact_id": artifact.ID, "sha256": artifact.Digest}))
		}
	case "deliver":
		artifacts := []string{}
		for _, dep := range n.DependsOn {
			for _, item := range r.Artifacts {
				if item.NodeID == dep && !item.Invalidated {
					artifacts = append(artifacts, item.ID)
				}
			}
		}
		if len(artifacts) == 0 {
			state = "failed"
			reason = "artifact_required"
			break
		}
		result = json.RawMessage(jsonText(map[string]any{"saved": !n.RequireReview, "artifact_ids": artifacts, "external_delivery": false}))
		if n.RequireReview {
			state = "review"
		}
	case "tool":
		var err error
		result, err = e.Executor.Tool(ctx, o, r, a, n)
		if err != nil {
			state = "unknown"
			reason = "tool_outcome_unconfirmed"
			var failure *ToolFailure
			if errors.As(err, &failure) && failure.ConfirmedReadOnly {
				state = "failed"
				reason = "tool_read_failed"
			}
		}
	default:
		state = "failed"
		reason = "unsupported_node"
	}
	if state == "completed" {
		if err := ValidateOutput(n.OutputSchema, result); err != nil {
			state = "failed"
			reason = "invalid_result"
			artifact = nil
		}
	}
	_, err := e.Store.UpdateRun(ctx, o, r.ID, func(r *Run) error {
		var current *Attempt
		for i := range r.Attempts {
			if r.Attempts[i].ID == a.ID {
				current = &r.Attempts[i]
				break
			}
		}
		if current == nil || current.Invalidated || current.State != "submitted" {
			return ErrConflict
		}
		if current.Stale && n.Kind != "tool" {
			state, reason, artifact, result = "failed", "requirements_changed", nil, nil
		}
		for i := range r.Attempts {
			if r.Attempts[i].ID == a.ID {
				r.Attempts[i].State = state
				r.Attempts[i].Error = reason
				r.Attempts[i].Result = result
				r.Attempts[i].FinishedAt = time.Now().UTC()
			}
		}
		if artifact != nil {
			r.Artifacts = append(r.Artifacts, *artifact)
		}
		if state == "completed" && !current.Stale {
			r.ContextRevision++
			r.Contributions = append(r.Contributions, Contribution{ID: stableID("result_", a.ID), Kind: "result", NodeID: n.ID, AttemptID: a.ID, Data: result, Basis: a.ContextRevision, Revision: r.ContextRevision, CreatedAt: time.Now().UTC()})
		}
		return nil
	})
	return err
}

// boundedBuffer aborts template expansion before allocating an oversized artifact.
type boundedBuffer struct {
	bytes.Buffer
	limit int
}

func (b *boundedBuffer) Write(p []byte) (int, error) {
	if len(p) > b.limit-b.Len() {
		return 0, ErrInvalid
	}
	return b.Buffer.Write(p)
}
func (s *Store) Approve(ctx context.Context, o Owner, id, attempt string) (Run, error) {
	return s.UpdateRun(ctx, o, id, func(r *Run) error {
		g, err := s.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
		if err != nil || !g.Enabled || g.Revision != r.DefinitionVersion || !g.ExpiresAt.After(time.Now()) {
			return ErrUnauthorized
		}
		if r.CancelRequested {
			return ErrConflict
		}
		for i := range r.Attempts {
			a := &r.Attempts[i]
			if a.ID != attempt || a.State != "review" || a.Invalidated {
				continue
			}
			if a.Stale || terminal(r.Status) || time.Now().After(r.DeadlineAt) {
				return ErrConflict
			}
			a.State = "completed"
			var receipt map[string]any
			if json.Unmarshal(a.Result, &receipt) != nil {
				return ErrInvalid
			}
			receipt["saved"] = true
			receipt["reviewed"] = true
			a.Result = json.RawMessage(jsonText(receipt))
			a.FinishedAt = time.Now().UTC()
			r.ContextRevision++
			r.Contributions = append(r.Contributions, Contribution{ID: stableID("result_", a.ID), Kind: "result", NodeID: a.NodeID, AttemptID: a.ID, Data: a.Result, Basis: a.ContextRevision, Revision: r.ContextRevision, CreatedAt: a.FinishedAt})
			r.Status = "running"
			return nil
		}
		return ErrConflict
	})
}

func (r Run) recovery() (map[string]bool, map[string]bool, error) {
	if !terminal(r.Status) || r.CancelRequested || r.ExportState != "" || len(r.Retries) >= 1000 || !r.acceptsContribution(1) {
		return nil, nil, ErrConflict
	}
	affected := map[string]bool{}
	downstream := map[string]bool{}
	for _, n := range r.Nodes() {
		for _, a := range latestAttempts(r, n.ID) {
			if a.State == "submitted" || a.State == "unknown" {
				return nil, nil, ErrUnknown
			}
			if a.Stale || a.State == "failed" || a.State == "skipped" && a.Error == "dependency_incomplete" {
				affected[n.ID] = true
			}
		}
	}
	if len(affected) == 0 {
		return nil, nil, ErrConflict
	}
	for changed := true; changed; {
		changed = false
		for _, n := range r.Nodes() {
			for _, g := range n.Groups {
				if affected[n.ID] && !affected[g] {
					affected[g] = true
					changed = true
				}
			}
			for _, dep := range n.DependsOn {
				if affected[dep] {
					downstream[n.ID] = true
					if !affected[n.ID] {
						affected[n.ID] = true
						changed = true
					}
				}
			}
		}
	}

	// A protected result prevents regeneration of its dependents and of any
	// parent whose re-expansion would recreate the same action. Independent
	// analysis can still recover under its own original authority.
	protected := map[string]bool{}
	work := map[string]bool{}
	for _, n := range r.Nodes() {
		for _, g := range n.Groups {
			if downstream[g] {
				downstream[n.ID] = true
				affected[n.ID] = true
			}
		}
		if !affected[n.ID] {
			continue
		}
		for _, a := range latestAttempts(r, n.ID) {
			if !downstream[n.ID] && a.State == "completed" && !a.Stale {
				continue
			}
			if n.Kind == "wait" && n.Wait != nil && n.Wait.Mode != "approval" && a.State == "completed" {
				continue
			}
			if a.HasEffects() || a.Error == "loop_limit" || a.Error == "expansion_limit" || a.Number >= 10 {
				protected[n.ID] = true
				for _, g := range n.Groups {
					if downstream[g] {
						protected[g] = true
					}
				}
			}
			if !downstream[n.ID] && (remoteNode(n) || n.Kind == "tool" || n.Kind == "render" || n.Kind == "deliver" || n.Kind == "wait" && n.Wait.Mode == "approval") {
				work[n.ID] = true
			}
		}
	}
	for id := range protected {
		for blocked := range r.Impact(id) {
			delete(affected, blocked)
			delete(downstream, blocked)
			delete(work, blocked)
		}
	}
	if len(work) == 0 {
		return nil, nil, ErrConflict
	}
	return affected, downstream, nil
}

// Retry preserves successful items whose inputs are unchanged. Descendants are
// invalidated and expanded again only after their new dependencies settle.
func (s *Store) Retry(ctx context.Context, o Owner, id string, request RetryRequest) (Run, error) {
	if !identityPattern.MatchString(request.ID) || request.Revision < 1 || len(request.Instruction) > 16000 {
		return Run{}, ErrInvalid
	}
	return s.UpdateRun(ctx, o, id, func(r *Run) error {
		for _, previous := range r.Retries {
			if previous.ID == request.ID {
				if previous != request {
					return ErrConflict
				}
				return nil
			}
		}
		if r.Revision != request.Revision {
			return ErrConflict
		}
		g, err := s.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
		if err != nil || !g.Enabled || g.Revision != r.DefinitionVersion || !g.ExpiresAt.After(time.Now()) {
			return ErrUnauthorized
		}
		if !r.acceptsContribution(len(request.Instruction)) {
			return ErrInvalid
		}
		affected, downstream, err := r.recovery()
		if err != nil {
			return err
		}
		retired := map[string]bool{}
		if r.Definition.Format == FlowFormat {
			for _, node := range r.Execution {
				for _, group := range node.Groups {
					if downstream[group] {
						retired[node.ID] = true
					}
				}
			}
			kept := []Node{}
			for _, node := range r.Execution {
				if !retired[node.ID] {
					kept = append(kept, node)
				}
			}
			for i, c := range r.Contributions {
				if retired[c.NodeID] {
					r.Contributions[i].Origin = r.SourcePath(c.NodeID, c.AttemptID)
				}
			}
			r.Execution = kept
			for i := range r.Attempts {
				if retired[r.Attempts[i].NodeID] {
					r.Attempts[i].Invalidated = true
				}
			}
			for i := range r.Contributions {
				if retired[r.Contributions[i].NodeID] {
					r.Contributions[i].Invalidated = true
					if r.Contributions[i].WithdrawnAt == 0 {
						r.Contributions[i].WithdrawnAt = r.ContextRevision + 1
					}
				}
			}
		}
		invalid := map[string]bool{}
		added := []Attempt{}
		for _, n := range r.Nodes() {
			if !affected[n.ID] {
				continue
			}
			for _, a := range latestAttempts(*r, n.ID) {
				if !downstream[n.ID] && a.State == "completed" && !a.Stale {
					continue
				}
				if a.Number >= 10 {
					return ErrInvalid
				}
				if n.Kind == "wait" && n.Wait != nil && n.Wait.Mode != "approval" && a.State == "completed" {
					continue
				}
				invalid[a.ID] = true
				if downstream[n.ID] {
					continue
				}
				number := a.Number + 1
				next := stableID("attempt_", r.ID, n.ID, a.ItemID(), fmt.Sprint(number))
				replacement := Attempt{ID: next, RequestID: next, NodeID: n.ID, Item: a.Item, Number: number, State: "pending"}
				if r.Definition.Format == FlowFormat && (n.Kind == "parallel" || n.Kind == "loop") && len(a.Children) > 0 {
					replacement.State = "waiting"
					replacement.Children = a.Children
					replacement.Iteration = a.Iteration
					replacement.ContextRevision = r.ContextRevision + 1
				}
				a = replacement
				added = append(added, a)
			}
		}
		for i := range r.Attempts {
			if invalid[r.Attempts[i].ID] {
				r.Attempts[i].Invalidated = true
			}
		}
		for i := range r.Contributions {
			if invalid[r.Contributions[i].AttemptID] {
				r.Contributions[i].Invalidated = true
				if r.Contributions[i].WithdrawnAt == 0 {
					r.Contributions[i].WithdrawnAt = r.ContextRevision + 1
				}
			}
		}
		for i := range r.Artifacts {
			if affected[r.Artifacts[i].NodeID] {
				r.Artifacts[i].Invalidated = true
			}
		}
		r.Attempts = append(r.Attempts, added...)
		w, err := s.Get(ctx, o, r.WorkflowID)
		if err != nil {
			return err
		}
		if w.Archived {
			return ErrConflict
		}
		status := "running"
		if t := r.entryTrigger(); t != nil {
			status, err = slot(ctx, s.db, w, r.Entry, *t, "", true)
			if err != nil {
				return err
			}
		}
		if err = assignSlot(ctx, s.db, r, status); err != nil {
			return err
		}
		r.FinishedAt = time.Time{}
		r.Error = ""
		r.Retries = append(r.Retries, request)
		basis := r.ContextRevision
		r.ContextRevision++
		if strings.TrimSpace(request.Instruction) != "" {
			r.Contributions = append(r.Contributions, Contribution{ID: stableID("recovery_", request.ID), Kind: "decision", Text: request.Instruction, Basis: basis, Revision: r.ContextRevision, CreatedAt: time.Now().UTC()})
		}
		return nil
	})
}
func (a Attempt) ItemID() string {
	if a.Item != nil {
		return a.Item.ID
	}
	return ""
}

func acceptsPartial(r Run, n Node) bool {
	if n.Kind != "join" || n.JoinPolicy != "partial" || !r.Definition.AllowPartial {
		return false
	}
	count := 0
	for _, dep := range n.DependsOn {
		for _, a := range latestAttempts(r, dep) {
			if a.State == "completed" {
				count++
			}
		}
	}
	minimum := n.MinimumSuccess
	if minimum < 1 {
		minimum = 1
	}
	return count >= minimum
}
