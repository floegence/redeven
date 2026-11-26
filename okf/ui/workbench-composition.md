---
type: UI Contract
title: Workbench composition, input and surface lifetime
tags: [ui, workbench, composition, editing, persistence]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Published Floe owns canvas composition and generic input mechanics; Redeven supplies permission, persistence and selected-widget adapters. Pristine runtimes receive one English welcome canvas: two editable notes beside Files, Terminal and Monitoring in three unnamed regions.

# Contract

## Composition
Published matte palettes own canvas/widget/header/selection colors. Product adapters add no palette, preview or drag engine; adjacent-node changes retain responsive actions. Dark canvas has a 0.21 OKLCH lightness floor: Porcelain Dark uses #181819 around #0C0C0D body, including overview zoom; headers/borders/shadows/grid/light canvases retain palette/geometry.

Existing layouts, including intentionally empty advanced revisions, never reseed. Published controls own placeholders; locale changes update copy.

`workbench_layout_runtime` schema v6 appends sticky-note title via contiguous 5→6 migration. Handlers use current schema and persist material changes.

## Input ownership
Exported local-scroll viewport props declare `data-floe-canvas-wheel-interactive="true"` and a local-scroll role. Text-selection markers are separate and grant no wheel ownership unless combined with those props. Selected-widget boundaries guard canvas zoom. Image fit/actual-size reset deterministically; Ctrl/Cmd-wheel and keyboard `+`, `-`, `0`, `1` stay image-viewport scoped.

## Surface lifetime
Selection/loading/recovery retain widget identity. Floe owns Dock focus and sorting; [navigation placement](activity-navigation-restoration.md) owns independent Dock pin/order preferences, hidden-entry access and window retention. Selected Terminal viewports own wheel without DOM focus, unselected viewports remain canvas-owned. Shared recovery overlays make retained content inert without a visibility store.

Files and preview bodies retain their documents and isolate layout and paint while the camera moves. Breadcrumbs round each observed border-box width to the nearest CSS pixel before deciding which directories fit. Monitoring continues sampling under its existing permissions while offscreen. Returning to the panel shows current processes and the bounded chart history, including samples collected while hidden.

Activating Workbench leaves keyboard focus with the canvas or intended widget. The Web Services address field requests focus on Activity activation only. Its Workbench instance accepts focus through user input.

Panning with a live Flower widget does not suspend its output, replace its transcript, or clear the draft. A held pan uses Floe's drag motion preference. Unselected Flower widgets render new text immediately at full contrast; selecting the widget restores the normal reveal for subsequent text. Style changes for goals, tool groups, header actions and global dialogs target their own elements, not the entire live conversation.

[Page loading](page-loading-continuity.md#page-continuity) supplies per-widget Suspense/initial presentation while the canvas stays mounted; [Activity companion](flower-activity-companion.md#companion) owns retained Flower placement. Lazy delivery adds no lifecycle and cannot pre-mount inactive features or initialize Flower providers eagerly.

## Integration boundary
Projected widgets use the shared floating layer, never handmade viewport-to-surface coordinates or incidental DOM to infer canvas/input/recovery/focus/overlay ownership. Published Floeterm and floe-webapp own generic mechanisms.

# Boundaries

Published Floe owns composition editing/floating mechanics. [Database migrations](../architecture/database-schema-migrations.md) owns atomicity, incompatible-schema rejection and startup failure; users never delete layouts to upgrade.

Lazy loading cannot weaken permissions, restoration, input or recovery. Only shell recovery snapshots may suspend the Workbench interaction tree. After terminal failure the retained canvas has no read/write interaction until a new Desktop session opens.

# Evidence

Changes to Env App, its embedded UI surfaces, the Node toolchain or the gate itself trigger `scripts/check_ui_tests.sh --workbench` in the local main pre-push profile. The UI gate installs Desktop dependencies before building Env App so shared imports resolve on a clean checkout. Ordinary GitHub CI checks the gate registration. Browser measurements run locally against the production build.

The full local UI gate includes `pnpm run test:workbench-frames` from the Env App UI package against a production build. Its isolated 19-widget workspace includes nine Files windows, four Markdown previews and an offscreen monitor at 40% zoom. Three rounds qualify camera movement, Activity/Workbench returns and Flower/Terminal switches with a retained draft. For dragging and Activity destinations, every rolling second must contain at least 50 animation frames, including the 1.25 seconds after each interaction. The moving camera must also change at least 50 times per rolling second. The frame interval budget is 20 ms at p95 and 50 ms maximum with 0.1 ms timestamp tolerance. An Activity destination must reveal usable content within 200 ms of trusted input. Switching the entire workspace between Activity and Workbench has a 500 ms readiness budget in this fixture. Reports include browser version, fixture size and frame timestamps.

The macOS browser pressure gates hold the pointer for 12 seconds across 23 overlapping windows with 5,200 rendered Markdown rows, nine Files windows, sticky notes, annotations and background regions. From the initial Terminal surface, first opening Flower must reveal the seeded conversation. Later visits must restore its composer and draft. Other Activity destinations are measured on their first and repeat visits, including entries reached through More and Plugin Center. Each click samples the first frame with visible, accessible content. Reports retain trusted move and camera timestamps for the full hold, including the first and final displacement. Both gestures and Activity navigation retain the frame budgets above. Switching between Activity and Workbench has a separate 2.5-second readiness limit under this load. Run `pnpm run test:workbench-webkit-pressure` for WebKit or `pnpm run test:workbench-chromium-pressure` for Chromium. Safari application qualification requires a separate observation in Safari.

If a collected interaction cannot be scored (for example, displacement spans less than one second), the gate fails and preserves its raw timestamps in `incompleteSample`, outside the scored `samples` list.

The explicit Flower pressure check uses the same budgets on a two-widget Flower/Files canvas. `pnpm run test:workbench-flower-pan` (Chromium) or `pnpm run test:workbench-webkit-flower-pan` (WebKit) serves a local model with 145 initial Markdown paragraphs and one delta every 20 ms. It checks idle, running without new text, three 12-second streaming drags and completion during a held drag. It requires visible updates throughout streaming, uninterrupted pointer capture, exact rendered paragraphs and the original draft. Only the model service is simulated.

From the Env App UI package, `node scripts/checkWorkbenchFrames.mjs --chromium-flower-markdown` (or `--webkit-flower-markdown`) adds a separate growing-table and split-link workload. It retains the seed, the timing and input budgets, the draft, and source-to-render checks for all paragraphs, cells and links. A successful streaming phase does not waive the idle or completion phase. Missing or invalid timestamps are not performance evidence.

- `redeven:internal/envapp/ui_src/src/ui/workbench/surface/RedevenWorkbenchSurface.composition.browser.test.tsx` - Published 35%/100% canvas colors, themes, localization/accessibility.
- `redeven:internal/envapp/ui_src/src/ui/workbench/workbenchInitialCanvas.test.ts` - Tests.
