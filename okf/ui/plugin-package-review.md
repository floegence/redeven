---
type: UI Contract
title: App package review, installation and saved-data recovery
tags: [ui, apps, review, lifecycle]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

All App sources share the released package inspection and durable installation flow. Market installs bind the selected repository, release and asset to the expected package, security and contract hashes. Direct installation accepts an HTTPS URL, a GitHub repository or an uploaded `.redevplugin` package.

# Contract

## Package review

Separate App Center updates from installation. Share source validation and verified access, provenance and integrity. Start uploads lacking reusable source on file tab. Require nonempty file or valid HTTPS source. Updates inspect installed source. Only Host challenge requests source-change consent. Redact credentials/query values. Invalidate consent on edit, revision change or close. Require matching update intent, App ID, instance and revision through display and commit.

Lead with verified localized identity, versions, access and data impact. Choose once per multi-App repository. Show declared market conversions before confirmation. Disclose source versions, method and limits without download, install or grant. Collapse technical contracts/hashes. Avoid trust badges and official-only wizards. Source edits clear expectations. Invalidate expired inspections and changed targets. Block downgrades and same-version byte changes. Review missing/changed security evidence explicitly.

Offer exact policy-permitted grants. Existing grants need no fresh consent. Leave denied/revoked options unchecked. Allow clearing all. Cancel writes nothing. Automatic updates add no grants. Cap scrolling review at viewport and 38rem with accessible actions/focus/touch. Launch requires Host `action_state` and surface authority. Review missing grants by installed instance.

## Failed checks

Use released platform codes only. Distinguish GitHub throttling, connection, timeout, inaccessible source, missing release, integrity and policy errors. Hide raw errors and upstream URLs. Show verified GitHub retry time locally. Re-enable at expiry without sending. Platform client shares cooldown.

Retry only preview or same-source inspection for current instance/revision. Require successful preview before download. Replace stale checks on target change. Hidden downloads continue. Never retry commits.

## Installation progress

Project durable receipts and Execution independently. Hide does not cancel; owner change clears observer; reconnect can restore a first-install receipt without inventory. Coalesce duplicate submits under the same request. Lost response queries that ID. Never replay unknown, discard committed state after refresh failure or delete/reinstall to recover data.

Serialize owner inventory reads and share within turn. Reconcile from post-mutation snapshots only. Success retires committed refresh warnings even for absent instances. Keep failures/uncertainty. Explicit refresh rereads installations independently of market. Preserve completed stages on inventory failure. Placement closes affected slots, retires authority and keeps layout. Offer Open from current inventory only.

# Boundaries

[Surfaces](plugin-surfaces.md#discovery-and-surfaces) owns navigation and placement, [Package lifecycle](../architecture/redevplugin-package-lifecycle.md) source and automatic updates. ReDevPlugin validates packages and owns durable receipts, permissions and execution. UI adds no parser, receipt store, implicit grants or replay of uncertain writes.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/apps/ExternalAppInstallDialog.tsx` - Unified installation review.
- `redeven:internal/envapp/ui_src/src/ui/apps/AppUpdateReviewDialog.tsx` - Update review.
