package schedule

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"fmt"
	"time"
)

// Retain the request identity used by previously published runtimes.
func occurrenceID(p Plan, at time.Time) string {
	sum := sha256.Sum256([]byte(fmt.Sprintf("%s\x00%d\x00%d", p.ID, p.Revision, at.UnixMilli())))
	return fmt.Sprintf("schedule_%x", sum[:16])
}

func (s *Store) Tick(ctx context.Context, now time.Time, startup bool, limit int) ([]Claim, error) {
	if now.IsZero() || limit < 1 || limit > 100 {
		return nil, ErrInvalid
	}
	var dispatch []Claim
	err := s.transaction(ctx, func(tx *sql.Tx) error {
		plans, err := readPlans(ctx, tx, `WHERE json_extract(body,'$.enabled')=1`, nil)
		if err != nil {
			return err
		}
		for _, p := range plans {
			var active, queued int
			if err = tx.QueryRowContext(ctx, `SELECT count(*) FILTER(WHERE state='queued'),count(*) FILTER(WHERE state IN ('dispatching','unknown','accepted')) FROM timer_receipts WHERE plan_id=? AND state IN ('queued','dispatching','unknown','accepted')`, p.ID).Scan(&queued, &active); err != nil {
				return err
			}
			if !p.NextAt.IsZero() && !p.NextAt.After(now) {
				if err = recordDue(ctx, tx, p, now, startup, active, queued); err != nil {
					return err
				}
			}
			slots := min(limit-len(dispatch), p.capacity()-active)
			if slots <= 0 {
				continue
			}
			ready, err := readClaims(ctx, tx, `WHERE plan_id=? AND state='queued' ORDER BY due,id LIMIT ?`, p.ID, slots)
			if err != nil {
				return err
			}
			for _, c := range ready {
				if _, err = tx.ExecContext(ctx, `UPDATE timer_receipts SET state='dispatching' WHERE id=?`, c.ID); err != nil {
					return err
				}
				c.State = "dispatching"
				dispatch = append(dispatch, c)
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return dispatch, nil
}

func recordDue(ctx context.Context, tx *sql.Tx, p Plan, now time.Time, startup bool, active, queued int) error {
	first := p.NextAt
	latest, future, err := p.Cadence.due(first, now)
	if err != nil {
		return err
	}
	p.NextAt = future
	skip := startup && p.Missed == "skip" || active >= p.capacity() && (p.Overlap == "skip" || p.Overlap == "allow")
	if !skip && p.Overlap == "latest" {
		if _, err = tx.ExecContext(ctx, `UPDATE timer_receipts SET state='discarded',outcome='coalesced' WHERE plan_id=? AND state='queued'`, p.ID); err != nil {
			return err
		}
		queued = 0
	}
	at := latest
	if p.Overlap == "queue" && !startup {
		at = first
	}
	inserted := 0
	for !skip && !at.After(latest) && queued+inserted < p.QueueLimit {
		if _, err = tx.ExecContext(ctx, `INSERT INTO timer_receipts(id,plan_id,revision,owner,due,state,payload) VALUES(?,?,?,?,?,'queued',?) ON CONFLICT(plan_id,revision,due) DO NOTHING`, occurrenceID(p, at), p.ID, p.Revision, p.Owner.key(), at.UnixMilli(), string(p.Payload)); err != nil {
			return err
		}
		inserted++
		if at.Equal(latest) {
			break
		}
		at, err = p.Cadence.Next(at)
		if err != nil {
			return err
		}
	}
	if p.Cadence.Kind == "completion" && inserted == 0 && queued == 0 && active == 0 {
		p.NextAt, err = p.Cadence.Next(now)
		if err != nil {
			return err
		}
	}
	return writePlan(ctx, tx, p)
}

type Receipt struct {
	Reference string
	Outcome   string
}
type Dispatcher interface {
	Submit(context.Context, Claim) (Receipt, error)
	Inspect(context.Context, Claim) (Receipt, error)
}

func (s *Store) Accept(ctx context.Context, o Owner, id, ref string) error {
	if !validKey(ref, 512) {
		return ErrInvalid
	}
	return s.record(ctx, o, id, Receipt{Reference: ref}, time.Now().UTC())
}
func (s *Store) Resolve(ctx context.Context, o Owner, id, outcome string, now time.Time) error {
	if outcome == "" {
		return ErrInvalid
	}
	return s.record(ctx, o, id, Receipt{Outcome: outcome}, now)
}
func (s *Store) record(ctx context.Context, o Owner, id string, r Receipt, now time.Time) error {
	if now.IsZero() || !o.valid() || r.Reference != "" && !validKey(r.Reference, 512) {
		return ErrInvalid
	}
	state := "completed"
	switch r.Outcome {
	case "":
		if r.Reference == "" {
			return ErrInvalid
		}
		state = "accepted"
	case "unknown":
		state = "unknown"
	case "completed", "failed", "canceled", "not_committed":
	default:
		return ErrInvalid
	}
	return s.transaction(ctx, func(tx *sql.Tx) error {
		cs, err := readClaims(ctx, tx, `WHERE id=? AND owner=?`, id, o.key())
		if err != nil {
			return err
		}
		if len(cs) != 1 {
			return ErrNotFound
		}
		c := cs[0]
		if r.Reference == "" {
			r.Reference = c.Reference
		}
		if c.Reference != "" && c.Reference != r.Reference {
			return ErrConflict
		}
		if c.State == state && c.Outcome == r.Outcome && c.Reference == r.Reference {
			return nil
		}
		switch c.State {
		case "dispatching", "accepted", "unknown":
		default:
			return ErrConflict
		}
		if _, err = tx.ExecContext(ctx, `UPDATE timer_receipts SET state=?,outcome=?,reference=? WHERE id=?`, state, r.Outcome, r.Reference, id); err != nil {
			return err
		}
		if state != "completed" {
			return nil
		}
		ps, err := readPlans(ctx, tx, `WHERE id=? AND owner=?`, []any{c.PlanID, o.key()})
		if err != nil {
			return err
		}
		if len(ps) != 1 {
			return ErrNotFound
		}
		p := ps[0]
		if !p.Enabled || p.Cadence.Kind != "completion" || !p.NextAt.IsZero() {
			return nil
		}
		var pending int
		if err = tx.QueryRowContext(ctx, `SELECT count(*) FROM timer_receipts WHERE plan_id=? AND state IN ('dispatching','unknown','accepted','queued')`, p.ID).Scan(&pending); err != nil || pending > 0 {
			return err
		}
		p.NextAt, err = p.Cadence.Next(now)
		if err != nil {
			return err
		}
		return writePlan(ctx, tx, p)
	})
}

func (s *Store) Run(ctx context.Context, d Dispatcher, report func(error)) error {
	if d == nil {
		return ErrInvalid
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	startup := true
	cursor := ""
	note := func(err error) {
		if err != nil && report != nil && ctx.Err() == nil {
			report(err)
		}
	}
	for ctx.Err() == nil {
		observed, err := readClaims(ctx, s.db, `WHERE state IN ('dispatching','unknown','accepted') AND id>? ORDER BY id LIMIT 100`, cursor)
		note(err)
		if err == nil {
			cursor = ""
			if len(observed) == 100 {
				cursor = observed[99].ID
			}
			for _, c := range observed {
				if ctx.Err() != nil {
					break
				}
				watch, cancel := context.WithTimeout(ctx, 10*time.Second)
				r, e := d.Inspect(watch, c)
				cancel()
				if e == nil {
					if r.Reference == "" && r.Outcome == "" {
						r.Outcome = "unknown"
					}
					note(s.record(ctx, c.Owner, c.ID, r, time.Now().UTC()))
				}
			}
		}
		due, err := s.Tick(ctx, time.Now().UTC(), startup, 16)
		note(err)
		if err == nil {
			startup = false
		}
		for _, c := range due {
			if ctx.Err() != nil {
				break
			}
			call, cancel := context.WithTimeout(ctx, 30*time.Second)
			r, e := d.Submit(call, c)
			cancel()
			if e != nil || r.Reference == "" && r.Outcome == "" {
				r = Receipt{Outcome: "unknown"}
			}
			note(s.record(ctx, c.Owner, c.ID, r, time.Now().UTC()))
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
	}
	return ctx.Err()
}
