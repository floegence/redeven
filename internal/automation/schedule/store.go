package schedule

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/lockfile"
	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

// Layout is exclusive to the workflow timer service. A plan update keeps
// admitted snapshots, while queued work is indexed by plan, state and due time.
var layout = []string{
	`CREATE INDEX timers_fifo ON timer_receipts(plan_id,state,due,id)`,
	`CREATE TABLE timer_plans(id TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision>0), owner TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)))`,
	`CREATE TABLE timer_receipts(id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES timer_plans(id), revision INTEGER NOT NULL CHECK(revision>0), owner TEXT NOT NULL, due INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), state TEXT NOT NULL CHECK(state IN ('queued','dispatching','accepted','unknown','completed','discarded')), reference TEXT NOT NULL DEFAULT '', outcome TEXT NOT NULL DEFAULT '', UNIQUE(plan_id,revision,due))`,
}

// PreviousLedger is used only by startup migration for an unmarked predecessor.
// The source owner interprets its format. All callbacks use a single transaction.
type PreviousLedger interface {
	Inspect(*sql.Tx) error
	Transfer(*sql.Tx, func() error, func(Plan) error, func(Claim) error) error
}

type Store struct {
	db        *sql.DB
	lease     *lockfile.Lock
	closeOnce sync.Once
	closeErr  error
}

func Open(path string) (*Store, error) { return OpenWithPreviousLedger(path, nil) }
func OpenWithPreviousLedger(path string, previous PreviousLedger) (*Store, error) {
	if !filepath.IsAbs(path) {
		return nil, ErrInvalid
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	lease, err := lockfile.Acquire(path + ".lock")
	if err != nil {
		return nil, err
	}
	db, err := sqliteutil.Open(path, ledgerSpec(previous))
	if err != nil {
		return nil, errors.Join(err, lease.Release())
	}
	s := &Store{db: db, lease: lease}
	if _, err = db.Exec(`UPDATE timer_receipts SET outcome='dispatch_interrupted',state='unknown' WHERE state='dispatching'`); err != nil {
		return nil, errors.Join(err, s.Close())
	}
	if _, err = db.Exec(`PRAGMA journal_mode=WAL`); err != nil {
		return nil, errors.Join(err, s.Close())
	}
	return s, nil
}
func (s *Store) Close() error {
	if s.lease == nil {
		return nil
	}
	s.closeOnce.Do(func() { s.closeErr = errors.Join(s.db.Close(), s.lease.Release()) })
	return s.closeErr
}
func (s *Store) transaction(ctx context.Context, fn func(*sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func ledgerSpec(previous PreviousLedger) sqliteutil.Spec {
	spec := sqliteutil.Spec{Kind: "redeven_automation_timers", CurrentVersion: 1, MinimumVersion: 1, Initialize: func(tx *sql.Tx) error {
		for _, i := range []int{1, 2, 0} {
			if _, err := tx.Exec(layout[i]); err != nil {
				return err
			}
		}
		return nil
	}, ValidateExisting: verifyLedger, Verify: verifyLedger}
	if previous != nil {
		spec.Handoff = &sqliteutil.Handoff{Inspect: previous.Inspect, Apply: func(tx *sql.Tx, initialize func() error) error {
			return previous.Transfer(tx, initialize, func(p Plan) error {
				if p.validate() != nil || p.Revision < 1 {
					return ErrInvalid
				}
				body, err := json.Marshal(p)
				if err != nil {
					return err
				}
				_, err = tx.Exec(`INSERT INTO timer_plans(id,revision,owner,body) VALUES(?,?,?,?)`, p.ID, p.Revision, p.Owner.key(), string(body))
				return err
			}, func(c Claim) error {
				_, err := tx.Exec(`INSERT INTO timer_receipts(`+claimFields+`) VALUES(?,?,?,?,?,?,?,?,?)`, c.ID, c.PlanID, c.PlanRevision, c.Owner.key(), c.ScheduledAt.UnixMilli(), c.State, string(c.Payload), c.Reference, c.Outcome)
				return err
			})
		}}
	}
	return spec
}
func verifyLedger(tx *sql.Tx) error {
	var version, applicationID int
	if err := tx.QueryRow(`SELECT user_version,application_id FROM pragma_user_version,pragma_application_id`).Scan(&version, &applicationID); err != nil {
		return err
	}
	if applicationID != 0 {
		return fmt.Errorf("%w: unexpected timer application ID %d", ErrInvalid, applicationID)
	}
	rows, err := tx.Query(`SELECT sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name!='__redeven_db_meta' ORDER BY sql`)
	if err != nil {
		return err
	}
	var objects []string
	for rows.Next() {
		var definition string
		if err = rows.Scan(&definition); err != nil {
			rows.Close()
			return err
		}
		objects = append(objects, definition)
	}
	if err = errors.Join(rows.Err(), rows.Close()); err != nil {
		return err
	}
	if version != 1 || !slices.Equal(objects, layout) {
		return fmt.Errorf("%w: unrecognized automation schedule database (version %d)", ErrInvalid, version)
	}
	var check string
	if err = tx.QueryRow(`PRAGMA quick_check`).Scan(&check); err != nil {
		return err
	}
	if check != "ok" {
		return ErrInvalid
	}
	plans, err := readPlans(context.Background(), tx, "", nil)
	if err != nil {
		return err
	}
	byID := make(map[string]Plan, len(plans))
	for _, p := range plans {
		byID[p.ID] = p
	}
	rows, err = tx.Query(`SELECT ` + claimFields + ` FROM timer_receipts`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		c, err := scanClaim(rows)
		if err != nil {
			return err
		}
		p, found := byID[c.PlanID]
		if !found || c.Owner != p.Owner || c.PlanRevision < 1 || c.PlanRevision > p.Revision || !c.validSnapshot() {
			return fmt.Errorf("%w: inconsistent timer receipt", ErrInvalid)
		}
	}
	return rows.Err()
}

type querier interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func readPlans(ctx context.Context, q querier, filter string, args []any) ([]Plan, error) {
	rows, err := q.QueryContext(ctx, `SELECT body,id,revision,owner FROM timer_plans `+filter+` ORDER BY id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Plan{}
	for rows.Next() {
		var body, id, owner string
		var rev int64
		var p Plan
		if err := rows.Scan(&body, &id, &rev, &owner); err != nil {
			return nil, err
		}
		if err = json.Unmarshal([]byte(body), &p); err != nil {
			return nil, err
		}
		if p.ID != id || p.Owner.key() != owner || p.Revision != rev || rev < 1 || p.validate() != nil {
			return nil, ErrInvalid
		}
		out = append(out, p)
	}
	return out, rows.Err()
}
func (s *Store) Get(ctx context.Context, o Owner, id string) (Plan, error) {
	ps, e := readPlans(ctx, s.db, `WHERE owner=? AND id=?`, []any{o.key(), id})
	if e != nil {
		return Plan{}, e
	}
	if len(ps) == 0 {
		return Plan{}, ErrNotFound
	}
	return ps[0], nil
}
func (s *Store) List(ctx context.Context, o Owner) ([]Plan, error) {
	return readPlans(ctx, s.db, `WHERE owner=?`, []any{o.key()})
}
func writePlan(ctx context.Context, tx *sql.Tx, p Plan) error {
	body, e := json.Marshal(p)
	if e != nil {
		return e
	}
	_, e = tx.ExecContext(ctx, `UPDATE timer_plans SET body=?,revision=? WHERE id=? AND owner=?`, string(body), p.Revision, p.ID, p.Owner.key())
	return e
}
func (s *Store) Put(ctx context.Context, p Plan, expected int64, now time.Time) (Plan, error) {
	if p.validate() != nil || expected < 0 || now.IsZero() {
		return Plan{}, ErrInvalid
	}
	p.Revision = expected + 1
	p.NextAt = time.Time{}
	if p.Enabled && p.Mode == "" {
		next, e := p.Cadence.Next(now.Truncate(time.Millisecond))
		if e != nil {
			return Plan{}, e
		}
		p.NextAt = next
	}
	err := s.transaction(ctx, func(tx *sql.Tx) error {
		var revision int64
		var owner string
		err := tx.QueryRowContext(ctx, `SELECT revision,owner FROM timer_plans WHERE id=?`, p.ID).Scan(&revision, &owner)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			if expected != 0 {
				return ErrConflict
			}
			raw, e := json.Marshal(p)
			if e != nil {
				return e
			}
			_, err = tx.ExecContext(ctx, `INSERT INTO timer_plans(id,revision,owner,body) VALUES (?,?,?,?)`, p.ID, p.Revision, p.Owner.key(), string(raw))
			return err
		case err != nil:
			return err
		case owner != p.Owner.key() || revision != expected:
			return ErrConflict
		}
		if err = writePlan(ctx, tx, p); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `UPDATE timer_receipts SET state='discarded', outcome='plan_updated' WHERE plan_id=? AND state='queued'`, p.ID)
		return err
	})
	if err != nil {
		return Plan{}, err
	}
	return p, nil
}

const claimFields = `id,plan_id,revision,owner,due,state,payload,reference,outcome`

func scanClaim(rows *sql.Rows, extra ...any) (Claim, error) {
	var c Claim
	var owner, payload string
	var due int64
	if err := rows.Scan(append([]any{&c.ID, &c.PlanID, &c.PlanRevision, &owner, &due, &c.State, &payload, &c.Reference, &c.Outcome}, extra...)...); err != nil {
		return Claim{}, err
	}
	if err := json.Unmarshal([]byte(owner), &c.Owner); err != nil || owner != c.Owner.key() {
		return Claim{}, fmt.Errorf("%w: inconsistent receipt owner", ErrInvalid)
	}
	c.Payload = json.RawMessage(payload)
	c.ScheduledAt = time.UnixMilli(due).UTC()
	return c, nil
}

func readClaims(ctx context.Context, q querier, where string, args ...any) ([]Claim, error) {
	rows, e := q.QueryContext(ctx, `SELECT `+claimFields+` FROM timer_receipts `+where, args...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	cs := []Claim{}
	for rows.Next() {
		c, e := scanClaim(rows)
		if e != nil {
			return nil, e
		}
		cs = append(cs, c)
	}
	return cs, rows.Err()
}
func (s *Store) Claims(ctx context.Context, o Owner, plan string) ([]Claim, error) {
	return readClaims(ctx, s.db, `WHERE owner=? AND plan_id=? ORDER BY due DESC,id LIMIT 1000`, o.key(), plan)
}
