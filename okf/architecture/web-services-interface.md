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
Centered header/launcher/toolbar/list. Rows have minimum64px, never fixed height; narrow/localized text wraps. [Layout stability](../ui/page-loading-continuity.md#asynchronous-layout) owns async status.

## Opening restrictions
Unavailable Open retains ordinary icon/native disabled state; focusable wrapper explains why on keyboard/touch/hover. Name actual action/stage. Executable permitted Start becomes primary.

## Review and focus
One drawer presents conclusion, compact resources and actions. Known inventory may replace old inspection; unknown preserves facts. Older/unknown targets retain stop-first and explicit update; originally stopped services remain stopped.

## Templates and versions

Use Floe Tabs and one focus target per dropdown. Keep source groups, installed status, unavailable reason and reviewed selection distinct. Return preserves focus/selection; template change resets disclosure. On desktop fix actions to one edge; on narrow screens place secondary above full-width primary with ≥44px targets and reading order intact.

Directory and detail scroll independently. Show release/state, trust, source, platform and expandable artifact identity. Selection uses fill/check, not installed or focus state; start the new review at its heading without moving directory focus. Refresh and verification retain place and actions. [Release selection](managed-service-release-discovery.md) owns update/stop authority.

## Installation feedback

Keep one service/Environment header and stable workspace/version rows during review. Show the full assigned path before inputs or consent. Keep required notices and custom-path warnings visible; optional facts may collapse. Editing inputs invalidates admission, not the displayed assignment. Renew with previous review, never claim the path. On loss offer explicit Retry with inputs retained; for inaccessible custom paths choose another directory.

Dismiss cancels preparation, not navigation; only Back returns to catalog. Fence replies by drawer, identity and permissions. Only a fresh click on the exact full plan deploys. [Progress](managed-service-operation-progress.md#install-admission-and-handoff) owns appended row, receipt lookup and handoff. Completion opens nothing automatically.

## Execution feedback
One bounded command/output viewport retains earlier reader position. Unknown totals show transferred bytes and indeterminate bar; measured bytes enable speed, fully cached pulls show zero transfer. Layer counts remain separate.

# Boundaries

Map backend facts/capabilities into localized labels/icons. Entrance errors remain readable without blocking another attempt. Initial shell loads collection/loading styles only; management/version styles load with the page.

# Evidence

WebServicesPage.browser.test.tsx covers themes, localized paths, keyboard/accessibility/consent, preparation/retry/handoff and desktop/narrow layouts. managedServiceInstallPreparation.test.ts verifies exact inputs, stable paths, expiry/fencing/effect-free retry. ManagedServiceOperation.browser.test.tsx verifies fixed output using recorded Docker transfers.
