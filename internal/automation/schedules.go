package automation

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"time"

	"github.com/floegence/redevplugin/v3/pkg/schedule"
)

// Schedules adapts the published scheduler to immutable workflow publications.
// The scheduler owns cadence and claims; this store remains the run authority.
type Schedules struct {
	Store     *Store
	Plans     *schedule.Store
	Authorize func(context.Context, Owner, Run) error
}
type ScheduleInput struct {
	TriggerID  string           `json:"trigger_id,omitempty"`
	Revision   int64            `json:"revision"`
	Version    int64            `json:"version"`
	Enabled    bool             `json:"enabled"`
	Cadence    schedule.Cadence `json:"cadence"`
	Overlap    string           `json:"overlap"`
	Missed     string           `json:"missed"`
	QueueLimit int              `json:"queue_limit"`
}
type ScheduleView struct {
	ScheduleInput
	ID     string     `json:"id"`
	NextAt *time.Time `json:"next_at,omitempty"`
}
type schedulePayload struct {
	TriggerID  string `json:"trigger_id,omitempty"`
	WorkflowID string `json:"workflow_id"`
	Version    int64  `json:"version"`
}

func schedulePlanID(id, trigger string) string {
	if trigger == "" {
		return id
	}
	return stableID("plan_", id, trigger)
}
func scheduleOwner(o Owner) schedule.Owner {
	return schedule.Owner{Kind: "redeven.automation", Subject: o.User, Environment: o.Environment}
}
func scheduleError(err error) error {
	switch {
	case errors.Is(err, schedule.ErrNotFound):
		return ErrNotFound
	case errors.Is(err, schedule.ErrConflict):
		return ErrConflict
	case errors.Is(err, schedule.ErrInvalid):
		return ErrInvalid
	}
	return err
}
func planView(p schedule.Plan) (ScheduleView, error) {
	var payload schedulePayload
	if json.Unmarshal(p.Payload, &payload) != nil || schedulePlanID(payload.WorkflowID, payload.TriggerID) != p.ID || payload.Version < 1 {
		return ScheduleView{}, ErrInvalid
	}
	v := ScheduleView{ID: p.ID, ScheduleInput: ScheduleInput{TriggerID: payload.TriggerID, Revision: p.Revision, Version: payload.Version, Enabled: p.Enabled, Cadence: p.Cadence, Overlap: p.Overlap, Missed: p.Missed, QueueLimit: p.QueueLimit}}
	if !p.NextAt.IsZero() {
		next := p.NextAt
		v.NextAt = &next
	}
	return v, nil
}
func (s *Schedules) Get(ctx context.Context, o Owner, id string, trigger ...string) (*ScheduleView, error) {
	if _, err := s.Store.Get(ctx, o, id); err != nil {
		return nil, err
	}
	planID := id
	if len(trigger) > 0 {
		planID = schedulePlanID(id, trigger[0])
	}
	p, err := s.Plans.Get(ctx, scheduleOwner(o), planID)
	if errors.Is(err, schedule.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, scheduleError(err)
	}
	v, err := planView(p)
	return &v, err
}
func (s *Schedules) Save(ctx context.Context, o Owner, id string, input ScheduleInput) (ScheduleView, error) {
	w, err := s.Store.Get(ctx, o, id)
	if err != nil {
		return ScheduleView{}, err
	}
	if w.Archived || w.Plugin != nil {
		return ScheduleView{}, ErrConflict
	}
	p, err := s.Store.Publication(ctx, o, id, input.Version)
	if err != nil {
		return ScheduleView{}, err
	}
	if input.Enabled {
		r := Run{WorkflowID: id, DefinitionVersion: p.Version, Definition: p.Definition}
		if s.Authorize == nil {
			return ScheduleView{}, ErrUnauthorized
		}
		if err = s.Authorize(ctx, o, r); err != nil {
			return ScheduleView{}, err
		}
	}
	maxConcurrent := 1
	if p.Definition.Format == FlowFormat {
		var node *Node
		for _, n := range p.Definition.Nodes {
			if n.ID == input.TriggerID {
				copy := n
				node = &copy
			}
		}
		if node == nil || node.Trigger == nil || node.Trigger.Cadence == nil || jsonText(*node.Trigger.Cadence) != jsonText(input.Cadence) {
			return ScheduleView{}, ErrInvalid
		}
		input.Overlap = node.Trigger.Overlap
		input.QueueLimit = node.Trigger.QueueLimit
		maxConcurrent = node.Trigger.Capacity
	}
	raw, _ := json.Marshal(schedulePayload{WorkflowID: id, Version: input.Version, TriggerID: input.TriggerID})
	plan, err := s.Plans.Put(ctx, schedule.Plan{ID: schedulePlanID(id, input.TriggerID), Owner: scheduleOwner(o), Enabled: input.Enabled, Cadence: input.Cadence, Overlap: input.Overlap, Missed: input.Missed, QueueLimit: input.QueueLimit, MaxConcurrent: maxConcurrent, Payload: raw}, input.Revision, time.Now().UTC())
	if err != nil {
		return ScheduleView{}, scheduleError(err)
	}
	if input.TriggerID != "" {
		if _, err = s.Store.SetTrigger(ctx, o, id, input.TriggerID, input.Version, input.Enabled); err != nil {
			return ScheduleView{}, err
		}
	}
	return planView(plan)
}
func (s *Schedules) Pause(ctx context.Context, o Owner, id string) error {
	w, readErr := s.Store.Get(ctx, o, id)
	if readErr != nil {
		return readErr
	}
	for node, state := range w.TriggerStates {
		if !state.Enabled {
			continue
		}
		if _, err := s.Store.SetTrigger(ctx, o, id, node, state.Version, false); err != nil {
			return err
		}
		plan, err := s.Plans.Get(ctx, scheduleOwner(o), schedulePlanID(id, node))
		if errors.Is(err, schedule.ErrNotFound) {
			continue
		}
		if err != nil {
			return scheduleError(err)
		}
		plan.Enabled = false
		if _, err = s.Plans.Put(ctx, plan, plan.Revision, time.Now().UTC()); err != nil {
			return scheduleError(err)
		}
	}
	p, err := s.Plans.Get(ctx, scheduleOwner(o), id)
	if errors.Is(err, schedule.ErrNotFound) {
		return nil
	}
	if err != nil {
		return scheduleError(err)
	}
	if !p.Enabled {
		return nil
	}
	p.Enabled = false
	_, err = s.Plans.Put(ctx, p, p.Revision, time.Now().UTC())
	return scheduleError(err)
}
func (s *Schedules) Claims(ctx context.Context, o Owner, id string) ([]schedule.Claim, error) {
	if _, err := s.Store.Get(ctx, o, id); err != nil {
		return nil, err
	}
	plans, err := s.Plans.List(ctx, scheduleOwner(o))
	if err != nil {
		return nil, scheduleError(err)
	}
	out := []schedule.Claim{}
	for _, plan := range plans {
		var payload schedulePayload
		if json.Unmarshal(plan.Payload, &payload) != nil || payload.WorkflowID != id || schedulePlanID(id, payload.TriggerID) != plan.ID {
			continue
		}
		claims, err := s.Plans.Claims(ctx, scheduleOwner(o), plan.ID)
		if err != nil {
			return nil, scheduleError(err)
		}
		out = append(out, claims...)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].ScheduledAt.Equal(out[j].ScheduledAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].ScheduledAt.After(out[j].ScheduledAt)
	})
	if len(out) > 1000 {
		out = out[:1000]
	}
	return out, nil
}
func (s *Schedules) claim(c schedule.Claim) (Owner, schedulePayload, error) {
	var p schedulePayload
	if c.Owner.Kind != "redeven.automation" || json.Unmarshal(c.Payload, &p) != nil || schedulePlanID(p.WorkflowID, p.TriggerID) != c.PlanID || p.Version < 1 {
		return Owner{}, p, ErrInvalid
	}
	o := Owner{User: c.Owner.Subject, Environment: c.Owner.Environment}
	if !o.valid() {
		return o, p, ErrInvalid
	}
	return o, p, nil
}
func (s *Schedules) Submit(ctx context.Context, c schedule.Claim) (schedule.Receipt, error) {
	o, p, err := s.claim(c)
	if err != nil {
		return schedule.Receipt{}, err
	}
	// A retained admission takes precedence over a subsequently paused plan.
	if r, e := s.Store.RunForRequest(ctx, o, c.ID); e == nil {
		return scheduleReceipt(r), nil
	} else if !errors.Is(e, ErrNotFound) {
		return schedule.Receipt{}, e
	}
	w, err := s.Store.Get(ctx, o, p.WorkflowID)
	if err != nil {
		return schedule.Receipt{}, err
	}
	plan, err := s.Plans.Get(ctx, c.Owner, c.PlanID)
	if err != nil {
		return schedule.Receipt{}, err
	}
	if w.Archived || w.Plugin != nil || !plan.Enabled || plan.Revision != c.PlanRevision {
		return schedule.Receipt{Outcome: "not_committed"}, nil
	}
	pub, err := s.Store.Publication(ctx, o, p.WorkflowID, p.Version)
	if err != nil {
		return schedule.Receipt{}, err
	}
	if s.Authorize == nil {
		return schedule.Receipt{Outcome: "not_committed"}, nil
	}
	if err = s.Authorize(ctx, o, Run{WorkflowID: p.WorkflowID, DefinitionVersion: p.Version, Definition: pub.Definition}); err != nil {
		return schedule.Receipt{Outcome: "not_committed"}, nil
	}
	if p.TriggerID != "" {
		for _, n := range pub.Definition.Nodes {
			if n.ID != p.TriggerID || n.Trigger == nil {
				continue
			}
			stopped, e := s.Store.triggerStopped(ctx, p.WorkflowID, p.Version, p.TriggerID, *n.Trigger)
			if e != nil {
				return schedule.Receipt{}, e
			}
			if stopped {
				if e = s.pauseTriggerVersion(ctx, o, p.WorkflowID, p.TriggerID, p.Version); e != nil {
					return schedule.Receipt{}, e
				}
				return schedule.Receipt{Outcome: "not_committed"}, nil
			}
		}
	}
	var r Run
	if p.TriggerID != "" {
		source := "schedule"
		if plan.Cadence.Kind == "completion" {
			source = "completion"
		}
		r, err = s.Store.TriggerRun(ctx, o, p.WorkflowID, p.TriggerID, c.ID, p.Version, source, c.ScheduledAt, nil)
	} else {
		r, err = s.Store.CreateRun(ctx, o, p.WorkflowID, c.ID, p.Version, "live", c.ScheduledAt)
	}
	if err != nil {
		if errors.Is(err, ErrConflict) || errors.Is(err, ErrUnauthorized) || errors.Is(err, ErrInvalid) {
			return schedule.Receipt{Outcome: "not_committed"}, nil
		}
		return schedule.Receipt{}, err
	}
	return scheduleReceipt(r), nil
}
func (s *Schedules) Inspect(ctx context.Context, c schedule.Claim) (schedule.Receipt, error) {
	o, p, err := s.claim(c)
	if err != nil {
		return schedule.Receipt{}, err
	}
	r, err := s.Store.RunForRequest(ctx, o, c.ID)
	if errors.Is(err, ErrNotFound) {
		return schedule.Receipt{Outcome: "not_committed"}, nil
	}
	if err != nil {
		return schedule.Receipt{}, err
	}
	if r.WorkflowID != p.WorkflowID || r.DefinitionVersion != p.Version || !r.ScheduledAt.Equal(c.ScheduledAt) {
		return schedule.Receipt{}, ErrConflict
	}
	// Observation reads only the canonical admission/outcome. Revocation stops
	// further effects in Engine, but must not erase or hide an existing receipt.
	if p.TriggerID != "" && terminal(r.Status) {
		for _, n := range r.Definition.Nodes {
			if n.ID != p.TriggerID || n.Trigger == nil {
				continue
			}
			stopped, err := s.Store.triggerStopped(ctx, r.WorkflowID, r.DefinitionVersion, r.Entry, *n.Trigger)
			if err != nil {
				return schedule.Receipt{}, err
			}
			if stopped {
				if err := s.pauseTriggerVersion(ctx, o, p.WorkflowID, p.TriggerID, p.Version); err != nil {
					return schedule.Receipt{}, err
				}
			}
		}
	}
	return scheduleReceipt(r), nil
}
func scheduleReceipt(r Run) schedule.Receipt {
	receipt := schedule.Receipt{Reference: r.ID}
	switch r.Status {
	case "completed":
		receipt.Outcome = "completed"
	case "failed", "partial":
		receipt.Outcome = "failed"
	case "skipped":
		receipt.Outcome = "not_committed"
	case "canceled":
		receipt.Outcome = "canceled"
	}
	return receipt
}
func (s *Store) RunForRequest(ctx context.Context, o Owner, request string) (Run, error) {
	if !o.valid() || !identityPattern.MatchString(request) {
		return Run{}, ErrNotFound
	}
	return decodeRow[Run](s.db.QueryRowContext(ctx, "SELECT body FROM runs WHERE request_id=? AND owner_user=? AND owner_env=?", request, o.User, o.Environment))
}

// Pause a retained version without disabling a more recent publication.
func (s *Schedules) pauseTriggerVersion(ctx context.Context, o Owner, id, node string, version int64) error {
	w, err := s.Store.Get(ctx, o, id)
	if err != nil {
		return err
	}
	state := w.TriggerStates[node]
	if state.Version != version || !state.Enabled {
		return nil
	}
	_, err = s.SetTrigger(ctx, o, id, node, version, false)
	return err
}
func (s *Schedules) SetTrigger(ctx context.Context, o Owner, id, node string, version int64, enabled bool) (Workflow, error) {
	if enabled {
		return s.Store.SetTrigger(ctx, o, id, node, version, true)
	}
	w, err := s.Store.SetTrigger(ctx, o, id, node, version, false)
	if err != nil {
		return w, err
	}
	p, err := s.Plans.Get(ctx, scheduleOwner(o), schedulePlanID(id, node))
	if errors.Is(err, schedule.ErrNotFound) {
		return w, nil
	}
	if err != nil {
		return w, scheduleError(err)
	}
	if p.Enabled {
		p.Enabled = false
		_, err = s.Plans.Put(ctx, p, p.Revision, time.Now().UTC())
	}
	return w, scheduleError(err)
}
