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

Use Floe Tabs, one focus target per dropdown and distinct source/install/availability/selection states. Restore focus and selection on return. Reset disclosure on template change. Align desktop actions. Stack secondary before full-width primary on narrow screens with ≥44 px targets.

Scroll directory and detail independently. Show release/state, trust, source, platform and expandable artifact ID. Separate fill/check selection from focus and install. Start review at heading without taking directory focus. Retain position/actions during refresh and verification. See [Release selection](managed-service-release-discovery.md).

## Installation feedback

Keep one service/Environment header and stable workspace/version rows. Show assignment before inputs and consent. Keep notices and path warnings visible. Edits invalidate only admission. Renew from prior review without claiming path. Retry with inputs intact or change inaccessible directory.

Dismiss cancels preparation. Only Back restores catalog. Fence replies by drawer, identity and permission. Require fresh exact-plan click. [Progress](managed-service-operation-progress.md#install-admission-and-handoff) owns row, receipt lookup and handoff. Never auto-open.

## Execution feedback
Preserve reading position in one bounded command/output viewport. Unknown totals show bytes and indeterminate bar. Derive speed from measured bytes. Cached pulls show zero transfer. Separate layer counts.

# Boundaries

Localize backend facts and actions. Keep entrance errors readable and retryable. Load collection/loading styles at startup, management/version styles with page.

# Evidence

WebServicesPage.browser.test.tsx checks themes, localization, keyboard accessibility, consent, retries, handoff and responsive layouts. managedServiceInstallPreparation.test.ts checks inputs, paths, expiry, fencing and safe retry. ManagedServiceOperation.browser.test.tsx checks output with recorded Docker transfers.
