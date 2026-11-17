---
type: Frontend Contract
title: Env App upstream web dependencies
tags: [architecture, dependencies, protocol, ui]
quality_exception: Published web dependency and terminal package boundary covering version pins, shell ownership, and renderer-free loading.
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Env App adapts published Floe UI/runtime/protocol, FloeBrowser projection, Floeterm terminal-web and Flowersec helpers. Pins: Floe Boot/Core/Protocol v0.101.43, FloeBrowser v0.1.28, Floeterm terminal-web v0.20.0, Flowersec Core v5.12.0. Floeterm supplies Presentation/session exports.

# Contract

Floe Select sizes option popups to their content, bounded by the trigger width and viewport. Floe SegmentedControl owns the moving selected face, perceptible travel, production-safe CSS time units, interrupted reversal, stationary contrasting ink and one shared native/painted label slot for compact icon-only presentation. Host container queries own the breakpoint; products do not target decorative ink internals. [Asset recovery](../ui/page-loading-continuity.md#asset-recovery) uses Floe monitoring and per-view isolation.

## Mechanism

CodeSpace, Web Service and service-template catalog modules own their styles.
Vite loads feature styles with their lazy page chunks. Resource presentation
components import their shared header stylesheet; the root stylesheet does not
duplicate these imports. Every document retains the enforced 122 KiB gzip
initial CSS budget, including Desktop development builds.

Floe owns strict target-based context-source capture, retained reading selection, compact contributed menu icons and composable PromptCard toolbar actions. Secondary-pointer menus, including Monaco Shadow DOM actions, preserve prompt drafts. Monaco reads its model selection before contributing contextual actions. Redeven supplies semantic readers and screenshot authorization. Boot forwards the declared response-header allowlist; Redeven declares its attachment staging capability header without changing protocol validation.

Floe owns logical-edge anchored-panel alignment and surface clamping. Dropdown collision checks use the full layout size projected through the containing surface, independent of the menu's entry scale; viewport and scaled Workbench menus stay bounded through motion. Flower opts into start alignment for a stable model picker.

Activity items and Workbench Dock actions expose their mounted button reference through Floe. Floe also owns keyed bar identity, pointer/keyboard sorting, interruptible placement motion and the Dock customization catalog/overflow contract, including thresholded overflow-to-canvas gestures with interruption reasons; Redeven owns localized pin policy and persisted layout preferences. Redeven binds plugin hover/keyboard preview to that public lifecycle and owns click navigation; it never discovers triggers through Dock DOM internals.

Floe owns loading icons, intrinsic localized label space, persistent feedback and resolved inline-media viewports; see [layout stability](../ui/page-loading-continuity.md#asynchronous-layout).

Floe owns progress-shimmer paint scheduling during drag and resize. Hosts consume
its published CSS and shared interaction marker; they do not copy its animation
implementation or suppress model output to keep input responsive.

Core supplies Host Applications' remote pointer/input controllers with render-independent bounded motion and explicit local text composition.

The published image-annotation entry owns immutable image coordinates, keyboard/region editing, zoom/pan and identical PNG overlays. Redeven owns preview capture, draft identity and comment submission.

Core CodeEditor observes option changes across asynchronous initialization without replacing the editor or model. Redeven supplies a definite host height and explicit permission-derived read-only admission for embedded lifecycle scripts.

[Flower citations](../ui/flower-citations.md#inline-code-references) owns citation presentation and browser acceptance.

# Boundaries

Retain Solid >=1.9.17 and matching npm/pnpm locks/overrides for Seroval >=1.6.11, Zod >=4.6.7 within major 4. Solid alone does not prove transitive fixes. Tailwind Node/Vite 4.3.3 uses the current loader hook. ESLint 10 retains explicit ESLint 9 recommended policy with compatible Solid lint; Desktop tests use ESM extensions. Reviewed Electron/esbuild lifecycle allowlists match pnpm; deny other hooks.

FloeBrowser 0.1.28 bundles host/viewer/media collector at projection protocol 26; retain integrity manifest and verified licenses. Pin @rrweb/utils, rrdom, rrweb and rrweb-snapshot 2.1.7 alongside recorder/replay/types. 2.2.0 fails dynamic-frame input/projection and cannot replace that closed helper graph.

Redeven owns shell presets, permissions, credentials, path authority and placement. Upstream owns Floe tokens, browser DOM/media, Flowersec framing/recovery/RPC and Floeterm parsing/input/history/arbitration/geometry/Presentation/cursor/graphics/rendering. These reviewed coordinates do not waive other LGPL guards.

# Evidence

- `redeven:internal/envapp/ui_src/package.json` - Source.
- `redeven:internal/envapp/ui_src/scripts/computerBrowserSource.node-test.mjs` - Tests.
