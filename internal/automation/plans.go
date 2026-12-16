package automation

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
)

type PlanDecision struct {
	Revision int64 `json:"revision"`
	Keep     bool  `json:"keep"`
}

func triggerFor(d Definition, id string) *Trigger {
	for _, n := range d.Nodes {
		if n.ID == id && n.Kind == "trigger" {
			return n.Trigger
		}
	}
	return nil
}

// A workflow's public trigger states are a projection, never a second switch.
func (s *Store) withPlans(ctx context.Context, o Owner, w Workflow) (Workflow, error) {
	plans, err := s.Plans().ForWorkflow(ctx, scheduleOwner(o), w.ID)
	if err != nil {
		return w, err
	}
	for _, p := range plans {
		var b schedulePayload
		if json.Unmarshal(p.Payload, &b) != nil {
			return w, ErrInvalid
		}
		if b.WorkflowID != w.ID || b.ProjectID != o.ProjectID || b.ProjectNamespace != o.Namespace {
			continue
		}
		v, err := planView(p)
		if err != nil {
			return w, err
		}
		if w.TriggerStates == nil {
			w.TriggerStates = map[string]TriggerState{}
		}
		mode := p.Mode
		if mode == "" {
			mode = "schedule"
			if p.Cadence.Kind == "completion" {
				mode = "completion"
			}
		}
		st := TriggerState{Version: v.Version, Revision: v.Revision, Enabled: v.Enabled, Mode: mode, NextAt: v.NextAt, Capacity: p.MaxConcurrent, Cadence: p.Cadence}
		if err = s.db.QueryRowContext(ctx, `SELECT count(*) FILTER(WHERE json_extract(body,'$.status')='queued'),count(*) FILTER(WHERE json_extract(body,'$.unresolved')=1) FROM runs WHERE `+activeRunPredicate+` AND workflow_id=? AND coalesce(json_extract(body,'$.entry'),'')=?`, w.ID, b.TriggerID).Scan(&st.Queued, &st.Unresolved); err != nil {
			return w, err
		}
		if b.TriggerID != "" {
			if err = s.db.QueryRowContext(ctx, `SELECT json_extract(n.value,'$.title') FROM publications p,json_each(p.body,'$.definition.nodes') n WHERE p.workflow_id=? AND p.version=? AND json_extract(n.value,'$.id')=?`, w.ID, v.Version, b.TriggerID).Scan(&st.Title); err != nil {
				return w, err
			}
		}
		var pending, unknown int
		if err = s.db.QueryRowContext(ctx, `SELECT count(*) FILTER(WHERE state='queued'),count(*) FILTER(WHERE state IN ('unknown','dispatching')) FROM timer_receipts WHERE plan_id=? AND state IN ('queued','unknown','dispatching')`, p.ID).Scan(&pending, &unknown); err != nil {
			return w, err
		}
		st.Queued += pending
		st.Unresolved += unknown
		w.TriggerStates[b.TriggerID] = st
	}
	return w, nil
}
func pausePlans(tx *sql.Tx, w Workflow, review map[string]PlanDecision, requireReview bool) error {
	enabled := 0
	for id, state := range w.TriggerStates {
		if !state.Enabled {
			continue
		}
		enabled++
		if requireReview {
			decision, ok := review[id]
			if !ok || decision.Revision != state.Revision {
				return ErrConflict
			}
			if decision.Keep {
				continue
			}
		}
		plan := schedulePlanID(w.ID, id)
		result, err := tx.Exec(`UPDATE timer_plans SET revision=revision+1,body=json_set(body,'$.enabled',json('false'),'$.revision',revision+1,'$.next_at','0001-01-01T00:00:00Z') WHERE id=? AND revision=?`, plan, state.Revision)
		if err != nil {
			return err
		}
		if count, err := result.RowsAffected(); err != nil || count != 1 {
			return ErrConflict
		}
		if _, err = tx.Exec(`UPDATE timer_receipts SET state='discarded',outcome='plan_updated' WHERE plan_id=? AND state='queued'`, plan); err != nil {
			return err
		}
		state.Enabled = false
		state.Revision++
		state.NextAt = nil
		w.TriggerStates[id] = state
	}
	if requireReview && enabled != len(review) {
		return ErrConflict
	}
	return nil
}
func migratePlans(tx *sql.Tx) error {
	declared := map[string]bool{}
	var last int64
	for {
		var raw string
		var o Owner
		err := tx.QueryRow("SELECT rowid,body,owner_user,owner_env FROM workflows WHERE rowid>? ORDER BY rowid LIMIT 1", last).Scan(&last, &raw, &o.User, &o.Environment)
		if errors.Is(err, sql.ErrNoRows) {
			break
		}
		if err != nil {
			return err
		}
		var w Workflow
		if json.Unmarshal([]byte(raw), &w) != nil {
			return ErrInvalid
		}
		for id, state := range w.TriggerStates {
			pub, err := decodeRow[Published](tx.QueryRow("SELECT body FROM publications WHERE workflow_id=? AND version=?", w.ID, state.Version))
			if err != nil {
				return err
			}
			t := triggerFor(pub.Definition, id)
			if t == nil {
				return ErrInvalid
			}
			key := schedulePlanID(w.ID, id)
			declared[key] = true
			p, err := decodeRow[schedule.Plan](tx.QueryRow("SELECT body FROM timer_plans WHERE id=?", key))
			if errors.Is(err, ErrNotFound) {
				if t.timed() {
					if state.Enabled && !w.Archived {
						return ErrConflict
					}
					continue
				}
				p = schedule.Plan{Mode: t.Mode, ID: key, Revision: 1, Owner: scheduleOwner(o), Enabled: state.Enabled && !w.Archived, Overlap: t.Overlap, QueueLimit: t.QueueLimit, Missed: "latest", MaxConcurrent: t.Capacity, Payload: json.RawMessage(jsonText(schedulePayload{TriggerID: id, WorkflowID: w.ID, Version: state.Version, ProjectID: w.ProjectID, ProjectNamespace: w.ProjectNamespace}))}
				if _, err = tx.Exec("INSERT INTO timer_plans VALUES(?,?,?,?)", key, p.Revision, jsonText(p.Owner), jsonText(p)); err != nil {
					return err
				}
			} else if err != nil {
				return err
			}
			v, err := planView(p)
			if err != nil || p.Owner != scheduleOwner(o) || v.Version != state.Version || p.Enabled != state.Enabled && !w.Archived {
				return ErrConflict
			}
		}
		if w.TriggerStates != nil {
			if _, err = tx.Exec("UPDATE workflows SET body=json_remove(body,'$.trigger_states') WHERE id=?", w.ID); err != nil {
				return err
			}
		}
	}
	rows, err := tx.Query("SELECT body FROM timer_plans")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		p, err := decodeRow[schedule.Plan](rows)
		if err != nil {
			return err
		}
		v, err := planView(p)
		if err != nil {
			return err
		}
		var b schedulePayload
		if json.Unmarshal(p.Payload, &b) != nil {
			return ErrInvalid
		}
		var archived bool
		var raw string
		if err = tx.QueryRow(`SELECT json_extract(w.body,'$.archived'),p.body FROM workflows w JOIN publications p ON w.id=p.workflow_id WHERE w.id=? AND w.owner_user=? AND w.owner_env=? AND p.version=?`, b.WorkflowID, p.Owner.Subject, p.Owner.Environment, v.Version).Scan(&archived, &raw); err != nil {
			return err
		}
		var pub Published
		if json.Unmarshal([]byte(raw), &pub) != nil || p.Owner.Kind != "redeven.automation" || pub.ProjectID != b.ProjectID || pub.ProjectNamespace != b.ProjectNamespace {
			return ErrInvalid
		}
		if b.TriggerID != "" {
			t := triggerFor(pub.Definition, b.TriggerID)
			if t == nil || p.Enabled && !archived && !declared[p.ID] || t.timed() && (t.Cadence == nil || p.Cadence != *t.Cadence || p.Mode != "") || !t.timed() && t.Mode != p.Mode {
				return ErrConflict
			}
		}
		if archived && p.Enabled {
			if err = pausePlans(tx, Workflow{ID: b.WorkflowID, TriggerStates: map[string]TriggerState{b.TriggerID: {Enabled: true, Revision: p.Revision}}}, nil, false); err != nil {
				return err
			}
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return schedule.VisitReceipts(tx, func(c schedule.Claim) error { return reconcileImportedReceipt(tx, c) })
}

// A historical occurrence can be linked only to its own publication and run.
// A missing response with no matching run stays unresolved and consumes a slot.
func reconcileImportedReceipt(tx *sql.Tx, c schedule.Claim) error {
	var b schedulePayload
	if json.Unmarshal(c.Payload, &b) != nil || c.PlanID != schedulePlanID(b.WorkflowID, b.TriggerID) || b.Version < 1 || c.Owner.Kind != "redeven.automation" {
		return ErrInvalid
	}
	p, err := decodeRow[Published](tx.QueryRow(`SELECT p.body FROM publications p JOIN workflows w ON w.id=p.workflow_id WHERE w.id=? AND p.version=? AND w.owner_user=? AND w.owner_env=?`, b.WorkflowID, b.Version, c.Owner.Subject, c.Owner.Environment))
	if err != nil {
		return err
	}
	owner := Owner{User: c.Owner.Subject, Environment: c.Owner.Environment, ProjectID: b.ProjectID, Namespace: b.ProjectNamespace}
	if !owner.valid() || p.ProjectID != owner.ProjectID || p.ProjectNamespace != owner.Namespace {
		return ErrInvalid
	}
	source := "schedule"
	if b.TriggerID != "" {
		t := triggerFor(p.Definition, b.TriggerID)
		if t == nil || !t.timed() {
			return ErrConflict
		}
		source = t.Mode
	} else if p.Definition.Format == FlowFormat {
		return ErrConflict
	}
	if c.State == "queued" {
		plan, err := decodeRow[schedule.Plan](tx.QueryRow("SELECT body FROM timer_plans WHERE id=?", c.PlanID))
		if err != nil {
			return err
		}
		if !plan.Enabled || plan.Revision != c.PlanRevision || string(plan.Payload) != string(c.Payload) {
			return ErrConflict
		}
	}
	r, err := decodeRow[Run](tx.QueryRow("SELECT body FROM runs WHERE owner_user=? AND owner_env=? AND request_id=?", owner.User, owner.Environment, scopedRequestID(owner, c.ID)))
	if errors.Is(err, ErrNotFound) {
		if c.Reference != "" {
			return ErrConflict
		}
		return nil
	}
	if err != nil {
		return err
	}
	if !runInScope(r, owner) || r.ID != runIDForOwner(owner, c.ID) || r.WorkflowID != b.WorkflowID || r.DefinitionVersion != b.Version || r.Entry != b.TriggerID || r.TriggerID != c.ID || r.Purpose != "live" || r.ScheduledAt.UnixMilli() != c.ScheduledAt.UnixMilli() || c.Reference != "" && r.ID != c.Reference {
		return ErrConflict
	}
	// Format 0 stored no trigger ID. Older acknowledged runs may omit
	// source, and completion-relative schedules also used the empty entry.
	if r.Source != source && !(b.TriggerID == "" && (r.Source == "completion" || r.Source == "" && c.Reference == r.ID)) {
		return ErrConflict
	}
	if c.State == "discarded" {
		return ErrConflict
	}
	if c.State != "completed" {
		_, err = tx.Exec("UPDATE timer_receipts SET state='accepted',reference=?,outcome='' WHERE id=?", r.ID, c.ID)
	}
	return err
}
func (s *Store) stopFuture(ctx context.Context, w Workflow, revoke bool) (Workflow, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return w, err
	}
	defer tx.Rollback()
	if err = pausePlans(tx, w, nil, false); err != nil {
		return w, err
	}
	if revoke {
		if _, err = tx.ExecContext(ctx, `UPDATE grants SET body=json_set(body,'$.enabled',json('false')) WHERE workflow_id=?`, w.ID); err != nil {
			return w, err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE runs SET body=json_set(body,'$.cancel_requested',json('true'),'$.revision',json_extract(body,'$.revision')+1,'$.status',CASE WHEN json_extract(body,'$.status') IN ('queued','ready') THEN 'canceled' ELSE 'canceling' END) WHERE workflow_id=? AND `+activeRunPredicate, w.ID); err != nil {
			return w, err
		}
	} else {
		w.Archived = true
		w.Revision++
		w.UpdatedAt = time.Now().UTC()
		if _, err = tx.ExecContext(ctx, "UPDATE workflows SET body=? WHERE id=?", encodeWorkflow(w), w.ID); err != nil {
			return w, err
		}
	}
	return w, tx.Commit()
}
