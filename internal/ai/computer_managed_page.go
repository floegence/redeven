package ai

import (
	"context"
	"log/slog"
	"time"
)

// A private helper pipe scopes the operation to one exact browser lifetime.
// No other profile, restored page, or client-supplied target can be retired.
type managedPageTransaction struct {
	profile   *managedBrowserProfile
	operation string
	native    string
	stage     string
	protected bool
}

func (tx *managedPageTransaction) finish(retain bool) string {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	command := "discard_page"
	if retain {
		command = "commit_page"
	} else if err := tx.profile.journal.record(tx.operation, tx.native, "closing"); err != nil {
		command = "commit_page" // A failed write cannot authorize destruction.
	}
	reply, err := tx.profile.pageRequest(ctx, command, tx.operation)
	state := "unknown"
	if err == nil && reply.Tab != nil && reply.Tab.ID != "" && (tx.native == "" || tx.native == reply.Tab.ID) && (reply.Disposition == "closed" || reply.Disposition == "retained") {
		tx.native = reply.Tab.ID
		state = reply.Disposition
	}
	if err := tx.profile.journal.record(tx.operation, tx.native, state); err != nil {
		slog.Warn("managed page receipt not persisted", "operation", tx.operation)
	}
	if command == "discard_page" || state == "unknown" {
		slog.Info("managed page disposition", "operation", tx.operation, "stage", tx.stage, "state", state)
	}
	return state
}

// Only reconcile the current private pipe. Never launch a browser for this
// query or reuse a receipt to issue a second disposition.
func (p *managedBrowserProfile) reconcilePageReceipts(ctx context.Context) {
	if p.journal == nil {
		return
	}
	for _, r := range p.journal.records {
		if r.Generation != p.journal.generation || r.State != "unknown" {
			continue
		}
		reply, err := p.pageRequest(ctx, "page_status", r.Operation)
		if err != nil {
			return
		}
		if reply.Tab != nil && reply.Tab.ID != "" && (r.NativeID == "" || r.NativeID == reply.Tab.ID) && (reply.Disposition == "retained" || reply.Disposition == "closed") {
			if err := p.journal.record(r.Operation, reply.Tab.ID, reply.Disposition); err != nil {
				return
			}
		}
	}
}
