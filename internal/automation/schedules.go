package automation

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
)

// Schedules binds the workflow scheduler to immutable workflow publications.
// The scheduler owns cadence and claims; this store remains the run authority.
type Schedules struct {
	Store         *Store
	Authorize     func(context.Context, Owner, Run) error
	ProjectActive func(context.Context, Owner) bool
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
	TriggerID        string `json:"trigger_id,omitempty"`
	WorkflowID       string `json:"workflow_id"`
	Version          int64  `json:"version"`
	ProjectID        string `json:"project_id,omitempty"`
	ProjectNamespace string `json:"project_namespace,omitempty"`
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
	p, err := s.Store.Plans().Get(ctx, scheduleOwner(o), planID)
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
	if input.TriggerID != "" {
		var view ScheduleView
		_, err := s.Store.setTrigger(ctx, o, id, input.TriggerID, input.Version, input.Enabled, func(p Published, t *Trigger) error {
			if !t.timed() || t.Cadence == nil || *t.Cadence != input.Cadence {
				return ErrInvalid
			}
			var err error
			view, err = s.savePlan(ctx, o, p, t, input)
			return err
		})
		return view, err
	}
	s.Store.mu.Lock()
	defer s.Store.mu.Unlock()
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
	if p.Definition.Format == FlowFormat {
		return ScheduleView{}, ErrInvalid
	}
	return s.savePlan(ctx, o, p, nil, input)
}

func (s *Schedules) authorizePlan(ctx context.Context, o Owner, p Published) error {
	if s.Authorize == nil || o.ProjectID != "" && (s.ProjectActive == nil || !s.ProjectActive(ctx, o)) {
		return ErrUnauthorized
	}
	return s.Authorize(ctx, o, Run{WorkflowID: p.WorkflowID, DefinitionVersion: p.Version, Definition: p.Definition, ProjectID: p.ProjectID, ProjectNamespace: p.ProjectNamespace})
}

func (s *Schedules) savePlan(ctx context.Context, o Owner, p Published, t *Trigger, input ScheduleInput) (ScheduleView, error) {
	if input.Enabled {
		if err := s.authorizePlan(ctx, o, p); err != nil {
			return ScheduleView{}, err
		}
	}
	maxConcurrent := 1
	if t != nil {
		input.Overlap = t.Overlap
		input.QueueLimit = t.QueueLimit
		maxConcurrent = t.Capacity
	}
	id := p.WorkflowID
	raw, _ := json.Marshal(schedulePayload{WorkflowID: id, Version: input.Version, TriggerID: input.TriggerID, ProjectID: p.ProjectID, ProjectNamespace: p.ProjectNamespace})
	plan, err := s.Store.Plans().Put(ctx, schedule.Plan{ID: schedulePlanID(id, input.TriggerID), Owner: scheduleOwner(o), Enabled: input.Enabled, Cadence: input.Cadence, Overlap: input.Overlap, Missed: input.Missed, QueueLimit: input.QueueLimit, MaxConcurrent: maxConcurrent, Payload: raw}, input.Revision, time.Now().UTC())
	if err != nil {
		return ScheduleView{}, scheduleError(err)
	}
	return planView(plan)
}
func (s *Schedules) Pause(ctx context.Context, o Owner, id string, expected ...int64) error {
	s.Store.mu.Lock()
	defer s.Store.mu.Unlock()
	w, err := s.Store.Get(ctx, o, id)
	if err != nil {
		return err
	}
	tx, err := s.Store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if len(expected) > 0 && expected[0] > 0 {
		state := w.TriggerStates[""]
		if state.Revision != expected[0] {
			return ErrConflict
		}
		w.TriggerStates = map[string]TriggerState{"": state}
	}
	if err = pausePlans(tx, w, nil, false); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Schedules) pausePlan(ctx context.Context, o Owner, id string) error {
	p, err := s.Store.Plans().Get(ctx, scheduleOwner(o), id)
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
	_, err = s.Store.Plans().Put(ctx, p, p.Revision, time.Now().UTC())
	return scheduleError(err)
}
func (s *Schedules) Claims(ctx context.Context, o Owner, id string) ([]schedule.Claim, error) {
	if _, err := s.Store.Get(ctx, o, id); err != nil {
		return nil, err
	}
	plans, err := s.Store.Plans().ForWorkflow(ctx, scheduleOwner(o), id)
	if err != nil {
		return nil, scheduleError(err)
	}
	out := []schedule.Claim{}
	for _, plan := range plans {
		var payload schedulePayload
		if json.Unmarshal(plan.Payload, &payload) != nil || payload.WorkflowID != id || schedulePlanID(id, payload.TriggerID) != plan.ID {
			continue
		}
		claims, err := s.Store.Plans().History(ctx, scheduleOwner(o), plan.ID, scopedRequestID(o, ""))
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
func (s *Store) RunForRequest(ctx context.Context, o Owner, request string) (Run, error) {
	if !o.valid() || !identityPattern.MatchString(request) {
		return Run{}, ErrNotFound
	}
	return s.Run(ctx, o, runIDForOwner(o, request))
}

func (s *Schedules) SetTrigger(ctx context.Context, o Owner, id, node string, version int64, enabled bool, expected ...int64) (Workflow, error) {
	return s.Store.setTrigger(ctx, o, id, node, version, enabled, func(p Published, t *Trigger) error {
		if !enabled {
			return s.pausePlan(ctx, o, schedulePlanID(id, node))
		}
		if !t.timed() {
			return nil
		}
		if t.Cadence == nil {
			return ErrInvalid
		}
		prior, err := s.Get(ctx, o, id, node)
		if err != nil {
			return err
		}
		input := ScheduleInput{TriggerID: node, Version: version, Enabled: true, Cadence: *t.Cadence, Missed: "latest"}
		if prior != nil {
			if prior.Enabled && prior.Version == version {
				// An activation retry must preserve the due time and admitted queue.
				return s.authorizePlan(ctx, o, p)
			}
			input.Revision, input.Missed = prior.Revision, prior.Missed
		}
		_, err = s.savePlan(ctx, o, p, t, input)
		return err
	}, expected...)
}
