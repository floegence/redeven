package automation

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

type TriggerState struct {
	Enabled bool  `json:"enabled"`
	Version int64 `json:"version"`
}

func (t *Trigger) timed() bool {
	return t.Mode == "schedule" || t.Mode == "completion"
}

func (s *Store) SetTrigger(ctx context.Context, o Owner, id, node string, version int64, enabled bool) (Workflow, error) {
	return s.setTrigger(ctx, o, id, node, version, enabled, nil)
}

// Serialize plan changes with admission and publish the trigger state only after
// the scheduler has recorded its part of the transition.
func (s *Store) setTrigger(ctx context.Context, o Owner, id, node string, version int64, enabled bool, changePlan func(Published, *Trigger) error) (Workflow, error) {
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
	if changePlan != nil {
		if err := changePlan(p, trigger); err != nil {
			return w, err
		}
	} else if trigger.timed() {
		return w, ErrNotFound // Same unavailable scheduler as the schedule routes.
	}
	if w.TriggerStates == nil {
		w.TriggerStates = map[string]TriggerState{}
	}
	w.TriggerStates[node] = TriggerState{Enabled: enabled, Version: version}
	_, err = s.db.ExecContext(ctx, "UPDATE workflows SET body=? WHERE id=?", encodeWorkflow(w), id)
	return w, err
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
func triggerAdmission(ctx context.Context, s *Store, o Owner, w Workflow, p Published, entry, source string) (string, error) {
	if entry == "" {
		return "ready", nil
	}
	state := w.TriggerStates[entry]
	if source != "manual" && (!state.Enabled || state.Version != p.Version) {
		return "", ErrUnauthorized
	}
	g, err := s.GrantVersion(ctx, o, w.ID, p.Version)
	if err != nil || !g.Enabled || !g.ExpiresAt.After(time.Now()) {
		return "", ErrUnauthorized
	}
	var trigger *Trigger
	for _, n := range p.Definition.Nodes {
		if n.ID == entry {
			trigger = n.Trigger
		}
	}
	if trigger == nil {
		return "", ErrInvalid
	}
	if stopped, err := s.triggerStopped(ctx, w.ID, p.Version, entry, *trigger); err != nil {
		return "", err
	} else if stopped {
		return "", ErrConflict
	}
	var active, queued int
	err = s.db.QueryRowContext(ctx, `SELECT coalesce(sum(CASE WHEN json_extract(body,'$.status')='queued' THEN 1 ELSE 0 END),0),coalesce(sum(CASE WHEN json_extract(body,'$.status') NOT IN ('queued','completed','partial','failed','canceled','skipped') THEN 1 ELSE 0 END),0) FROM runs WHERE workflow_id=? AND json_extract(body,'$.entry')=?`, w.ID, entry).Scan(&queued, &active)
	if err != nil {
		return "", err
	}
	if active < trigger.Capacity {
		return "ready", nil
	}
	if trigger.Overlap == "skip" {
		return "skipped", nil
	}
	if trigger.Overlap == "queue" && queued < trigger.QueueLimit {
		return "queued", nil
	}
	return "", ErrConflict
}
func (s *Store) admitQueued(ctx context.Context, o Owner, id string) (Run, error) {
	return s.UpdateRun(ctx, o, id, func(r *Run) error {
		if r.Status != "queued" {
			return nil
		}
		var t *Trigger
		for _, n := range r.Definition.Nodes {
			if n.ID == r.Entry {
				t = n.Trigger
			}
		}
		if t == nil {
			return ErrInvalid
		}
		var active int
		err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM runs WHERE workflow_id=? AND json_extract(body,'$.entry')=? AND json_extract(body,'$.status') NOT IN ('queued','completed','partial','failed','canceled','skipped')`, r.WorkflowID, r.Entry).Scan(&active)
		if err != nil {
			return err
		}
		if active >= t.Capacity {
			return nil
		}
		var first string
		err = s.db.QueryRowContext(ctx, `SELECT id FROM runs WHERE workflow_id=? AND json_extract(body,'$.entry')=? AND json_extract(body,'$.status')='queued' ORDER BY rowid LIMIT 1`, r.WorkflowID, r.Entry).Scan(&first)
		if err != nil {
			return err
		}
		if first != r.ID {
			return nil
		}
		r.Status = "ready"
		r.DeadlineAt = time.Now().UTC().Add(time.Duration(r.Definition.TimeoutSeconds) * time.Second)
		return nil
	})
}

func (s *Store) triggerStopped(ctx context.Context, id string, version int64, entry string, t Trigger) (bool, error) {
	if !t.StopAt.IsZero() && !time.Now().Before(t.StopAt) {
		return true, nil
	}
	if t.MaxRuns > 0 {
		var count int
		err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM runs WHERE workflow_id=? AND json_extract(body,'$.definition_version')=? AND json_extract(body,'$.entry')=? AND json_extract(body,'$.status')!='skipped'`, id, version, entry).Scan(&count)
		if err != nil {
			return false, err
		}
		if count >= t.MaxRuns {
			return true, nil
		}
	}
	if t.Mode == "completion" && !t.ContinueOnFailure {
		var status string
		err := s.db.QueryRowContext(ctx, `SELECT json_extract(body,'$.status') FROM runs WHERE workflow_id=? AND json_extract(body,'$.definition_version')=? AND json_extract(body,'$.entry')=? ORDER BY rowid DESC LIMIT 1`, id, version, entry).Scan(&status)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return false, err
		}
		return status == "failed" || status == "partial" || status == "canceled", nil
	}
	return false, nil
}
