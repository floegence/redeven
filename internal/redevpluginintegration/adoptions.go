package redevpluginintegration

import (
	"context"

	"github.com/floegence/redeven/internal/marketstats"
	"github.com/floegence/redevplugin/v3/pkg/observability"
)

// The cursor is owned by the single Runtime reporter. Restart reads retained
// evidence again; product outbox identities make the collection idempotent.
func newPluginAdoptionCollector(audit *observability.SQLiteStore) func(context.Context, *marketstats.Store) error {
	var after int64
	return func(ctx context.Context, store *marketstats.Store) error {
		// Audit retention is bounded upstream. Limit each pass even during a busy
		// install session; preserve the cursor until the exact event is recorded.
		for page := 0; page < 10; page++ {
			events, err := audit.ListPluginAudits(ctx, observability.ListAuditRequest{AfterSequence: after, Type: "plugin.external_package.installed", Limit: 100})
			if err != nil {
				return err
			}
			for _, entry := range events {
				e := entry.Event
				if e.Details["installation_action"] == "install" && e.Details["package_source_kind"] == "github_repository" && e.Details["mutation_outcome"] == "committed" && e.Details["status"] == "committed" && e.Details["failure"] == nil && marketstats.ValidID("plugin", e.PluginID) {
					// Released SQLite audit snapshots normalize integer details to float64.
					if at, ok := e.Details["completed_at_unix_ms"].(float64); ok && at > 0 {
						if err := store.Record(ctx, "plugin", e.PluginID, int64(at)); err != nil {
							return err
						}
					}
				}
				after = entry.Sequence
			}
			if len(events) < 100 {
				return nil
			}
		}
		return nil
	}
}
