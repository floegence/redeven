---
type: UI Contract
title: App package review, installation and saved-data recovery
tags: [ui, apps, review, lifecycle]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

All App sources share released package inspection and durable installation. Market binds repository, release and asset to expected package, security and contract hashes. Direct installs accept HTTPS URLs, GitHub repositories or uploaded `.redevplugin` packages.

# Contract

## Package review

Separate Center updates from installation. Share source validation, verified access, provenance and integrity. Start nonreusable uploads on file tab. Require nonempty file or valid HTTPS. Inspect installed source for updates. Only Host challenge requests source-change consent. Redact credentials/query values. Edits, revision change or close revoke consent. Match intent, App ID, instance and revision through commit.

Lead with verified localized identity, versions, access and data impact. Choose once per multi-App repo. Show declared market conversions, source versions, method and limits before consent without download, install or grant. Collapse contracts/hashes. Avoid trust badges and official-only wizards. Clear expectations on edit. Invalidate expired/retargeted inspections. Block downgrades and changed bytes at equal version. Review missing/changed security evidence explicitly.

Offer exact policy-permitted grants. Retain existing consent. Leave denied/revoked unchecked. Allow clearing all. Cancel writes nothing. Auto-updates add no grants. Bound scrolling review by viewport and 38rem with accessible actions, focus and touch. Launch requires Host `action_state` and surface authority. Review missing grants per installed instance.

## Failed checks

Use released codes for GitHub throttling, connection, timeout, inaccessible source, missing release, integrity and policy. Hide raw errors/upstream URLs. Localize verified GitHub retry time. Re-enable on shared platform cooldown expiry without sending.

Retry only preview or same-source inspection at current instance/revision. Download after successful preview. Replace retargeted checks. Hidden downloads continue. Never retry commits.

## Installation progress

Separate durable receipts from Execution. Hide retains work. Owner change clears observer. Reconnect restores first-install receipt without inventory. Coalesce submits and query lost replies by request ID. Never replay unknowns, discard commits on failed refresh or delete/reinstall for recovery.

Serialize owner inventory reads, sharing within turn. Reconcile only post-mutation snapshots. Success clears committed refresh warnings even for absent instances. Keep failures/uncertainty. Refresh installations independently of market. Preserve completed stages on inventory failure. Close affected slots, retire authority and retain layout. Open only from current inventory.

# Boundaries

[Surfaces](plugin-surfaces.md#discovery-and-surfaces) owns navigation/placement, [lifecycle](../architecture/redevplugin-package-lifecycle.md) source/auto-updates. ReDevPlugin validates packages and owns receipts, permissions and execution. UI adds no parser, receipt store, implicit grants or uncertain replay.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/apps/ExternalAppInstallDialog.tsx` - Unified installation review.
- `redeven:internal/envapp/ui_src/src/ui/apps/AppUpdateReviewDialog.tsx` - Update review.
