package schedule

import (
	"encoding/json"
	"strings"
	"time"
)

type Owner struct {
	Kind        string `json:"kind"`
	Subject     string `json:"subject"`
	Environment string `json:"environment"`
}

type Plan struct {
	Pending       bool            `json:"-"`
	Mode          string          `json:"mode,omitempty"`
	ID            string          `json:"id"`
	Owner         Owner           `json:"owner"`
	Revision      int64           `json:"revision"`
	Enabled       bool            `json:"enabled"`
	Cadence       Cadence         `json:"cadence"`
	Overlap       string          `json:"overlap"`
	Missed        string          `json:"missed"`
	QueueLimit    int             `json:"queue_limit"`
	MaxConcurrent int             `json:"max_concurrent,omitempty"`
	Payload       json.RawMessage `json:"payload"`
	NextAt        time.Time       `json:"next_at"`
}

type Claim struct {
	ID           string          `json:"id"`
	PlanID       string          `json:"plan_id"`
	Owner        Owner           `json:"owner"`
	PlanRevision int64           `json:"plan_revision"`
	ScheduledAt  time.Time       `json:"scheduled_at"`
	State        string          `json:"state"`
	Payload      json.RawMessage `json:"payload"`
	Reference    string          `json:"reference,omitempty"`
	Outcome      string          `json:"outcome,omitempty"`
}

func validKey(s string, n int) bool {
	return s != "" && len(s) <= n && strings.TrimSpace(s) == s && !strings.ContainsRune(s, 0)
}
func (o Owner) valid() bool {
	return validKey(o.Kind, 80) && validKey(o.Subject, 256) && validKey(o.Environment, 256)
}
func (o Owner) key() string  { data, _ := json.Marshal(o); return string(data) }
func (p Plan) capacity() int { return max(1, p.MaxConcurrent) }

func (c Claim) validSnapshot() bool {
	if c.ID != occurrenceID(Plan{ID: c.PlanID, Revision: c.PlanRevision}, c.ScheduledAt) || len(c.Payload) > 65536 || !json.Valid(c.Payload) || c.Reference != "" && !validKey(c.Reference, 512) {
		return false
	}
	switch c.State {
	case "queued", "dispatching":
		return c.Outcome == "" && c.Reference == ""
	case "accepted":
		return c.Outcome == "" && c.Reference != ""
	case "discarded":
		return c.Reference == "" && (c.Outcome == "coalesced" || c.Outcome == "plan_updated")
	case "unknown":
		return c.Outcome == "unknown" || c.Outcome == "dispatch_interrupted"
	case "completed":
		return c.Outcome == "completed" || c.Outcome == "failed" || c.Outcome == "not_committed" || c.Outcome == "canceled"
	default:
		return false
	}
}

func (p Plan) validate() error {
	if !validKey(p.ID, 128) || !p.Owner.valid() || len(p.Payload) > 65536 || !json.Valid(p.Payload) || p.QueueLimit < 1 || p.QueueLimit > 100 || p.MaxConcurrent < 0 || p.MaxConcurrent > 16 || p.Cadence.Kind == "completion" && p.capacity() != 1 {
		return ErrInvalid
	}
	switch p.Overlap {
	case "allow", "latest", "queue", "skip":
	default:
		return ErrInvalid
	}
	if p.Missed != "skip" && p.Missed != "latest" {
		return ErrInvalid
	}
	if p.Mode != "" {
		if p.Mode != "manual" && p.Mode != "call" && p.Mode != "event" || !p.NextAt.IsZero() {
			return ErrInvalid
		}
		return nil
	}
	return p.Cadence.Validate()
}
