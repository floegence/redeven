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

Recoverable transport loss retains admitted workspaces and local drafts. One nonmodal status control announces changes and offers current recovery actions, with diagnostics behind disclosure. Pulse only active recovery, respecting reduced motion. Never queue remote mutations offline. Initial load, revoked access and terminal recovery failure remain blocking.

## Asynchronous layout

Never insert asynchronous notices, warnings, errors or recovery buttons into the reading flow of an already rendered surface. Use a published Floe `FeedbackIndicator` in a stable existing title or action row for persistent local feedback; keep the explanation and its actions together in the disclosure. Transient acknowledgements can use the existing toast layer. Neither announcing nor dismissing feedback moves content, takes focus, clears a draft or restores authority. Keep destructive consequences visible before consent; empty and blocking initial states are not notifications.

Use published Button/StableText sized for localized outcomes. Fix actions outside scrollable preparation. Bound unknown images to 16:9 contain and diagrams/errors to reserved viewports. Warn/retry in the original refresh control; announce details out of flow without replacing successful empty lists.

## Reload geometry
Install independent Floe reload-placeholder in HTML head before modules/styles. It stores no HTML/content/images/inputs/URLs/permissions and invents no resource count. Shared page registry and [Activity restoration](activity-navigation-restoration.md) own eligibility/selection; fresh data may change final layout.

## Asset recovery
Published createDocumentAssetRecovery captures entry URLs and exposes unobtrusive updated/unavailable notice with explicit reload. Preserve authenticated route; never retain old bundles, rewrite names or serve HTML as JavaScript.

# Boundaries

Loading remains local; access loss outranks retention. Acceptance measures real content tops (charts/session tables), not empty feedback margins. Use published dependencies without overlays. Remembered geometry grants no data/authority; storage failure cannot block recovery. Transport readiness proves no asset validity. Import/build failures cannot auto-reload over drafts or change authentication/process identity.

# Evidence

EnvPortForwardsPage.templateContinuity.browser.test.tsx measures real drawer/input/focus/selection/scroll/tooltip bounds across cache/failure/recovery, Host/Container/Compose and localized narrow/desktop/empty states. FlowerSurface.settingsDialog, GitTemplateImport and tessiven-runtime-dialog-continuity browser suites cover retained settings, failed new-file previews and canvas arrival. EnvPageLoading.tsx owns frames.
