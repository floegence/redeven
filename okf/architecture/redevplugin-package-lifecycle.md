---
type: Architecture Contract
title: Plugin package and runtime lifecycle
tags: [architecture, plugins, release, runtime]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

ReDevPlugin owns inspection, install receipts, source identity, runtime readiness and retained data. For ordinary packages Host checks structure, hashes, manifest, capabilities and source policy without requiring plugin signatures, publisher trust, signed releases or official status.

# Contract

## Inspection and installation

Review initial market install and optional grants before download. Matching Host inspection may commit while hidden. Reject package/security digest changes. Review changed choices with new grants unchecked. Review URL/upload/repository after inspection absent market evidence. Multi-plugin repos use `.redevplugin/index.json`.

Hide preserves transfer and byte count. Show percent for known totals only. Replacement resets progress. Cancellation/restart loses partials. One `StartInspectedInstall` binds inspected bytes, instance/revision, session, owner and grants. Commit grants atomically, even none. Shell restores receipts before inventory, queries lost replies by request and observes past Center close until owner change.

Reconcile commits despite execution failure. Unknown stays read-only. Definite failure needs fresh review.

## Updates

Host `action_state.can_check_for_update` admits reusable HTTPS or verified GitHub sources only. Uploads lack addresses. Catalog updates never launch or enable.

Check original metadata manually. Pin GitHub repository/version/asset. URLs prove neither size nor version. New sources need inspection download and consent. Reject same-version byte changes. Treat older versions as downgrades. Preserve delisted installs.

Check opted-in installs only during active authorized sessions after reconciling owner receipts. Pending/unknown blocks replay. Download newer versions only. Auto-commit requires matching original asset and unchanged security declarations. Review new capabilities or repeated candidate failure. Preserve applicable grants, denials, policy, disablement and layout without adding grants, synthetic sessions or unattended schedules.

## Retained data and downgrade

Host filters by target. Read allows discovery/inspection/reconciliation, Write commit and Admin disable. Bind one-shot recovery to owner, publisher/plugin, shape, generation, management revision and active fingerprint. Atomic swaps preserve data without restoring grants, secrets or enabled state.

Upstream alone converts opaque data in isolated bounded generations. Keep bytes on failure/cancellation. Reconcile commits and unknowns without replay. Downgrade to exact historical generation.

Disclose impact and expandable verified differences through one parser, review and dispatch path with explicit grants and no destructive retries.

# Boundaries

Redeven presents and schedules authenticated work. ReDevPlugin enforces platform/runtime/lease signing, sandboxing, WASM containment, permissions and revocation.

# Evidence

- `redeven:internal/redevpluginintegration/integration.go` - Host construction.
- `redeven:internal/envapp/ui_src/src/ui/apps/appApi.ts` - Exact inspection and durable request recovery.
- `redeven:scripts/smoke_desktop_plugin_download_resume.mjs` - Isolated English dev Desktop, trusted loopback test certificate, unsigned Weather fixture >8 MiB. Close preserves transfer, second GET requests remainder, verified review precedes install.
