// Package schedule persists and dispatches Redeven automation occurrences.
package schedule

import (
	"errors"
	"strings"
	"time"
)

var (
	ErrInvalid  = errors.New("invalid automation schedule")
	ErrNotFound = errors.New("automation schedule not found")
	ErrConflict = errors.New("automation schedule conflict")
)

type Cadence struct {
	Kind       string `json:"kind"`
	IntervalMS int64  `json:"interval_ms,omitempty"`
	Timezone   string `json:"timezone,omitempty"`
	Weekday    int    `json:"weekday,omitempty"`
	Hour       int    `json:"hour,omitempty"`
	Minute     int    `json:"minute,omitempty"`
}

func (c Cadence) Validate() error {
	if c.Kind == "weekly" && (c.Weekday < 1 || c.Weekday > 7) || c.Kind != "weekly" && c.Weekday != 0 {
		return ErrInvalid
	}
	switch c.Kind {
	case "interval", "completion":
		if c.Timezone == "" && c.Hour == 0 && c.Minute == 0 && c.IntervalMS >= 1000 && c.IntervalMS <= int64(365*24*time.Hour/time.Millisecond) {
			return nil
		}
	case "daily", "weekly":
		if c.IntervalMS == 0 && c.Hour >= 0 && c.Hour < 24 && c.Minute >= 0 && c.Minute < 60 && strings.TrimSpace(c.Timezone) != "" {
			if _, err := time.LoadLocation(c.Timezone); err == nil {
				return nil
			}
		}
	}
	return ErrInvalid
}

// wallOccurrence walks zone segments, considering each possible UTC offset in
// chronological order. A fold selects its first occurrence. A gap selects the
// first representable minute after the requested wall time on the same date.
func (c Cadence) wallOccurrence(date time.Time, loc *time.Location) (time.Time, bool) {
	if c.Kind == "weekly" && int(date.Weekday()) != c.Weekday%7 {
		return time.Time{}, false
	}
	wall := time.Date(date.Year(), date.Month(), date.Day(), c.Hour, c.Minute, 0, 0, time.UTC)
	end := wall.Add(26 * time.Hour)
	for start := wall.Add(-26 * time.Hour); start.Before(end); {
		local := start.In(loc)
		_, offset := local.Zone()
		_, until := local.ZoneBounds()
		if until.IsZero() || until.After(end) {
			until = end
		}
		candidate := wall.Add(-time.Duration(offset) * time.Second)
		if candidate.Before(start) {
			candidate = start.Truncate(time.Minute)
			if candidate.Before(start) {
				candidate = candidate.Add(time.Minute)
			}
		}
		t := candidate.In(loc)
		if candidate.Before(until) && t.Year() == date.Year() && t.YearDay() == date.YearDay() && t.Hour()*60+t.Minute() >= c.Hour*60+c.Minute {
			return candidate.UTC(), true
		}
		if !until.After(start) {
			break
		}
		start = until
	}
	return time.Time{}, false
}

func (c Cadence) Next(after time.Time) (time.Time, error) {
	if after.IsZero() || c.Validate() != nil {
		return time.Time{}, ErrInvalid
	}
	if c.Kind != "daily" && c.Kind != "weekly" {
		return after.Add(time.Duration(c.IntervalMS) * time.Millisecond), nil
	}
	loc, _ := time.LoadLocation(c.Timezone)
	local := after.In(loc)
	date := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
	for range 15 {
		if at, ok := c.wallOccurrence(date, loc); ok && at.After(after) {
			return at, nil
		}
		date = date.AddDate(0, 0, 1)
	}
	return time.Time{}, ErrInvalid
}

func (c Cadence) due(first, now time.Time) (time.Time, time.Time, error) {
	switch c.Kind {
	case "completion":
		return first, time.Time{}, nil
	case "interval":
		step := time.Duration(c.IntervalMS) * time.Millisecond
		latest := now.Add(-((now.Sub(first)) % step))
		return latest, latest.Add(step), nil
	default:
		loc, err := time.LoadLocation(c.Timezone)
		if err != nil {
			return time.Time{}, time.Time{}, err
		}
		local := now.In(loc)
		date := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
		for range 15 {
			if at, ok := c.wallOccurrence(date, loc); ok && !at.After(now) && !at.Before(first) {
				next, err := c.Next(at)
				return at, next, err
			}
			date = date.AddDate(0, 0, -1)
		}
		next, err := c.Next(first)
		return first, next, err
	}
}
