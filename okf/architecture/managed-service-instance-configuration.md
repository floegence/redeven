---
type: Architecture Contract
title: Managed Service Instance Configuration
tags: [architecture, web-services, containers, configuration, security]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Verified template owns baseline; Redeven owns overrides, release/digest, resources, secrets and rebuilds. One resolver combines baseline/differences. Apply requires stopped state, current revision/plan/risk checks; failure preserves prior state or explicitly reports rollback failure.

# Contract

- Store versioned differences, accepted notices, stable resource IDs and secret names. Commit revision with SHA-256. Metadata saves independently.
- Running instances allow drafts. Require explicit Stop before rebuild. Protect images/digests, primary Web port, loopback, Runtime/Compose identity, reserved labels and managed volumes. Reject raw Docker argv.
- Keep secrets exclusively in service-private `0600` files. Finish cancellation before rollback.
- Retain configuration v2, release, RuntimeBinding v2, applied digest, progress/retry, ownership/deletion and release-check v2. Verify digests before typed validation. See [Registry migration](database-schema-migrations.md).

[Git upgrades](managed-web-service-templates.md#instance-source-versions) preserve overrides and release. Review the source digest in the plan and atomically bind source with configuration. Encode collection clears as empty arrays/maps so they survive reload.

# Boundaries

Keep one editor per visited service and stable field identity across refreshes. Ignore list churn in opening identity. Navigation fences stale reads/plans and settles preflight, apply and save indicators. Metadata PATCH stays exclusive across categories. Freeze submitted fields and adopt confirmed values as baseline, rejecting older GETs. Preserve later edits and independent drafts. On reopen use the applied revision or keep failed drafts. Match template dialogs to the host.

Preserve template topology, endpoint, ReDevPlugin and IPC boundaries. Require reviewed Host authority.

# Evidence

- `redeven:internal/managedwebservice/configuration.go` - Source.
