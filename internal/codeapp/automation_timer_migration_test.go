package codeapp

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
	"github.com/floegence/redeven/internal/session"
)

// The released v3.25.0 and v3.45.0 writers created these schema 1 and 2 files
// with Put, Tick, Accept and Resolve. Both contain two interval plans and
// 1,009 receipts, including one accepted run and one interrupted dispatch.
func restoreTimerFixture(t *testing.T, version, path string) {
	t.Helper()
	file, err := os.Open(filepath.Join("testdata", "timer-ledgers", version+".sqlite.gz"))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	reader, err := gzip.NewReader(file)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	data, err := io.ReadAll(reader)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
}

func TestNewAdoptsReleasedTimerLedger(t *testing.T) {
	for _, version := range []string{"v3.25.0", "v3.45.0"} {
		t.Run(version, func(t *testing.T) {
			root := t.TempDir()
			path := filepath.Join(root, "apps", "automation", "schedules.sqlite")
			restoreTimerFixture(t, version, path)
			opts := Options{
				StateDir: root, StateRoot: root, AgentHomeDir: root, Shell: "/bin/sh",
				ConfigPath: testCodeappConfigPath(t, root), PermissionPolicy: testCodeappPermissionPolicy(t),
				ReDevPluginRuntimePath: filepath.Join(root, "missing-runtime"),
				Logger:                 slog.New(slog.NewTextHandler(io.Discard, nil)),
				ResolveSessionMeta:     func(string) (*session.Meta, bool) { return nil, false },
			}
			for startup := range 2 {
				svc, err := New(t.Context(), opts)
				if err != nil {
					t.Fatalf("startup %d: %v", startup, err)
				}
				svc.Close()
				verifyHistoricalTimerReceipts(t, path)
			}
		})
	}
}

func TestReleasedAutomationLedgerAdoption(t *testing.T) {
	ctx := t.Context()
	owner := schedule.Owner{Kind: "redeven.automation", Subject: "fixture-owner", Environment: "fixture-environment"}
	lastTick := time.Date(2026, 1, 5, 8, 16, 46, 0, time.UTC)
	for _, version := range []string{"v3.25.0", "v3.45.0"} {
		t.Run(version, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "schedules.sqlite")
			restoreTimerFixture(t, version, path)
			s, err := openAutomationTimerLedger(path)
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			verifyHistoricalTimerReceipts(t, path)
			for _, id := range []string{"retained", "unresolved"} {
				p, err := s.Get(ctx, owner, id)
				if err != nil || !p.Enabled || p.Revision != 1 || !p.NextAt.Equal(lastTick.Add(time.Second)) || string(p.Payload) != `{"publication":4}` || p.Owner != owner || p.Overlap != "queue" || p.Missed != "latest" || p.QueueLimit != 8 || p.Cadence != (schedule.Cadence{Kind: "interval", IntervalMS: 1000}) {
					t.Fatalf("retained plan %s = %+v, error = %v", id, p, err)
				}
			}
			if due, err := s.Tick(ctx, lastTick, true, 10); err != nil || len(due) != 0 {
				t.Fatalf("replayed an active admission: %+v, %v", due, err)
			}
			const interrupted = "schedule_dce7138b04528bb5dc8ee4a44bb0b5fb"
			if err := s.Accept(ctx, owner, interrupted, "recovered-run"); err != nil {
				t.Fatal(err)
			}
			for _, id := range []string{"schedule_a8c09bad6a8579f4ff978c208cc90160", interrupted} {
				if err := s.Resolve(ctx, owner, id, "completed", lastTick); err != nil {
					t.Fatal(err)
				}
			}
			due, err := s.Tick(ctx, lastTick, false, 10)
			if err != nil || len(due) != 2 || due[0].ID != "schedule_6cf1c011ad6c97af3a1b2aceece995e2" || due[1].ID != "schedule_17f61f343b3c14ea595127fdee62a4d5" {
				t.Fatalf("oldest queued occurrences = %+v, error = %v", due, err)
			}
		})
	}
}

type interruptTimerHandoff struct {
	releasedTimerLedger
	failure error
}

func (s interruptTimerHandoff) Transfer(tx *sql.Tx, begin func() error, plan func(schedule.Plan) error, claim func(schedule.Claim) error) error {
	if err := s.releasedTimerLedger.Transfer(tx, begin, plan, claim); err != nil {
		return err
	}
	return s.failure
}

func TestReleasedTimerHandoffRollbackAndRetry(t *testing.T) {
	for _, version := range []string{"v3.25.0", "v3.45.0"} {
		t.Run(version, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "schedules.sqlite")
			restoreTimerFixture(t, version, path)
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			failure := errors.New("interruption after source handoff")
			s, err := schedule.OpenWithPreviousLedger(path, interruptTimerHandoff{failure: failure})
			if s != nil {
				s.Close()
			}
			if !errors.Is(err, failure) {
				t.Fatalf("expected interruption, got %v", err)
			}
			after, err := os.ReadFile(path)
			if err != nil || !bytes.Equal(before, after) {
				t.Fatalf("source ledger changed: %v", err)
			}
			s, err = openAutomationTimerLedger(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := s.Close(); err != nil {
				t.Fatal(err)
			}
			verifyHistoricalTimerReceipts(t, path)
		})
	}
}

func TestRejectUnsupportedReleasedTimerLedger(t *testing.T) {
	for _, change := range []string{`PRAGMA user_version=99`, `CREATE TABLE foreign_data(value)`} {
		t.Run(change, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "schedules.sqlite")
			restoreTimerFixture(t, "v3.45.0", path)
			db, err := sql.Open("sqlite", path)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec(change); err != nil {
				t.Fatal(err)
			}
			if err := db.Close(); err != nil {
				t.Fatal(err)
			}
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if s, err := openAutomationTimerLedger(path); err == nil {
				s.Close()
				t.Fatal("opened unsupported timer database")
			}
			after, err := os.ReadFile(path)
			if err != nil || !bytes.Equal(before, after) {
				t.Fatalf("unsupported database changed: %v", err)
			}
		})
	}
}

func TestRejectFutureTimerLedgerWithUncheckpointedWAL(t *testing.T) {
	for _, version := range []string{"v3.25.0", "v3.45.0"} {
		t.Run(version, func(t *testing.T) {
			source := filepath.Join(t.TempDir(), "schedules.sqlite")
			restoreTimerFixture(t, version, source)
			db, err := sql.Open("sqlite", source)
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			if _, err := db.Exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; PRAGMA user_version=99`); err != nil {
				t.Fatal(err)
			}
			// The writer stays idle and open while its complete committed snapshot
			// is copied. Closing it first would checkpoint the future version.
			path := filepath.Join(t.TempDir(), "schedules.sqlite")
			before := make(map[string][]byte)
			for _, suffix := range []string{"", "-wal", "-shm"} {
				data, err := os.ReadFile(source + suffix)
				if err != nil || len(data) == 0 {
					t.Fatalf("read snapshot %q: %v", suffix, err)
				}
				before[suffix] = data
				if err := os.WriteFile(path+suffix, data, 0600); err != nil {
					t.Fatal(err)
				}
			}
			if s, err := openAutomationTimerLedger(path); err == nil {
				s.Close()
				t.Fatal("opened a future version committed in the WAL")
			}
			for suffix, want := range before {
				got, err := os.ReadFile(path + suffix)
				if err != nil || !bytes.Equal(got, want) {
					t.Fatalf("rejected snapshot %q changed: %v", suffix, err)
				}
			}
		})
	}
}

func verifyHistoricalTimerReceipts(t *testing.T, path string) {
	t.Helper()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// New starts a live scheduler. Only compare occurrences through the last
	// tick issued by the released writer. Each hash input is a full receipt.
	lastTick := time.Date(2026, 1, 5, 8, 16, 46, 0, time.UTC)
	rows, err := db.Query(`SELECT id,plan_id,revision,owner,due,state,payload,reference,outcome FROM timer_receipts WHERE due<=? ORDER BY plan_id,due,id`, lastTick.UnixMilli())
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	digest := sha256.New()
	count := 0
	for rows.Next() {
		var id, plan, owner, state, payload, ref, outcome string
		var revision, due int64
		if err := rows.Scan(&id, &plan, &revision, &owner, &due, &state, &payload, &ref, &outcome); err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(digest, "%s\x00%s\x00%d\x00%s\x00%d\x00%s\x00%s\x00%s\x00%s\n", id, plan, revision, owner, due, state, payload, ref, outcome)
		count++
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	// The source snapshot maps dispatching to unknown/dispatch_interrupted.
	const want = "b9e72b4a988258a3c628636e899b59f77420eb495c13659c9229ada586d99868"
	if got := fmt.Sprintf("%x", digest.Sum(nil)); count != 1009 || got != want {
		t.Fatalf("retained %d receipts with digest %s, want 1009 with %s", count, got, want)
	}
}
