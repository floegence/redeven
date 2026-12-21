---
type: Architecture Contract
title: Managed Service Instance Configuration
tags: [architecture, web-services, containers, configuration, security]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Resolve verified template baseline and Redeven overrides together. Redeven owns release, digest, resources, secrets and rebuilds. Running instances allow drafts. Applying requires explicit stop and current revision, plan and risk checks. Preserve prior state or report rollback failure.

# Contract

- Store versioned differences, notices accepted, resource IDs and secret names. Commit revision with SHA-256. Save metadata separately.
- Protect images/digests, primary Web port, loopback, Runtime/Compose identity, reserved labels and managed volumes. Reject raw Docker argv.
- Keep secrets in service-private `0600` files only. Finish cancellation before rollback.
- Keep configuration, RuntimeBinding and release-check v2, release, applied digest, progress/retry and ownership/deletion. Verify digests before typed checks. See [Registry migration](database-schema-migrations.md).

[Git upgrades](managed-web-service-templates.md#instance-source-versions) keep overrides and release. Review source digest in plan. Bind source and config atomically. Persist collection clears as empty arrays/maps.

# Boundaries

Keep one stable editor per visited service. List churn cannot retarget opening. Navigation fences stale reads/plans and settles preflight/apply/save indicators. Serialize metadata PATCH. Freeze submitted fields, adopt confirmation, reject stale GETs and retain later edits and separate drafts. Reopen applied revision or failed draft. Match host dialogs.

Preserve template topology, endpoint, ReDevPlugin and IPC boundaries. Require reviewed Host authority.

# Evidence

- `redeven:internal/managedwebservice/configuration.go` - Source.
