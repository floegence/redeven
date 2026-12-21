---
type: Frontend Contract
title: Env App upstream web dependencies
tags: [architecture, dependencies, protocol, ui]
quality_exception: Published web dependency and terminal package boundary covering version pins, shell ownership, and renderer-free loading.
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Pin Floe Boot/Core/Protocol v0.110.1, FloeBrowser v0.1.28, Floeterm terminal-web v0.33.0 and Flowersec Core v8.3.6 (shared by Boot and Protocol). Floeterm supplies Presentation/session exports. Floe owns capture, header visibility, fixed accessory and top-anchored companion. Redeven supplies island content and disclosure.

# Contract

Floe Tabs owns selection, focus, keys and motion. Use `pill` without extra indicator or host colors. Retain panels/layout locally. Provide localized file errors with full path on a new line. Floe wraps, selects and scrolls notices. Select fits content within trigger/viewport. SegmentedControl owns motion, reversible selection, still contrast and one native/painted label slot. Set local breakpoints. Leave decorative ink intact. Use Floe monitoring with per-view [recovery](../ui/page-loading-continuity.md#asset-recovery).

## Mechanism

Ship first-paint shell/island CSS statically. Chunk CodeSpace, Web Service and template CSS via Vite. Import header styles once. Cap gzip per document including Desktop dev at 500 KiB CSS and 608 KiB JavaScript. Report total. Defer heavy options. Group small dependencies by entry. Measure cold requests and gzip separately for access/workspace. Ready island notices, hover previews and conversations load no extra assets.

Floe captures context, selection, icons and PromptCard actions. Secondary pointer/Monaco Shadow DOM actions keep drafts and read model selection. Redeven authorizes screenshots, supplies semantic readers and declares staging header. Boot forwards allowed headers only.

Clamp Floe logical anchors to full projected layout independent of entry scale. Start-align model picker. Bind preferences, pins, click, hover and keys to upstream Activity/Dock refs, keyed sorting, overflow thresholds/interruption and placement motion. Avoid DOM inspection.

Keep Floe feedback geometry, [stable viewports](../ui/page-loading-continuity.md#asynchronous-layout), CSS and drag/resize shimmer without hiding output. Core batches bounded remote motion/composition. Annotation owns fixed coordinates, editing, zoom and PNG overlays. Product captures/submits drafts. Update CodeEditor options via init, preserving model. Set definite height and permission-based read-only. See [citations](../ui/flower-citations.md#inline-code-references).

# Boundaries

Pin Solid >=1.9.17 in both locks. Override Seroval >=1.6.11 and Zod >=4.6.7 within 4. Tailwind Node/Vite 4.3.3 uses current loader hook. ESLint 10 keeps explicit v9 recommendations and compatible Solid lint. Use ESM extensions in Desktop tests. Allow only reviewed Electron/esbuild pnpm hooks.

FloeBrowser protocol 26 bundles host/viewer/media collector, integrity manifest and verified licenses. Match @rrweb/utils, rrdom, rrweb and rrweb-snapshot to recorder/replay/types 2.1.7. Reject 2.2.0 for dynamic-frame input/projection failure.

Redeven owns presets, permissions, credentials, paths and placement. Keep Floe tokens, browser DOM/media, Flowersec framing/recovery/RPC and Floeterm session, parsing, input, history, arbitration, geometry, Presentation, cursor, graphics and rendering upstream. Retain LGPL guards.

# Evidence

- `redeven:internal/envapp/ui_src/package.json` - Source.
- `redeven:internal/envapp/ui_src/scripts/computerBrowserSource.node-test.mjs` - Tests.
