package schedule

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// fixtureLedger exercises the receiving transaction using its own source format.
type fixtureLedger struct{ afterCopy error }

func (fixtureLedger) Inspect(tx *sql.Tx) error {
	var marker int
	return tx.QueryRow(`SELECT marker FROM fixture_snapshot WHERE marker=1`).Scan(&marker)
}

func (f fixtureLedger) Transfer(tx *sql.Tx, initialize func() error, receivePlan func(Plan) error, receiveClaim func(Claim) error) error {
	var planJSON, claimJSON []byte
	if err := tx.QueryRow(`SELECT plan,claim FROM fixture_snapshot WHERE marker=1`).Scan(&planJSON, &claimJSON); err != nil {
		return err
	}
	var p Plan
	var c Claim
	if err := json.Unmarshal(planJSON, &p); err != nil {
		return err
	}
	if err := json.Unmarshal(claimJSON, &c); err != nil {
		return err
	}
	if err := initialize(); err != nil {
		return err
	}
	if err := receivePlan(p); err != nil {
		return err
	}
	if err := receiveClaim(c); err != nil {
		return err
	}
	if _, err := tx.Exec(`DROP TABLE fixture_snapshot`); err != nil {
		return err
	}
	return f.afterCopy
}

func TestTimerLedgerHandoffRollsBackAndReopens(t *testing.T) {
	path := filepath.Join(t.TempDir(), "schedules.sqlite")
	now := time.Date(2026, 1, 5, 8, 0, 0, 0, time.UTC)
	p := Plan{
		ID: "timer", Owner: Owner{Kind: "redeven.automation", Subject: "alice", Environment: "local"},
		Revision: 7, Enabled: true, Cadence: Cadence{Kind: "interval", IntervalMS: 60000},
		Overlap: "queue", QueueLimit: 3, Missed: "latest", Payload: json.RawMessage(`{"version":4}`), NextAt: now.Add(time.Minute),
	}
	c := Claim{ID: occurrenceID(p, now), PlanID: p.ID, Owner: p.Owner, PlanRevision: p.Revision, ScheduledAt: now, State: "accepted", Payload: p.Payload, Reference: "existing-run"}
	planJSON, err := json.Marshal(p)
	if err != nil {
		t.Fatal(err)
	}
	claimJSON, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE fixture_snapshot(marker INTEGER PRIMARY KEY, plan TEXT, claim TEXT)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO fixture_snapshot VALUES(1,?,?)`, string(planJSON), string(claimJSON)); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	interrupted := errors.New("interrupted after receiver writes")
	if s, err := OpenWithPreviousLedger(path, fixtureLedger{afterCopy: interrupted}); !errors.Is(err, interrupted) {
		if s != nil {
			s.Close()
		}
		t.Fatalf("handoff error = %v", err)
	}
	after, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(before, after) {
		t.Fatalf("source changed after rollback: %v", err)
	}
	s, err := OpenWithPreviousLedger(path, fixtureLedger{})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	got, err := s.Get(t.Context(), p.Owner, p.ID)
	if err != nil || got.Revision != p.Revision || !got.NextAt.Equal(p.NextAt) {
		t.Fatalf("reopened plan = %+v, error = %v", got, err)
	}
	claims, err := s.Claims(t.Context(), p.Owner, p.ID)
	if err != nil || len(claims) != 1 || claims[0].ID != c.ID || claims[0].State != c.State || claims[0].Reference != c.Reference || !bytes.Equal(claims[0].Payload, c.Payload) {
		t.Fatalf("reopened receipts = %+v, error = %v", claims, err)
	}
}

func TestTimerLedgerRejectsForeignApplicationID(t *testing.T) {
	for _, state := range []string{"empty", "current"} {
		t.Run(state, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "schedules.sqlite")
			if state == "current" {
				s, err := Open(path)
				if err != nil {
					t.Fatal(err)
				}
				if err := s.Close(); err != nil {
					t.Fatal(err)
				}
			}
			db, err := sql.Open("sqlite", path)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := db.Exec(`PRAGMA application_id=42`); err != nil {
				t.Fatal(err)
			}
			if err := db.Close(); err != nil {
				t.Fatal(err)
			}
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if s, err := OpenWithPreviousLedger(path, fixtureLedger{}); err == nil {
				s.Close()
				t.Fatal("adopted a database marked for another application")
			}
			after, err := os.ReadFile(path)
			if err != nil || !bytes.Equal(before, after) {
				t.Fatalf("foreign database changed: %v", err)
			}
		})
	}
}

func TestTimerLedgerValidatesStoredReceiptsBeforeReopen(t *testing.T) {
	for _, tc := range []struct{ name, update string }{
		{"occurrence identity", `id='other-occurrence'`},
		{"owner", `owner='{"kind":"redeven.automation","subject":"bob","environment":"local"}'`},
		{"future revision", `revision=revision+1`},
		{"accepted without run", `state='accepted',reference=''`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "schedules.sqlite")
			s, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			now := time.Date(2026, 1, 5, 8, 0, 0, 0, time.UTC)
			p := Plan{ID: "timer", Owner: Owner{Kind: "redeven.automation", Subject: "alice", Environment: "local"}, Enabled: true, Cadence: Cadence{Kind: "interval", IntervalMS: 1000}, Overlap: "queue", Missed: "latest", QueueLimit: 1, Payload: json.RawMessage(`{}`)}
			if _, err := s.Put(t.Context(), p, 0, now); err != nil {
				t.Fatal(err)
			}
			p.Revision = 1
			p.NextAt = now.Add(time.Second)
			claims, _, err := p.Due(p.NextAt, false)
			if err == nil && len(claims) == 1 {
				err = s.transaction(t.Context(), func(tx *sql.Tx) error { return SaveOccurrence(t.Context(), tx, claims[0], "run") })
			}
			if err != nil || len(claims) != 1 {
				t.Fatalf("claims = %v, err = %v", claims, err)
			}
			if _, err := s.db.Exec(`UPDATE timer_receipts SET ` + tc.update); err != nil {
				t.Fatal(err)
			}
			if err := s.Close(); err != nil {
				t.Fatal(err)
			}
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if reopened, err := Open(path); !errors.Is(err, ErrInvalid) {
				if reopened != nil {
					reopened.Close()
				}
				t.Fatalf("invalid receipt accepted or wrong error: %v", err)
			}
			after, err := os.ReadFile(path)
			if err != nil || !bytes.Equal(before, after) {
				t.Fatalf("rejected ledger changed: %v", err)
			}
		})
	}
}
