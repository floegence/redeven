package schedule

import (
	"testing"
	"time"
)

func TestWeeklyWallClockAndMissedOccurrences(t *testing.T) {
	parse := func(value string) time.Time {
		t.Helper()
		instant, err := time.Parse(time.RFC3339, value)
		if err != nil {
			t.Fatal(err)
		}
		return instant
	}
	for _, sample := range []struct {
		weekday, hour int
		after, want   string
	}{
		{1, 9, "2026-03-02T09:30:00-08:00", "2026-03-09T09:30:00-07:00"},
		{7, 2, "2026-03-07T22:30:00-08:00", "2026-03-08T03:00:00-07:00"},
		{7, 1, "2026-11-01T01:31:00-07:00", "2026-11-08T01:30:00-08:00"},
	} {
		plan := Cadence{Kind: "weekly", Timezone: "America/Los_Angeles", Weekday: sample.weekday, Hour: sample.hour, Minute: 30}
		next, err := plan.Next(parse(sample.after))
		if err != nil || !next.Equal(parse(sample.want)) {
			t.Fatal(next, err)
		}
	}
	plan := Cadence{Kind: "weekly", Timezone: "Asia/Shanghai", Weekday: 1, Hour: 9}
	latest, next, err := plan.due(parse("2026-11-02T09:00:00+08:00"), parse("2026-12-14T08:59:00+08:00"))
	if err != nil || !latest.Equal(parse("2026-12-07T09:00:00+08:00")) || !next.Equal(parse("2026-12-14T09:00:00+08:00")) {
		t.Fatal(latest, next, err)
	}
	for _, bad := range []Cadence{{Kind: "weekly", Timezone: "UTC"}, {Kind: "weekly", Timezone: "UTC", Weekday: 8}, {Kind: "daily", Timezone: "UTC", Weekday: 1}, {Kind: "interval", IntervalMS: 60000, Weekday: 1}} {
		if bad.Validate() == nil {
			t.Fatal("unexpected weekday", bad)
		}
	}
}
