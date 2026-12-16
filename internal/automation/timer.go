package automation

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
)

func (s *Store) Plans() *schedule.Store { return schedule.Shared(s.db) }
func (s *Schedules) Run(ctx context.Context, report func(error)) error {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	startup := true
	for ctx.Err() == nil {
		if err := s.Tick(ctx, time.Now().UTC(), startup); err != nil && ctx.Err() == nil && report != nil {
			report(err)
		}
		startup = false
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
	}
	return ctx.Err()
}
func (s *Schedules) Tick(ctx context.Context, now time.Time, startup bool) error {
	plans, err := s.Store.Plans().Active(ctx)
	if err != nil {
		return err
	}
	var failures []error
	for _, p := range plans {
		if p.NextAt.After(now) && !startup && !p.Pending {
			continue
		}
		if err = s.advance(ctx, p, now, startup); err != nil {
			failures = append(failures, err)
		}
	}
	return errors.Join(failures...)
}

// Calendar calculation never owns execution capacity. A due occurrence, its
// admission decision and the next date commit in the same workflow transaction.
func (s *Schedules) advance(ctx context.Context, p schedule.Plan, now time.Time, startup bool) error {
	var b schedulePayload
	if json.Unmarshal(p.Payload, &b) != nil || p.ID != schedulePlanID(b.WorkflowID, b.TriggerID) {
		return ErrInvalid
	}
	o := Owner{User: p.Owner.Subject, Environment: p.Owner.Environment, Namespace: b.ProjectNamespace, ProjectID: b.ProjectID}
	if !o.valid() || p.Owner != scheduleOwner(o) {
		return ErrInvalid
	}
	pub, err := s.Store.Publication(ctx, o, b.WorkflowID, b.Version)
	if err != nil {
		return err
	}
	auth := s.authorizePlan(ctx, o, pub)
	s.Store.mu.Lock()
	defer s.Store.mu.Unlock()
	w, err := s.Store.Get(ctx, o, b.WorkflowID)
	if err != nil {
		return err
	}
	state := w.TriggerStates[b.TriggerID]
	if w.Archived || !state.Enabled || state.Revision != p.Revision || state.Version != b.Version || state.NextAt != nil && !p.NextAt.Equal(*state.NextAt) || state.NextAt == nil && !p.NextAt.IsZero() {
		return nil
	}
	tx, err := s.Store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	t := triggerFor(pub.Definition, b.TriggerID)
	var legacy *Trigger
	if t == nil {
		if b.TriggerID != "" || pub.Definition.Format == FlowFormat {
			return ErrInvalid
		}
		legacy = &Trigger{Capacity: max(p.MaxConcurrent, 1), Overlap: p.Overlap, QueueLimit: p.QueueLimit}
		t = legacy
	}
	stop, err := triggerStopped(ctx, tx, w.ID, b.Version, b.TriggerID, *t)
	if err != nil {
		return err
	}
	if stop || errors.Is(auth, ErrUnauthorized) {
		w.TriggerStates = map[string]TriggerState{b.TriggerID: state}
		if err = pausePlans(tx, w, nil, false); err != nil {
			return err
		}
		return tx.Commit()
	}
	if auth != nil {
		return auth
	}
	pending, err := schedule.Pending(ctx, tx, p.ID)
	if err != nil {
		return err
	}
	if p.NextAt.IsZero() && p.Cadence.Kind == "completion" && len(pending) == 0 {
		var active int
		err = tx.QueryRowContext(ctx, `SELECT count(*) FROM timer_receipts c LEFT JOIN runs r ON r.id=c.reference WHERE c.plan_id=? AND c.state IN ('accepted','unknown','dispatching') AND (r.id IS NULL OR json_extract(r.body,'$.status') NOT IN ('completed','partial','canceled','failed','skipped'))`, p.ID).Scan(&active)
		if err != nil || active != 0 {
			return err
		}
		var last string
		err = tx.QueryRowContext(ctx, `SELECT coalesce((SELECT json_extract(r.body,'$.finished_at') FROM timer_receipts c JOIN runs r ON r.id=c.reference WHERE c.plan_id=? AND c.revision=? ORDER BY c.due DESC LIMIT 1),'')`, p.ID, p.Revision).Scan(&last)
		if err != nil {
			return err
		}
		at, parseErr := time.Parse(time.RFC3339Nano, last)
		if parseErr != nil || at.IsZero() {
			at = now
		}
		p.NextAt, err = p.Cadence.Next(at)
		if err != nil {
			return err
		}
	}
	due, next, err := p.Due(now, startup)
	if err != nil {
		return err
	}
	p.NextAt = next
	for _, c := range append(pending, due...) {
		if c.PlanRevision != p.Revision || string(c.Payload) != string(p.Payload) {
			return ErrConflict
		}
		source := "schedule"
		if p.Cadence.Kind == "completion" {
			source = "completion"
		}
		r, err := s.Store.admit(ctx, tx, o, w, pub, c.ID, "live", c.ScheduledAt, b.TriggerID, source, t.Input, legacy)
		if err != nil && !errors.Is(err, ErrConflict) {
			return err
		}
		if errors.Is(err, ErrConflict) {
			var count int
			if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM runs WHERE owner_user=? AND owner_env=? AND request_id=?", o.User, o.Environment, scopedRequestID(o, c.ID)).Scan(&count); err != nil {
				return err
			}
			if count != 0 {
				return ErrConflict
			}
			if c.State == "queued" {
				// Retain the head, but settle newer due times (including latest-only coalescing).
				continue
			}
			if p.Overlap == "latest" {
				if _, err = tx.Exec("UPDATE timer_receipts SET state='discarded',outcome='coalesced' WHERE plan_id=? AND state='queued'", p.ID); err != nil {
					return err
				}
				if err = schedule.Queue(ctx, tx, c); err != nil {
					return err
				}
				continue
			}
		}
		if err = schedule.SaveOccurrence(ctx, tx, c, r.ID); err != nil {
			return err
		}
	}
	if err = schedule.SaveNext(ctx, tx, p); err != nil {
		return err
	}
	return tx.Commit()
}
