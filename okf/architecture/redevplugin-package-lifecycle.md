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

Review first market install and optional grants before download. Matching Host inspection can commit while hidden. Reject package/security digest changes. Review changed choices with new grants unchecked. Without market evidence, review URL/upload/repository after inspection. Multi-plugin repos use `.redevplugin/index.json`.

Hide retains transfer and Host byte count. Show percent only for known totals. Replacement resets progress, cancellation or Host restart loses partials. One `StartInspectedInstall` binds inspected bytes, instance/revision, session, owner and grants. Commit selected grants atomically, including none. Shell restores receipts before inventory and queries lost replies by request. Observation survives Center close until owner change.

Reconcile committed inventory despite execution failure. Unknown stays read-only. Definite failure requires fresh review.

## Updates

Only Host `action_state.can_check_for_update` admits reusable HTTPS or verified GitHub sources. Uploads lack addresses. Catalog updates confer no launch or enablement.

Manual checks read original metadata. GitHub pins repository/version/asset. URLs prove neither size nor version. Require explicit inspection download and consent for new sources. Reject same-version byte changes, downgrade older versions. Delisting preserves installs.

Bound automatic checks to opted-in installs in active authorized sessions. Reconcile owner receipts first. Pending/unknown blocks replay. Download newer versions only. Auto-commit requires matching original asset and unchanged security declarations. New capabilities or same-candidate failure require review. Placement coordination preserves applicable grants, denials, policy, disablement and layout. Never add grants. No uploads, synthetic sessions or unattended scheduling.

## Retained data and downgrade

Host filters discovery by target. Read permits discovery, inspection and reconciliation, Write permits commit, Admin permits disable. Bind one-shot recovery to owner, publisher/plugin, shape, generation, management revision and active fingerprint. Atomic swaps preserve prior data without restoring grants, secrets or enabled state.

Convert in isolated bounded generations. Failure/cancellation keeps prior bytes. Reconcile committed/unknown without replay. Downgrade uses the exact historical package generation. Only upstream handles opaque data, converters and migrations.

Show data impact with expandable verified differences. Use one parser, review and dispatch flow with explicit grants and no destructive retry.

# Boundaries

Redeven presents and schedules authenticated work. ReDevPlugin enforces platform/runtime/lease signing, sandboxing, WASM containment, permissions and revocation.

# Evidence

- `redeven:internal/redevpluginintegration/integration.go` - Host construction.
- `redeven:internal/envapp/ui_src/src/ui/apps/appApi.ts` - Exact inspection and durable request recovery.
- `redeven:scripts/smoke_desktop_plugin_download_resume.mjs` - Isolated English dev Desktop, trusted loopback test certificate, unsigned Weather fixture >8 MiB. Close preserves transfer, second GET requests remainder, verified review precedes install.
