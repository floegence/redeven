---
type: UI Contract
title: Page loading, asynchronous feedback and document recovery
tags: [ui, startup, lifecycle, workbench]
lifecycle: contract
reviewed_at: "2026-11-30"
---
# Summary

Initial loads reserve the destination's geometry. Refresh keeps the last successful result, including an empty one, and preserves focus, scroll and expansion. Pagination reports progress at the end of the list. A reply for an old resource cannot replace a newer selection or consume its draft.

# Contract

## Page continuity

Keep a structural placeholder until authoritative data or actionable error. Separate inventory from mutation/attachment progress; neither feedback nor failure adds a row, gutter or delay. Preserve same-resource drafts but require current permission/readiness to submit. Unknown Runtime is pending. Failed previews show the requested path/retry, never stale file content.

`ENV_PAGE_PRESENTATIONS` maps Activity/Workbench built-ins to frames; features own initial readiness. Use [resource snapshots](env-resource-cache.md), not metrics as inventory. Retain Files chrome until directory response, selected canvas through library arrival and terminal/monitor content after first response. [Filesystem navigation](filesystem-picker-navigation.md) owns picker security.

## Connection continuity

Retain workspace/drafts through recoverable loss. One nonmodal control announces changes, offers recovery and discloses diagnostics. Pulse only during recovery with motion enabled. Never queue offline writes. Block initial load, revoked access and terminal recovery failure.

## Asynchronous layout

Keep asynchronous feedback out of rendered flow. Place Floe `FeedbackIndicator` in existing title/action row and group explanation with actions in disclosure. Toast brief receipts. Preserve layout, focus, drafts and authority through dismissal. Show destructive consequences before consent. Treat empty and blocking initial states separately.

Use published Button/StableText sized for localized outcomes. Fix actions outside scrollable preparation. Bound unknown images to 16:9 contain and diagrams/errors to reserved viewports. Warn/retry in the original refresh control; announce details out of flow without replacing successful empty lists.

## Reload geometry
Install Floe reload-placeholder in HTML head before modules/styles. Store geometry alone without inferring counts. Page registry and [Activity restoration](activity-navigation-restoration.md) govern selection. Fresh data determines final layout.

## Asset recovery
Published createDocumentAssetRecovery captures entry URLs and exposes unobtrusive updated/unavailable notice with explicit reload. Preserve authenticated route; never retain old bundles, rewrite names or serve HTML as JavaScript.

# Boundaries

Access loss overrides local retention. Measure actual chart/table tops. Use published dependencies without overlays. Geometry grants nothing. Recover through storage failure. Validate assets independently of transport. Import/build failures preserve drafts, authentication and process identity without auto-reload.

# Evidence

EnvPortForwardsPage.templateContinuity.browser.test.tsx measures real drawer/input/focus/selection/scroll/tooltip bounds across cache/failure/recovery, Host/Container/Compose and localized narrow/desktop/empty states. FlowerSurface.settingsDialog, GitTemplateImport and tessiven-runtime-dialog-continuity browser suites cover retained settings, failed new-file previews and canvas arrival. EnvPageLoading.tsx owns frames.
