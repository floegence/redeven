package schedule_test

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation/schedule"
)

func TestCalendarWallTime(t *testing.T) {
	for _, tc := range []struct {
		name        string
		h, m        int
		after, want string
	}{
		{"gap", 2, 30, "2026-03-08T00:00:00-08:00", "2026-03-08T03:00:00-07:00"}, {"fold", 1, 30, "2026-11-01T00:00:00-07:00", "2026-11-01T01:30:00-07:00"}, {"no second folded run", 1, 30, "2026-11-01T01:40:00-07:00", "2026-11-02T01:30:00-08:00"}, {"midnight", 0, 0, "2026-12-08T23:59:59-08:00", "2026-12-09T00:00:00-08:00"}} {
		t.Run(tc.name, func(t *testing.T) {
			c := schedule.Cadence{Kind: "daily", Timezone: "America/Los_Angeles", Hour: tc.h, Minute: tc.m}
			after, e := time.Parse(time.RFC3339, tc.after)
			if e != nil {
				t.Fatal(e)
			}
			want, e := time.Parse(time.RFC3339, tc.want)
			if e != nil {
				t.Fatal(e)
			}
			actual, e := c.Next(after)
			if e != nil || !actual.Equal(want) {
				t.Fatal(actual, want, e)
			}
		})
	}
}

type dispatchProbe struct{ calls chan schedule.Claim }

func (p dispatchProbe) Submit(_ context.Context, c schedule.Claim) (schedule.Receipt, error) {
	p.calls <- c
	return schedule.Receipt{Reference: "test-run"}, nil
}
func (p dispatchProbe) Inspect(context.Context, schedule.Claim) (schedule.Receipt, error) {
	return schedule.Receipt{Reference: "test-run", Outcome: "completed"}, nil
}
func TestStandaloneRunner(t *testing.T) {
	s, e := schedule.Open(filepath.Join(t.TempDir(), "schedules.sqlite"))
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	o := schedule.Owner{Kind: "redeven.automation", Subject: "user", Environment: "env"}
	now := time.Now().UTC()
	p, e := s.Put(t.Context(), schedule.Plan{ID: "timer", Owner: o, Enabled: true, Overlap: "skip", Missed: "latest", QueueLimit: 1, Cadence: schedule.Cadence{Kind: "interval", IntervalMS: 1000}, Payload: json.RawMessage(`{}`)}, 0, now)
	if e != nil {
		t.Fatal(e)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	probe := dispatchProbe{calls: make(chan schedule.Claim, 8)}
	done := make(chan error, 1)
	go func() { done <- s.Run(ctx, probe, nil) }()
	defer func() {
		cancel()
		if e := <-done; !errors.Is(e, context.Canceled) && !errors.Is(e, context.DeadlineExceeded) {
			t.Error(e)
		}
	}()
	select {
	case c := <-probe.calls:
		if c.ScheduledAt.UnixMilli() != p.NextAt.UnixMilli() {
			t.Fatal(c, p)
		}
	case <-ctx.Done():
		t.Fatal("timer never dispatched")
	}
}
