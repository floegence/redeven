---
type: Frontend Contract
title: Env App upstream web dependencies
tags: [architecture, dependencies, protocol, ui]
quality_exception: Published web dependency and terminal package boundary covering version pins, shell ownership, and renderer-free loading.
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

Env App uses Floe Boot/Core/Protocol v0.108.0, FloeBrowser v0.1.28, Floeterm terminal-web v0.28.2 and Flowersec Core v8.3.1. Boot and Protocol share the same published Flowersec instance. Floeterm supplies Presentation/session exports. Floe owns canvas pointer capture, visible shell header state, the fixed-height header accessory and the companion's top-anchored geometry. Redeven owns the island's contents and disclosure states.

# Contract

Floe Tabs owns selection, focus, keyboard navigation and motion. Request the `pill` indicator for animated full-face selection; do not paint a second indicator or override selection colors in host CSS. Redeven owns panel retention and layout.

File-open errors pass the localized reason and full path to Floe notifications on separate lines. Floe owns wrapping, selection, and scrolling within the notification.

Published Floe Select sizes by content within trigger/viewport bounds. SegmentedControl owns motion, reversible selected face, stationary contrast and one native/painted label slot; host supplies local breakpoint. Do not target decorative ink. [Asset recovery](../ui/page-loading-continuity.md#asset-recovery) uses Floe monitoring and per-view isolation.

## Mechanism

Ship the styles needed for first paint and immediate shell interaction, including the header island, in the document's static graph. CodeSpace, Web Service and templates load feature CSS with their Vite chunks. Shared headers import their own sheet; no duplicate root import. Each document, including Desktop dev, allows up to 500 KiB of gzip CSS independently of the 608 KiB JavaScript limit. Report the combined size; optional heavyweight modules stay outside the initial graph.

Group small static dependencies by the entries that use them, keeping the access page separate from the workspace. Evaluate cold request count alongside gzip bytes for both documents. Once the island is ready, notifications, hover previews and the conversation list need no additional scripts or styles.

Floe owns exact-source context capture, selection, menu icons and PromptCard actions. Secondary pointer/Monaco Shadow DOM actions retain drafts and read model selection. Redeven owns semantic readers/screenshot authorization and declares upload staging response header; boot forwards allowed headers without relaxing protocol.

Floe owns anchored logical edges and clamping based on full projected layout, not entry scale. Flower model picker aligns start. Public Activity/Dock button refs, keyed sorting, overflow-to-canvas thresholds/interruption and placement motion are upstream; Redeven owns pins/preferences and binds click/hover/keyboard without DOM inspection.

Floe owns feedback geometry, loading/media viewports ([stability](../ui/page-loading-continuity.md#asynchronous-layout)) and shimmer scheduling during drag/resize. Use released CSS/interaction marker without suppressing output. Core remote input batches bounded motion/text composition. Published image annotation owns immutable coordinates/edit/zoom and identical PNG overlays; product captures and submits drafts. Core CodeEditor updates options across init without replacing model; host supplies definite height and live permission-derived read-only. [Citations](../ui/flower-citations.md#inline-code-references) owns presentation/acceptance.

# Boundaries

Retain Solid >=1.9.17 and matching npm/pnpm locks/overrides for Seroval >=1.6.11, Zod >=4.6.7 within major 4. Solid alone does not prove transitive fixes. Tailwind Node/Vite 4.3.3 uses the current loader hook. ESLint 10 retains explicit ESLint 9 recommended policy with compatible Solid lint; Desktop tests use ESM extensions. Reviewed Electron/esbuild lifecycle allowlists match pnpm; deny other hooks.

FloeBrowser 0.1.28 bundles host/viewer/media collector at projection protocol 26; retain integrity manifest and verified licenses. Pin @rrweb/utils, rrdom, rrweb and rrweb-snapshot 2.1.7 alongside recorder/replay/types. 2.2.0 fails dynamic-frame input/projection and cannot replace that closed helper graph.

Redeven owns shell presets, permissions, credentials, path authority and placement. Upstream owns Floe tokens, browser DOM/media, Flowersec framing/recovery/RPC and Floeterm parsing/input/history/arbitration/geometry/Presentation/cursor/graphics/rendering. These reviewed coordinates do not waive other LGPL guards.

# Evidence

- `redeven:internal/envapp/ui_src/package.json` - Source.
- `redeven:internal/envapp/ui_src/scripts/computerBrowserSource.node-test.mjs` - Tests.
