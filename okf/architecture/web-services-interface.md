---
type: UI Contract
title: Web Services interface
tags: [architecture, ui, desktop, accessibility]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Activity/Workbench share service list/drawer: identity, state, action, facts. Template previews show source, version, access mode and disk requirements. A closed keyboard disclosure retains technical identity/endpoints/lifecycle/paths; commands and installation steps are never expanded by default.

# Contract

## Collection
Center header, launcher, toolbar and list. Rows grow from 64 px and wrap localized text. Follow [async layout](../ui/page-loading-continuity.md#asynchronous-layout).

## Opening restrictions
Keep Open icon and native disabled state. Explain action/stage via focusable keyboard/touch/hover wrapper. Promote Start when permitted and executable.

## Review and focus
Show conclusion, resources and actions in one drawer. Replace inspection only with known inventory. Older/unknown targets require stop before explicit update. Keep stopped services stopped.

## Templates and versions

Use Floe Tabs and one focus target per dropdown. Separate source, installed state, availability and selection. Restore focus/selection on return. Reset disclosure on template change. Align desktop actions. On narrow screens place secondary above full-width primary in reading order with ≥44 px targets.

Scroll directory and detail separately. Show release/state, trust, source, platform and expandable artifact ID. Mark selection with fill/check independently of focus or install. Start review at heading without stealing directory focus. Preserve place/actions during refresh and verification. [Release selection](managed-service-release-discovery.md) governs update/stop.

## Installation feedback

Keep one service/Environment header and stable workspace/version rows. Show full assignment before inputs/consent. Keep required notices and path warnings visible. Edits invalidate admission only. Renew via prior review without claiming path. Offer Retry retaining inputs or another directory for inaccessible paths.

Dismiss cancels preparation. Only Back returns to catalog. Fence replies by drawer, identity and permission. Require fresh click on exact plan. [Progress](managed-service-operation-progress.md#install-admission-and-handoff) owns row, receipt lookup and handoff. Never auto-open on completion.

## Execution feedback
Preserve reading position in one bounded command/output viewport. Unknown totals show bytes and indeterminate bar. Derive speed from measured bytes. Cached pulls show zero transfer. Separate layer counts.

# Boundaries

Localize backend facts and actions. Keep entrance errors readable and retryable. Load collection/loading styles at startup, management/version styles with page.

# Evidence

WebServicesPage.browser.test.tsx covers themes, localized paths, keyboard/accessibility/consent, preparation/retry/handoff and desktop/narrow layouts. managedServiceInstallPreparation.test.ts verifies exact inputs, stable paths, expiry/fencing/effect-free retry. ManagedServiceOperation.browser.test.tsx verifies fixed output using recorded Docker transfers.
