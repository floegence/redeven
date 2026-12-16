---
type: Frontend Contract
title: Env App upstream web dependencies
tags: [architecture, dependencies, protocol, ui]
quality_exception: Published web dependency and terminal package boundary covering version pins, shell ownership, and renderer-free loading.
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Env App pins Floe Boot/Core/Protocol v0.109.0, FloeBrowser v0.1.28, Floeterm terminal-web v0.28.2 and Flowersec Core v8.3.6. Boot and Protocol share Flowersec. Floeterm supplies Presentation/session exports. Floe owns canvas capture, header visibility, fixed accessory and top-anchored companion. Redeven supplies island content and disclosure.

# Contract

Floe Tabs owns selection, focus, keys and motion. Use `pill` without duplicate indicator or host color overrides. Retain panels and layout locally. Send localized file errors with full path on a new line. Floe wraps, selects and scrolls notifications. Select fits content within trigger/viewport bounds. SegmentedControl owns motion, reversible selection, stationary contrast and one native/painted label slot. Set breakpoints locally and leave decorative ink alone. Use Floe monitoring with per-view [recovery](../ui/page-loading-continuity.md#asset-recovery).

## Mechanism

Ship first-paint and immediate shell CSS including island statically. Load CodeSpace, Web Service and template CSS with Vite chunks. Headers import styles once. Per document including Desktop dev, cap gzip CSS at 500 KiB and JavaScript at 608 KiB. Report total. Defer optional heavy modules.

Group small dependencies by entry. Separate access from workspace. Track cold requests alongside gzip bytes for both. Ready island notifications, hover previews and conversations require no extra assets.

Floe captures exact context, selection, menu icons and PromptCard actions. Secondary pointer/Monaco Shadow DOM actions retain drafts and read model selection. Redeven authorizes screenshots, supplies semantic readers and declares upload staging header. Boot forwards allowed headers only.

Use Floe logical anchors clamped on full projected layout independent of entry scale. Align model picker to start. Upstream supplies Activity/Dock refs, keyed sorting, overflow thresholds/interruption and placement motion. Bind preferences, pins, click, hover and keys without DOM inspection.

Use Floe feedback geometry, [stable viewports](../ui/page-loading-continuity.md#asynchronous-layout), CSS and drag/resize shimmer marker without suppressing output. Core batches bounded remote motion/composition. Annotation owns fixed coordinates, editing, zoom and matching PNG overlays. Product captures/submits drafts. CodeEditor updates options through init preserving model. Set definite height and live permission-derived read-only. See [citation acceptance](../ui/flower-citations.md#inline-code-references).

# Boundaries

Pin Solid >=1.9.17 with npm/pnpm locks and overrides for Seroval >=1.6.11 and Zod >=4.6.7 within 4. Tailwind Node/Vite 4.3.3 uses current loader hook. ESLint 10 keeps explicit v9 recommended rules and compatible Solid lint. Use ESM extensions in Desktop tests. Match pnpm lifecycle allowlists to reviewed Electron/esbuild hooks only.

FloeBrowser bundles host/viewer/media collector at protocol 26 with integrity manifest and verified licenses. Match @rrweb/utils, rrdom, rrweb and rrweb-snapshot to recorder/replay/types 2.1.7. Reject 2.2.0 due to dynamic-frame input/projection failure.

Redeven owns presets, permissions, credentials, paths and placement. Leave Floe tokens, browser DOM/media, Flowersec framing/recovery/RPC and Floeterm session, parsing, input, history, arbitration, geometry, Presentation, cursor, graphics and rendering upstream. Keep LGPL guards.

# Evidence

- `redeven:internal/envapp/ui_src/package.json` - Source.
- `redeven:internal/envapp/ui_src/scripts/computerBrowserSource.node-test.mjs` - Tests.
