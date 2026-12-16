package automation

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
)

type TriggerState struct {
	Title      string           `json:"title,omitempty"`
	Revision   int64            `json:"revision"`
	NextAt     *time.Time       `json:"next_at,omitempty"`
	Mode       string           `json:"mode"`
	Capacity   int              `json:"capacity"`
	Queued     int              `json:"queued"`
	Unresolved int              `json:"unresolved"`
	Cadence    schedule.Cadence `json:"cadence"`
	Enabled    bool             `json:"enabled"`
	Version    int64            `json:"version"`
}

func (t *Trigger) timed() bool {
	return t.Mode == "schedule" || t.Mode == "completion"
}

func (s *Store) SetTrigger(ctx context.Context, o Owner, id, node string, version int64, enabled bool, expected ...int64) (Workflow, error) {
	return s.setTrigger(ctx, o, id, node, version, enabled, nil, expected...)
}

// Serialize all entry changes and admission. The plan is the only switch.
func (s *Store) setTrigger(ctx context.Context, o Owner, id, node string, version int64, enabled bool, changePlan func(Published, *Trigger) error, expected ...int64) (Workflow, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	w, err := s.Get(ctx, o, id)
	if err != nil {
		return w, err
	}
	p, err := s.Publication(ctx, o, id, version)
	if err != nil {
		return w, err
	}
	var trigger *Trigger
	for _, n := range p.Definition.Nodes {
		if n.ID == node && n.Kind == "trigger" {
			trigger = n.Trigger
			break
		}
	}
	if trigger == nil || w.Archived || w.Plugin != nil {
		return w, ErrInvalid
	}
	if enabled {
		g, e := s.GrantVersion(ctx, o, id, version)
		if e != nil || !g.Enabled || !g.ExpiresAt.After(time.Now()) {
			return w, ErrUnauthorized
		}
	}
	state := w.TriggerStates[node]
	if len(expected) > 0 && state.Revision != expected[0] {
		return w, ErrConflict
	}
	if state.Revision != 0 && state.Version != version && (state.Enabled || !enabled) {
		return w, ErrConflict
	}
	if trigger.timed() {
		if changePlan == nil {
			return w, ErrNotFound
		}
		if err := changePlan(p, trigger); err != nil {
			return w, err
		}
	} else {
		if state.Enabled == enabled && state.Version == version {
			return w, nil
		}
		raw := json.RawMessage(jsonText(schedulePayload{TriggerID: node, WorkflowID: id, Version: version, ProjectID: o.ProjectID, ProjectNamespace: o.Namespace}))
		_, err = schedule.Shared(s.db).Put(ctx, schedule.Plan{ID: schedulePlanID(id, node), Mode: trigger.Mode, Owner: scheduleOwner(o), Enabled: enabled, Overlap: trigger.Overlap, Missed: "latest", QueueLimit: trigger.QueueLimit, MaxConcurrent: trigger.Capacity, Payload: raw}, state.Revision, time.Now().UTC())
		if err != nil {
			return w, scheduleError(err)
		}
	}
	return s.Get(ctx, o, id)
}
func (s *Store) TriggerRun(ctx context.Context, o Owner, id, node, request string, version int64, source string, at time.Time, input json.RawMessage) (Run, error) {
	if source != "manual" && source != "event" && source != "call" && source != "schedule" && source != "completion" {
		return Run{}, ErrInvalid
	}
	p, err := s.Publication(ctx, o, id, version)
	if err != nil {
		return Run{}, err
	}
	var trigger *Trigger
	for _, n := range p.Definition.Nodes {
		if n.ID == node {
			trigger = n.Trigger
		}
	}
	if trigger == nil || trigger.Mode != source {
		return Run{}, ErrInvalid
	}
	if len(input) == 0 {
		input = trigger.Input
		if len(input) == 0 {
			input = json.RawMessage(`{}`)
		}
	}
	return s.createRun(ctx, o, id, request, version, "live", at, node, source, input)
}
func triggerAdmission(ctx context.Context, q rowReader, w Workflow, p Published, entry, source string, legacy *Trigger) (string, error) {
	g, err := decodeRow[Grant](q.QueryRowContext(ctx, "SELECT body FROM grants WHERE workflow_id=? AND version=?", w.ID, p.Version))
	if err != nil {
		return "", err
	}
	if !g.Enabled || !g.ExpiresAt.After(time.Now()) {
		return "", ErrUnauthorized
	}
	if entry == "" && legacy == nil {
		return "ready", nil
	}
	state := w.TriggerStates[entry]
	if source != "manual" && (!state.Enabled || state.Version != p.Version) {
		return "", ErrUnauthorized
	}
	trigger := triggerFor(p.Definition, entry)
	if legacy != nil {
		trigger = legacy
	}
	if trigger == nil {
		return "", ErrInvalid
	}
	if stopped, err := triggerStopped(ctx, q, w.ID, p.Version, entry, *trigger); err != nil {
		return "", err
	} else if stopped {
		return "", ErrConflict
	}
	return slot(ctx, q, w, entry, *trigger, "", false)
}

type rowReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func slot(ctx context.Context, q rowReader, w Workflow, entry string, t Trigger, head string, retry bool) (string, error) {
	capacity := t.Capacity
	if state := w.TriggerStates[entry]; state.Enabled && state.Capacity > 0 {
		capacity = min(capacity, state.Capacity)
	}
	var queued, active, limit int
	var first string
	err := q.QueryRowContext(ctx, `WITH line AS (SELECT id,json_extract(body,'$.status') AS state,json_extract(body,'$.capacity') AS cap,json_extract(body,'$.queue_order') AS seq FROM runs WHERE `+activeRunPredicate+` AND workflow_id=? AND coalesce(json_extract(body,'$.entry'),'')=?) SELECT count(*) FILTER(WHERE state='queued'),count(*) FILTER(WHERE state!='queued'),coalesce(min(cap) FILTER(WHERE state!='queued' AND cap>0),?),coalesce((SELECT id FROM line WHERE state='queued' ORDER BY seq LIMIT 1),'') FROM line`, w.ID, entry, capacity).Scan(&queued, &active, &limit, &first)
	if err != nil {
		return "", err
	}
	var unknown int
	if err = q.QueryRowContext(ctx, "SELECT count(*) FROM timer_receipts WHERE plan_id=? AND state IN ('unknown','dispatching')", schedulePlanID(w.ID, entry)).Scan(&unknown); err != nil {
		return "", err
	}
	if active+unknown < min(limit, capacity) && first == head {
		return "ready", nil
	}
	if head != "" {
		return "queued", nil
	}
	if t.Overlap == "skip" && !retry {
		return "skipped", nil
	}
	if t.Overlap == "queue" && queued < t.QueueLimit {
		return "queued", nil
	}
	return "", ErrConflict
}
func assignSlot(ctx context.Context, q rowReader, r *Run, status string) error {
	r.Status = status
	r.DeadlineAt = time.Now().UTC().Add(time.Duration(r.Definition.TimeoutSeconds) * time.Second)
	if t := triggerFor(r.Definition, r.Entry); t != nil {
		r.Capacity = t.Capacity
	}
	if status == "skipped" {
		r.FinishedAt = time.Now().UTC()
	}
	if status != "queued" {
		return nil
	}
	r.DeadlineAt = time.Time{}
	return q.QueryRowContext(ctx, `SELECT coalesce(max(json_extract(body,'$.queue_order')),0)+1 FROM runs WHERE workflow_id=? AND coalesce(json_extract(body,'$.entry'),'')=?`, r.WorkflowID, r.Entry).Scan(&r.QueueOrder)
}
func (r Run) entryTrigger() *Trigger {
	if t := triggerFor(r.Definition, r.Entry); t != nil {
		return t
	}
	if r.Entry == "" && r.Capacity > 0 {
		return &Trigger{Capacity: r.Capacity}
	}
	return nil
}
func (s *Store) admitQueued(ctx context.Context, o Owner, id string) (Run, error) {
	return s.UpdateRun(ctx, o, id, func(r *Run) error {
		if r.Status != "queued" {
			return nil
		}
		t := r.entryTrigger()
		if t == nil {
			return ErrInvalid
		}
		w, err := s.Get(ctx, o, r.WorkflowID)
		if err != nil {
			return err
		}
		g, err := s.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
		if err != nil {
			return err
		}
		if !g.Enabled || !g.ExpiresAt.After(time.Now()) {
			r.Status = "canceled"
			r.CancelRequested = true
			r.FinishedAt = time.Now().UTC()
			return nil
		}
		status, err := slot(ctx, s.db, w, r.Entry, *t, r.ID, false)
		if err != nil || status == "queued" {
			return err
		}
		return assignSlot(ctx, s.db, r, status)
	})
}

func triggerStopped(ctx context.Context, q rowReader, id string, version int64, entry string, t Trigger) (bool, error) {
	if !t.StopAt.IsZero() && !time.Now().Before(t.StopAt) {
		return true, nil
	}
	if t.MaxRuns > 0 {
		var count int
		err := q.QueryRowContext(ctx, `SELECT count(*) FROM runs WHERE workflow_id=? AND json_extract(body,'$.definition_version')=? AND coalesce(json_extract(body,'$.entry'),'')=? AND json_extract(body,'$.status')!='skipped'`, id, version, entry).Scan(&count)
		if err != nil {
			return false, err
		}
		if count >= t.MaxRuns {
			return true, nil
		}
	}
	if t.Mode == "completion" && !t.ContinueOnFailure {
		var status string
		err := q.QueryRowContext(ctx, `SELECT json_extract(body,'$.status') FROM runs WHERE workflow_id=? AND json_extract(body,'$.definition_version')=? AND coalesce(json_extract(body,'$.entry'),'')=? ORDER BY rowid DESC LIMIT 1`, id, version, entry).Scan(&status)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return false, err
		}
		return status == "failed" || status == "partial" || status == "canceled", nil
	}
	return false, nil
}
