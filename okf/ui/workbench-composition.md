---
type: UI Contract
title: Workbench composition, input and surface lifetime
tags: [ui, workbench, composition, editing, persistence]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Published Floe owns canvas composition and generic input mechanics; Redeven supplies permission, persistence and selected-widget adapters. Pristine runtimes receive one English welcome canvas: two editable notes beside Files, Terminal and Monitoring in three unnamed regions.

# Contract

## Composition
Use published matte palette and drag/preview mechanics. Preserve responsive actions on sibling changes. Dark canvas floor is 0.21 OKLCH lightness. Use #181819 around #0C0C0D Porcelain Dark body through overview zoom. Preserve header, border, shadow, grid and light canvas geometry/colors.

Existing layouts, including intentionally empty advanced revisions, never reseed. Published controls own placeholders; locale changes update copy.

`workbench_layout_runtime` v6 added sticky-note titles. Schema v7 atomically updates saved App widget types, identity fields and replay events. Widget IDs, geometry, revisions and event order survive restart. Conflicting identity rolls back; layout grants no execution authority.

## Input ownership
Local-scroll props expose `data-floe-canvas-wheel-interactive="true"` and role. Text-selection markers alone confer no wheel access. Guard canvas zoom by selected widget. Scope deterministic image fit/actual size, Ctrl/Cmd-wheel and keyboard `+`, `-`, `0`, `1` to image viewport.

## Surface lifetime

Keep dense canvas cursor layer allocated and pointer-transparent between pans. Shared canvas owns capture and grabbing cursor.

Preserve widgets through selection/load/recovery. Floe owns Dock focus/sort, [navigation placement](activity-navigation-restoration.md) pins and windows. Selected terminals own wheel even unfocused. Others yield to canvas. Overlays disable retained content. Only Activity activation focuses Web Services address. Keep focus local. Separate hover and `:focus-within` selectors to avoid WebKit traversing hidden trees for ancestor `:is()` or `:not()`.

Use the page interaction class for widget transitions. Keep Redi heading selectors local and suppress decorative motion through positive Floe gesture selectors. Negating the gesture on the document above relational selectors makes WebKit traverse unrelated retained content on every press and release.

For large Activity features, separate first stylesheet adoption and page mount by a paint inside the existing lazy boundary. Return visits reuse the resolved component. Readiness still requires accessible content.

Below 100% zoom project Files/Preview via Floe compact frames at display geometry around isolated world-size documents. Round breadcrumb widths to CSS pixels. Keep authorized Monitoring samples/history offscreen. Preserve Redi transcript/draft and operation during pan. Respect Floe drag motion. Show new text immediately at full contrast until selected. Reveal future text locally after selection.

[Page loading](page-loading-continuity.md#page-continuity) owns per-widget Suspense; [companion](flower-activity-companion.md#companion) owns Redi placement. Never pre-mount inactive features or eagerly start providers.

## Integration boundary
Use shared floating layers. Never infer ownership from incidental DOM or convert projected coordinates manually. Floeterm and floe-webapp supply shared mechanics.

# Boundaries

[Database migrations](../architecture/database-schema-migrations.md) owns atomic startup validation and rejection without user deletion.

Preserve access, restoration, input and recovery through lazy load. Only shell recovery snapshots may suspend Workbench. Terminal failure disables retained canvas until new Desktop session.

# Evidence

`scripts/check_ui_tests.sh --workbench` installs Desktop dependencies before building Env App. Changed UI/toolchain/gate sources trigger local production measurements; ordinary CI checks registration. From the Env App UI package:

- `test:workbench-frames`: three rounds on 19 widgets at 40% (nine Files, four Markdown, offscreen monitor). Require ≥50 frames per rolling second including 1.25s post-input, ≥50 camera changes/s while moving, interval P95 ≤20 ms and max ≤50 ms (0.1 ms tolerance). Activity content ≤200 ms; Activity/Workbench ready ≤500 ms. Verify retained draft and record browser, fixture and timestamps.
- `test:workbench-webkit-pressure` / `test:workbench-chromium-pressure`: on macOS, 12s held drags across 23 overlapping windows and 5,200 rendered rows. Score first/final displacement and first accessible paint on initial and repeat Activity visits including More/plugin routes. Verify focus in the Web Services address and App Center search fields on each visit. Same frame budgets; workspace readiness ≤2.5s. One input session owns each held drag. Require continuous pointer capture and left-button motion through release. Record interrupted input including button state and coordinates. Preserve unscorable raw input in `incompleteSample` and fail. WebKit is not Safari application qualification.
- `test:workbench-flower-pan` / `test:workbench-webkit-flower-pan`: two widgets, local simulated model, 145 initial paragraphs and 20 ms deltas. Score idle, running, three 12s streaming drags and completion during drag. Require visible updates, pointer capture, exact paragraphs and original draft. `scripts/checkWorkbenchFrames.mjs --chromium-flower-markdown` / `--webkit-flower-markdown` adds growing tables and split links with the same budgets and source-to-render checks. No phase waives another; invalid timestamps prove nothing.
- `redeven:internal/envapp/ui_src/src/ui/workbench/surface/RedevenWorkbenchSurface.composition.browser.test.tsx` - Published 35%/100% canvas colors, themes, localization/accessibility.
- `redeven:internal/envapp/ui_src/src/ui/workbench/workbenchInitialCanvas.test.ts` - Tests.
