package schedule_test

import (
	"encoding/json"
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

func TestReleasedLedgerOccurrence(t *testing.T) {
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
	claims, _, err := p.Due(p.NextAt, false)
	if err != nil || len(claims) != 1 || claims[0].ScheduledAt.UnixMilli() != p.NextAt.UnixMilli() {
		t.Fatal(claims, err)
	}
}
