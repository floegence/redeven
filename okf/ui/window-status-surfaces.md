---
type: UI Contract
title: Whole-window status surfaces
tags: [ui, desktop, accessibility, workbench]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Floe owns the shared window layout, retry controls and status artwork; Redeven maps access and connection state. The document never receives Runtime credentials or user draft contents. Status styling is never injected into third-party application documents. Published shimmer supports reduced motion and forced colors; long translated copy and technical details must remain readable without horizontal scrolling.

# Contract

## Placement and state ownership
Environment recovery mounts outside the Workbench canvas and its transformed widgets.

## Visual and accessibility behavior
Use the published `window-status.css` slots and the `window-status` artwork entry for connection recovery. The access gate uses the shared opaque backdrop and a compact card with Floe's padlock, environment identity and a single state heading. Checking and resuming announce progress through the heading. Reload stays available during resume and retry appears when resume is blocked. Show the relevant failure once alongside the recovery actions. The password step shows one labeled field and one unlock action. Factor instructions and the retry countdown appear only when applicable.

The [Web Service browser](../desktop/web-service-browser-window.md) composes these slots and the published refresh and shimmer assets with Redeven's product-specific route figure. The browser projects the Runtime's compact terminal mark into a wider cell aspect with a lighter bottom edge, without changing the CLI artwork or exposing transport addresses.

A whole-window layout must not become a shared fallback for components that can be moved onto a canvas.

# Boundaries

Whole-window recovery, standalone documents, and access gates stay opaque; draggable surfaces do not inherit this material. Appearance neither grants authority nor introduces another recovery owner.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/reconnect/ConnectionRecoveryView.tsx`
- `redeven:internal/envapp/ui_src/src/ui/EnvironmentAccessGate.browser.test.tsx`
