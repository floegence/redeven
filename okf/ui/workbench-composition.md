---
type: UI Contract
title: Workbench composition, input and surface lifetime
tags: [ui, workbench, composition, editing, persistence]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Published Floe owns canvas composition and generic input mechanics; Redeven supplies permission, persistence and selected-widget adapters. Pristine runtimes receive one English welcome canvas: two editable notes beside Files, Terminal and Monitoring in three unnamed regions.

# Contract

## Composition
Published matte palettes own canvas/widget/header/selection colors. Product adapters add no palette, preview or drag engine; adjacent-node changes retain responsive actions. Dark canvas has a 0.21 OKLCH lightness floor: Porcelain Dark uses #181819 around #0C0C0D body, including overview zoom; headers/borders/shadows/grid/light canvases retain palette/geometry.

Existing layouts, including intentionally empty advanced revisions, never reseed. Published controls own placeholders; locale changes update copy.

`workbench_layout_runtime` v6 added sticky-note titles. Schema v7 atomically updates saved App widget types, identity fields and replay events. Widget IDs, geometry, revisions and event order survive restart. Conflicting identity rolls back; layout grants no execution authority.

## Input ownership
Exported local-scroll viewport props declare `data-floe-canvas-wheel-interactive="true"` and a local-scroll role. Text-selection markers are separate and grant no wheel ownership unless combined with those props. Selected-widget boundaries guard canvas zoom. Image fit/actual-size reset deterministically; Ctrl/Cmd-wheel and keyboard `+`, `-`, `0`, `1` stay image-viewport scoped.

## Surface lifetime

The dense Workbench keeps its canvas cursor layer allocated between pans. While idle the layer passes pointer input to the underlying controls. The shared canvas owns pointer capture and the active grabbing cursor.

Keep widget identity through selection/loading/recovery. Floe owns Dock focus/sort; [navigation placement](activity-navigation-restoration.md) owns pins and window retention. Selected terminals own wheel without focus; unselected terminals yield to canvas. Shared overlays make retained content inert. Only Activity activation focuses the Web Services address field. Keep focus changes local even with a large hidden canvas. For descendant rules, use separate hover and `:focus-within` selectors. Nesting `:focus-within` inside `:is()` or `:not()` on the ancestor makes WebKit revisit retained subtrees.

Files and Preview use Floe's compact projection below 100% zoom. Their retained documents keep world-space dimensions while their outer frames follow the displayed size and position. Isolate document paint and layout. Round observed breadcrumb widths to CSS pixels. Offscreen Monitoring keeps authorized sampling/history. Panning never suspends Flower, changes transcript or clears draft. Respect Floe drag motion. Unselected widgets show new text immediately at full contrast; selection restores reveal for future text. Limit styling to affected elements.

[Page loading](page-loading-continuity.md#page-continuity) owns per-widget Suspense; [companion](flower-activity-companion.md#companion) owns Flower placement. Never pre-mount inactive features or eagerly start providers.

## Integration boundary
Projected widgets use the shared floating layer, never handmade viewport-to-surface coordinates or incidental DOM to infer canvas/input/recovery/focus/overlay ownership. Published Floeterm and floe-webapp own generic mechanisms.

# Boundaries

Published Floe owns composition editing/floating mechanics. [Database migrations](../architecture/database-schema-migrations.md) owns atomicity, incompatible-schema rejection and startup failure; users never delete layouts to upgrade.

Lazy loading cannot weaken permissions, restoration, input or recovery. Only shell recovery snapshots may suspend the Workbench interaction tree. After terminal failure the retained canvas has no read/write interaction until a new Desktop session opens.

# Evidence

`scripts/check_ui_tests.sh --workbench` installs Desktop dependencies before building Env App. Changed UI/toolchain/gate sources trigger local production measurements; ordinary CI checks registration. From the Env App UI package:

- `test:workbench-frames`: three rounds on 19 widgets at 40% (nine Files, four Markdown, offscreen monitor). Require ≥50 frames per rolling second including 1.25s post-input, ≥50 camera changes/s while moving, interval P95 ≤20 ms and max ≤50 ms (0.1 ms tolerance). Activity content ≤200 ms; Activity/Workbench ready ≤500 ms. Verify retained draft and record browser, fixture and timestamps.
- `test:workbench-webkit-pressure` / `test:workbench-chromium-pressure`: on macOS, 12s held drags across 23 overlapping windows and 5,200 rendered rows. Score first/final displacement and first accessible paint on initial and repeat Activity visits including More/plugin routes. Verify focus in the Web Services address and App Center search fields on each visit. Same frame budgets; workspace readiness ≤2.5s. Preserve unscorable raw input in `incompleteSample` and fail. WebKit is not Safari application qualification.
- `test:workbench-flower-pan` / `test:workbench-webkit-flower-pan`: two widgets, local simulated model, 145 initial paragraphs and 20 ms deltas. Score idle, running, three 12s streaming drags and completion during drag. Require visible updates, pointer capture, exact paragraphs and original draft. `scripts/checkWorkbenchFrames.mjs --chromium-flower-markdown` / `--webkit-flower-markdown` adds growing tables and split links with the same budgets and source-to-render checks. No phase waives another; invalid timestamps prove nothing.
- `redeven:internal/envapp/ui_src/src/ui/workbench/surface/RedevenWorkbenchSurface.composition.browser.test.tsx` - Published 35%/100% canvas colors, themes, localization/accessibility.
- `redeven:internal/envapp/ui_src/src/ui/workbench/workbenchInitialCanvas.test.ts` - Tests.
