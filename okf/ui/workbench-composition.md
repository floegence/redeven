---
type: UI Contract
title: Workbench composition, input and surface lifetime
tags: [ui, workbench, composition, editing, persistence]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Published Floe owns canvas composition and generic input mechanics; Redeven supplies permission, persistence and selected-widget adapters. Pristine runtimes receive one English welcome canvas: two editable notes beside Files, Terminal and Monitoring in three unnamed regions.

# Contract

## Composition
Use published matte palette and drag/preview. Keep actions responsive to sibling changes. Dark canvas floor is 0.21 OKLCH lightness. Maintain #181819 around #0C0C0D Porcelain Dark body through overview zoom. Preserve header, border, shadow, grid and light canvas.

Never reseed existing layouts, including intentionally empty advanced revisions. Published controls localize placeholders.

`workbench_layout_runtime` v6 added sticky-note titles. v7 atomically updates App widget types, identity and replay events, preserving IDs, geometry, revisions and order across restart. Roll back identity conflicts. Layout grants no execution.

## Input ownership
Local-scroll props expose `data-floe-canvas-wheel-interactive="true"` and role. Selection markers grant no wheel access. Gate zoom by selected widget. Scope deterministic fit/actual size, Ctrl/Cmd-wheel and `+`, `-`, `0`, `1` to image viewport.

## Surface lifetime

Retain the pointer-transparent cursor layer between pans. Capture and move the canvas immediately. After the first pan frame, suppress decorative motion across the document only while the same gesture remains active. This keeps WebKit root style invalidation off the first frame.

Preserve widgets through selection/load/recovery. Floe owns Dock focus/sort, [navigation](activity-navigation-restoration.md) pins/windows. Selected terminals own wheel even unfocused. Others yield to canvas. Overlays disable retained content. Only Activity activation focuses Web Services address. Keep focus local. Separate hover and `:focus-within` to avoid WebKit hidden-tree traversal via ancestor `:is()`/`:not()`.

Use page interaction class for transitions, local Redi heading selectors and positive Floe gesture selectors to suppress decoration. Negating gestures above relational selectors forces WebKit to traverse unrelated content on press/release.

Within lazy boundary paint once between large Activity stylesheet adoption and first mount. Reuse resolved component. Require accessible content for readiness.

Files and Preview use Floe compact zoom. Keep document layout, focus and selection stable. Follow the pointer and update the percentage once per frame. After 160 ms at a stable scale below 100%, settle visible frames at display size one per frame. Defer offscreen frames until visible. Round breadcrumbs to CSS pixels. Keep authorized Monitoring samples/history offscreen. Retain Redi transcript, draft and operation during pan. Respect Floe drag motion. Show new text immediately at full contrast until selected, then reveal future text locally.

[Loading](page-loading-continuity.md#page-continuity) owns widget Suspense, [companion](flower-activity-companion.md#companion) Redi placement. Avoid inactive mounts and eager providers.

## Integration boundary
Share Floeterm/floe-webapp mechanics and floating layers. Never infer ownership from DOM or manually convert projected coordinates.

# Boundaries

[Migrations](../architecture/database-schema-migrations.md) validate startup atomically and reject errors without deleting user data.

Keep access, restoration, input and recovery through lazy loading. Only shell recovery snapshots suspend Workbench. Terminal failure disables canvas until new Desktop session.

# Evidence

`scripts/check_ui_tests.sh --workbench` installs Desktop dependencies before building Env App. UI/toolchain/gate changes trigger local production checks from Env App UI. CI checks registration only.

- `test:workbench-frames` uses Chromium with 19 widgets at 40% (nine Files, four Markdown, offscreen monitor). Require ≥50 frames per rolling second through 1.25s after input, P95 ≤20 ms and max ≤50 ms (0.1 ms tolerance). Three pan rounds require ≥50 camera changes/s, Activity content ≤200 ms, Activity/Workbench ready ≤500 ms and draft retention. Record browser, fixture and timestamps.
- On first entry and return, zoom both ways with 12 wheel ticks 32 ms apart. Also click both zoom buttons on return. Require ≥8 trusted wheel events and ≥8 scale changes per burst, or one trusted click. Each gesture must change scale monotonically by a factor ≥1.15. Check visible widget width within 1 CSS pixel and final percentage within 200 ms of last input. Limit first and last response and gaps between changes to 66.8 ms. Measure from event timestamps through the animation callback after each scale change to include rendering work. This approximates presentation.
- `test:workbench-webkit-pressure` / `test:workbench-chromium-pressure` use 12s macOS drags across 23 overlapping windows and 5,200 rows. Full Chromium runs headless to isolate CDP drags from desktop mouse input. WebKit uses a visible window and sends pairs of moves paced by display frames. Require at least 1,200 trusted moves per WebKit drag. Score first/final displacement and first accessible paint on initial/repeat Activity visits including More/plugins. Check Web Services address and Center search focus each time. Same frame budgets, workspace ready ≤2.5s. Require one input session, continuous capture and left-button motion through release. Record interrupted buttons/coordinates. Keep unscorable raw input in `incompleteSample` and fail. WebKit cannot certify Safari.
- `test:workbench-flower-pan` / `test:workbench-webkit-flower-pan` use two widgets, simulated local model, 145 paragraphs and 20 ms deltas. Score idle, running, three 12s streaming drags and mid-drag completion. Require visible updates, capture, exact paragraphs and original draft. `scripts/checkWorkbenchFrames.mjs --chromium-flower-markdown` / `--webkit-flower-markdown` adds growing tables and split links under identical budgets and source/render checks. Require valid timestamps and all phases.
- `redeven:internal/envapp/ui_src/src/ui/workbench/surface/RedevenWorkbenchSurface.composition.browser.test.tsx` - 35%/100% colors, themes, locales and accessibility.
- `redeven:internal/envapp/ui_src/src/ui/workbench/workbenchInitialCanvas.test.ts` - Tests.
