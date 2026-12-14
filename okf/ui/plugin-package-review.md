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

App Center has one installed-instance update review. The install dialog cannot submit updates. Both flows share source validation and the verified access, provenance and integrity report. An upload with no reusable source starts on the file tab. Disable inspection until there is a nonempty file or valid HTTPS source. Request source-change consent only after the Host challenges the update; show the change without credentials or query values. Editing the input, changing the target revision or closing review invalidates consent. Require a matching update intent, App ID, instance and revision before showing a candidate or committing it.

Lead with verified localized identity, versions, access changes and saved-data impact. Select once for multi-App repositories. If the market preview declares a saved-data conversion, show the impact before confirmation; its source versions, method and limits are available on demand. Expanding those details does not download the package, install it or grant access. Keep technical contracts and hashes collapsed; no trust badge or official-only wizard. Source edits clear previous expectations. Updates inspect the installed original source; a source change needs consent. A changed identity or revision, or expired inspection, invalidates the review. Block same-version changed bytes and downgrades here; missing or changed security evidence requires explicit review.

Show exact grantable selections under policy; existing grants need no new consent, denied/revoked stay unchecked. User may clear all. Cancel writes nothing; automatic updates add no grants. Bound scrollable review to viewport (38rem cap), keeping actions, keyboard focus and touch targets accessible. Only Host `action_state` and per-surface authority expose launch; missing grants open exact installed-instance review.

## Failed checks

Use the released platform error code, not response text or an HTTP status guessed by the UI. Distinguish GitHub API throttling from connection failures, timeouts, inaccessible sources, missing releases, integrity failures and policy denials. Never show raw request errors or upstream URLs as diagnostics. For a GitHub cooldown, show the local retry time from the verified delay; enable the action at expiry without sending a request. The platform client enforces the shared cooldown across callers.

Retry only the failed read: preview before download, or inspection of the same source for the current instance and revision. A failed preview never enables download. Replace stale checks on target changes; hiding a running download still preserves the transfer. An edited source requires fresh evidence and cannot inherit consent. No check retries a commit.

## Installation progress

Project durable receipts and Execution independently. Hide does not cancel; owner change clears observer; reconnect can restore a first-install receipt without inventory. Coalesce duplicate submits under the same request. Lost response queries that ID. Never replay unknown, discard committed state after refresh failure or delete/reinstall to recover data.

Serialize owner-bound inventory reads: share same-turn reads, never reuse pre-mutation snapshot for reconciliation. Successful authoritative refresh retires committed refresh warnings even for now-absent instances, not definite failures/unknown effects. Explicit refresh rereads installed state regardless of market generation. Keep completed stages successful when only inventory read fails. Placement coordinator closes affected slots, retires authority and preserves layout; offer Open only from current inventory.

# Boundaries

[Surfaces](plugin-surfaces.md#discovery-and-surfaces) owns navigation and placement. [Package lifecycle](../architecture/redevplugin-package-lifecycle.md) owns source and automatic-update rules. ReDevPlugin owns package validation, durable receipts, permissions and execution; UI adds no parser, receipt database, implicit grants or uncertain replay.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/apps/ExternalAppInstallDialog.tsx` - Unified installation review.
- `redeven:internal/envapp/ui_src/src/ui/apps/AppUpdateReviewDialog.tsx` - Update review.
