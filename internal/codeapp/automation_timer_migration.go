package codeapp

import (
	"context"
	"database/sql"

	"github.com/floegence/redeven/internal/automation/schedule"
	previous "github.com/floegence/redevplugin/v3/pkg/schedule"
)

func openAutomationTimerLedger(path string) (*schedule.Store, error) {
	return schedule.OpenWithPreviousLedger(path, releasedTimerLedger{})
}

// Only the startup adapter uses the released owner's standalone ledger contract.
type releasedTimerLedger struct{}

func (releasedTimerLedger) Inspect(tx *sql.Tx) error { return previous.InspectLedger(tx) }

func (releasedTimerLedger) Transfer(tx *sql.Tx, initialize func() error, receivePlan func(schedule.Plan) error, receiveClaim func(schedule.Claim) error) error {
	return previous.HandoffLedger(context.Background(), tx, previous.LedgerReceiver{
		Begin: initialize,
		Plan: func(p previous.Plan) error {
			return receivePlan(schedule.Plan{
				ID: p.ID, Owner: schedule.Owner(p.Owner), Revision: p.Revision, Enabled: p.Enabled,
				Cadence: schedule.Cadence(p.Cadence), Overlap: p.Overlap, Missed: p.Missed,
				QueueLimit: p.QueueLimit, MaxConcurrent: p.MaxConcurrent, Payload: p.Payload, NextAt: p.NextAt,
			})
		},
		Claim: func(c previous.Claim) error {
			return receiveClaim(schedule.Claim{
				ID: c.ID, PlanID: c.PlanID, Owner: schedule.Owner(c.Owner), PlanRevision: c.PlanRevision,
				ScheduledAt: c.ScheduledAt, State: c.State, Payload: c.Payload, Reference: c.Reference, Outcome: c.Outcome,
			})
		},
	})
}
