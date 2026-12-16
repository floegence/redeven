package schedule

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"fmt"
	"time"
)

func (s *Store) Active(ctx context.Context) ([]Plan, error) {
	plans, err := readPlans(ctx, s.db, `WHERE json_extract(body,'$.enabled')=1 AND json_extract(body,'$.mode') IS NULL`, nil)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, "SELECT DISTINCT plan_id FROM timer_receipts WHERE state='queued'")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	pending := map[string]bool{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		pending[id] = true
	}
	for i := range plans {
		plans[i].Pending = pending[plans[i].ID]
	}
	return plans, rows.Err()
}
func (p Plan) Due(now time.Time, startup bool) ([]Claim, time.Time, error) {
	if p.Mode != "" || p.NextAt.IsZero() || p.NextAt.After(now) {
		return nil, p.NextAt, nil
	}
	latest, next, err := p.Cadence.due(p.NextAt, now)
	if err != nil {
		return nil, time.Time{}, err
	}
	if startup && p.Missed == "skip" {
		if p.Cadence.Kind == "completion" {
			next, err = p.Cadence.Next(now)
		}
		return nil, next, err
	}
	at := latest
	if p.Overlap == "queue" && !startup {
		at = p.NextAt
	}
	var due []Claim
	for len(due) < p.QueueLimit+p.capacity() && !at.After(latest) {
		due = append(due, Claim{ID: occurrenceID(p, at), PlanID: p.ID, PlanRevision: p.Revision, Owner: p.Owner, Payload: p.Payload, ScheduledAt: at})
		if at.Equal(latest) {
			break
		}
		at, err = p.Cadence.Next(at)
		if err != nil {
			return nil, time.Time{}, err
		}
	}
	return due, next, nil
}
func Pending(ctx context.Context, tx *sql.Tx, id string) ([]Claim, error) {
	return readClaims(ctx, tx, `WHERE plan_id=? AND state='queued' ORDER BY due,id`, id)
}
func Queue(ctx context.Context, tx *sql.Tx, c Claim) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO timer_receipts(id,plan_id,revision,owner,due,state,payload) VALUES(?,?,?,?,?,'queued',?)`, c.ID, c.PlanID, c.PlanRevision, c.Owner.key(), c.ScheduledAt.UnixMilli(), string(c.Payload))
	return err
}
func SaveOccurrence(ctx context.Context, tx *sql.Tx, c Claim, ref string) error {
	state, outcome := "accepted", ""
	if ref == "" {
		state, outcome = "completed", "not_committed"
	}
	if c.State == "queued" {
		_, err := tx.ExecContext(ctx, `UPDATE timer_receipts SET state=?,reference=?,outcome=? WHERE id=? AND state='queued'`, state, ref, outcome, c.ID)
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO timer_receipts(`+claimFields+`) VALUES(?,?,?,?,?,?,?,?,?)`, c.ID, c.PlanID, c.PlanRevision, c.Owner.key(), c.ScheduledAt.UnixMilli(), state, string(c.Payload), ref, outcome)
	return err
}
func SaveNext(ctx context.Context, tx *sql.Tx, p Plan) error { return writePlan(ctx, tx, p) }

// Retain the request identity used by previously published runtimes.
func occurrenceID(p Plan, at time.Time) string {
	sum := sha256.Sum256([]byte(fmt.Sprintf("%s\x00%d\x00%d", p.ID, p.Revision, at.UnixMilli())))
	return fmt.Sprintf("schedule_%x", sum[:16])
}

func (s *Store) ForWorkflow(ctx context.Context, o Owner, id string) ([]Plan, error) {
	return readPlans(ctx, s.db, `WHERE owner=? AND json_extract(body,'$.payload.workflow_id')=?`, []any{o.key(), id})
}

// Accepted receipts link to one authoritative run. Never write a second lifecycle.
func (s *Store) History(ctx context.Context, o Owner, id, requestPrefix string) ([]Claim, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT c.id,c.plan_id,c.revision,c.owner,c.due,c.state,c.payload,c.reference,c.outcome,json_extract(r.body,'$.status') FROM timer_receipts c LEFT JOIN runs r ON r.id=c.reference AND r.owner_user=? AND r.owner_env=? AND r.request_id=(? || c.id) WHERE c.owner=? AND c.plan_id=? ORDER BY c.due DESC,c.id LIMIT 1000`, o.Subject, o.Environment, requestPrefix, o.key(), id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Claim
	for rows.Next() {
		var status sql.NullString
		c, err := scanClaim(rows, &status)
		if err != nil {
			return nil, err
		}
		if c.State == "accepted" {
			if !status.Valid {
				return nil, ErrInvalid
			}
			switch status.String {
			case "completed", "failed", "canceled":
				c.State, c.Outcome = "completed", status.String
			case "partial":
				c.State, c.Outcome = "completed", "failed"
			case "skipped":
				c.State, c.Outcome = "completed", "not_committed"
			case "queued":
				c.State = "queued"
			}
		}
		out = append(out, c)
	}
	return out, rows.Err()
}
