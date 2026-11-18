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

Multi-plugin repositories expose one selection step. No plugin signature, publisher trust badge, official-only wizard or separate client protocol exists.

Updates inspect the installed original source before presenting a candidate. Changing source requires explicit consent. Same-version changed contents and downgrades are blocked in update review. Changed revision/identity or expired inspection invalidates consent. Missing or changed security evidence requires explicit review; no market preview substitutes for current Host inspection.

Lead with verified localized identity and versions. Show access changes and saved-data conversion once; collapse technical declarations, limits, hashes and source facts. Worker/storage methods imply no broad host access.

Dialogs provide scrollable content, visible actions, keyboard focus, localization, touch targets and reduced motion. Progress retains identity. Cancellation fences late replies; source edits clear repository selection and market expectations.

The install dialog shows the Host's grantable permissions for the exact package. First installs offer all shown choices selected; users may clear any or all. The final action says whether it will install and allow access or just install. Cancellation writes nothing. Manual updates start with no additional grants selected. Automatic updates submit none. Installed details remain available for later review or revocation. Surface launch targets come only from Host `action_state` and per-Surface authority; missing permissions lead to review of the exact installed instance.

## Installation progress

The Shell observes owner-scoped durable receipts and Execution progress. First installations can be recovered without an installed inventory row. Closing Plugin Center does not cancel admitted execution. Owner changes clear observers; reconnect restores receipts. Concurrent submits share one request, and lost replies query the same request ID.

A committed receipt remains committed even if post-commit execution or inventory refresh fails. Refresh retries only reconciliation. Unknown outcomes neither replay nor erase data. Definite failure requires a new review. Retained data uses the dedicated released recovery APIs, never automatic deletion followed by install.

Inventory refreshes share a queued read within the same turn and serialize later reads so post-mutation reconciliation cannot reuse a pre-mutation snapshot. Each result remains bound to the authenticated owner. A successful authoritative refresh retires committed-operation refresh warnings, including historical receipts whose installation is now absent; it never clears unknown effects or definite installation failures. Explicit refresh rereads installed state even if the market generation is unchanged. Completed installation stages retain their normal success presentation when a separate inventory read fails.

Both update paths close affected slots, retire authority, preserve layout and reconcile inventory through the placement coordinator. Completion offers opening only when current inventory permits it.

# Boundaries

[Surfaces](plugin-surfaces.md#discovery-and-surfaces) owns navigation and placement. [Package lifecycle](../architecture/redevplugin-package-lifecycle.md) owns source and automatic-update rules. ReDevPlugin owns package validation, durable receipts, permissions and execution; UI adds no parser, receipt database, implicit grants or uncertain replay.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/plugins/ExternalPluginInstallDialog.tsx` - Unified installation review.
- `redeven:internal/envapp/ui_src/src/ui/plugins/PluginUpdateReviewDialog.tsx` - Update review.
