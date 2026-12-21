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

Keep placeholder until authoritative data or actionable error. Separate inventory from mutation/attachment progress without extra rows, gutters or delay. Preserve same-resource drafts. Submit only with current permission/readiness. Unknown Runtime stays pending. Failed previews show requested path/retry without stale content.

`ENV_PAGE_PRESENTATIONS` maps Activity/Workbench built-ins to frames. Features own readiness. Use [snapshots](env-resource-cache.md) for inventory. Keep Files chrome until directory response, selected canvas through library arrival and terminal/monitor content after first response. [Navigation](filesystem-picker-navigation.md) owns picker security.

## Connection continuity

Keep workspace/drafts on recoverable loss. One nonmodal control announces changes, recovery and diagnostics. Pulse only during recovery with motion enabled. Never queue offline writes. Block initial load, revocation and terminal recovery failure.

## Asynchronous layout

Place Floe `FeedbackIndicator` in existing title/action row. Group explanation and actions in disclosure. Toast brief receipts. Preserve layout, focus, drafts and authority on dismissal. Explain destructive consequences before consent. Separate empty and blocking initial states.

Size published Button/StableText for localized outcomes. Fix actions outside scrolling preparation. Bound unknown images to 16:9 contain, diagrams/errors to reserved viewports. Warn/retry in refresh control. Announce details out of flow preserving empty lists.

## Reload geometry
Install Floe reload-placeholder before modules/styles in HTML head. Store geometry alone, infer no counts. Registry and [Activity restoration](activity-navigation-restoration.md) govern selection. Fresh data sets layout.

## Asset recovery
Published createDocumentAssetRecovery captures entry URLs and offers quiet updated/unavailable notice with explicit reload. Preserve authenticated route. Never retain old bundles, rewrite names or serve HTML as JavaScript.

# Boundaries

Access loss overrides retention. Measure actual chart/table tops. Use published dependencies without overlays. Geometry grants nothing. Recover from storage failure. Validate assets separately. Import/build failures retain drafts, authentication and process identity without reload.

# Evidence

EnvPortForwardsPage.templateContinuity.browser.test.tsx measures drawer/input/focus/selection/scroll/tooltip bounds across cache, failure, recovery, Host/Container/Compose and localized narrow/desktop/empty states. FlowerSurface.settingsDialog, GitTemplateImport and tessiven-runtime-dialog-continuity cover retained settings, failed previews and canvas arrival. EnvPageLoading.tsx owns frames.
