---
type: UI Contract
title: Plugin package review, installation and saved-data recovery
tags: [ui, plugins, review, lifecycle]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

All plugin sources share released package inspection, exact review and durable installation. Market installs automatically inspect the selected repository/release/asset and expected package/security/contract hashes. Direct installation accepts HTTPS, GitHub repository or uploaded `.redevplugin` bytes.

# Contract

## Package review

Lead with verified localized identity, versions, access changes and saved-data impact. Select once for multi-plugin repositories. Collapse technical contracts/hashes; no signature, trust badge or official-only wizard. Source edits clear previous expectations. Updates inspect installed original source; source change needs consent. Changed identity/revision/expired inspection invalidates review. Block same-version changed bytes and downgrades here; missing or changed security evidence requires explicit review.

Show exact grantable selections under policy; existing grants need no new consent, denied/revoked stay unchecked. User may clear all. Cancel writes nothing; automatic updates add no grants. Bound scrollable review to viewport (38rem cap), keeping actions, keyboard focus and touch targets accessible. Only Host `action_state` and per-surface authority expose launch; missing grants open exact installed-instance review.

## Installation progress

Project durable receipts and Execution independently. Hide does not cancel; owner change clears observer; reconnect can restore a first-install receipt without inventory. Coalesce duplicate submits under the same request. Lost response queries that ID. Never replay unknown, discard committed state after refresh failure or delete/reinstall to recover data.

Serialize owner-bound inventory reads: share same-turn reads, never reuse pre-mutation snapshot for reconciliation. Successful authoritative refresh retires committed refresh warnings even for now-absent instances, not definite failures/unknown effects. Explicit refresh rereads installed state regardless of market generation. Keep completed stages successful when only inventory read fails. Placement coordinator closes affected slots, retires authority and preserves layout; offer Open only from current inventory.

# Boundaries

[Surfaces](plugin-surfaces.md#discovery-and-surfaces) owns navigation and placement. [Package lifecycle](../architecture/redevplugin-package-lifecycle.md) owns source and automatic-update rules. ReDevPlugin owns package validation, durable receipts, permissions and execution; UI adds no parser, receipt database, implicit grants or uncertain replay.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/plugins/ExternalPluginInstallDialog.tsx` - Unified installation review.
- `redeven:internal/envapp/ui_src/src/ui/plugins/PluginUpdateReviewDialog.tsx` - Update review.
