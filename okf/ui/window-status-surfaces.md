---
type: UI Contract
title: Whole-window status surfaces
tags: [ui, desktop, accessibility, workbench]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Floe owns window layout, retry and artwork. Redeven projects access and connection state without Runtime credentials or drafts. Scope styles to first-party documents. Support reduced motion and forced colors for shimmer. Fit translations and diagnostics without horizontal scroll.

# Contract

## Placement and state ownership
Mount Environment recovery outside Workbench and its transforms.

## Visual and accessibility behavior
Use published `window-status.css` slots and `window-status` recovery artwork. Center access on an opaque backdrop with one glyph above Environment identity and heading. Announce checking/resuming there. Keep Reload during resume. Offer Retry when blocked. Show each failure once beside recovery actions. Provide one labeled password field and unlock action. Show factor instructions and retry countdown when applicable.

[Web Service browser](../desktop/web-service-browser-window.md) combines slots, refresh and shimmer with route artwork. Widen Runtime terminal mark cells and lighten bottom edge for browser only. Keep transport addresses private.

Exclude movable canvas components from whole-window fallback.

# Boundaries

Keep recovery, standalone documents and access gates opaque. Draggable surfaces use separate material. Appearance grants no authority or recovery ownership.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/reconnect/ConnectionRecoveryView.tsx`
- `redeven:internal/envapp/ui_src/src/ui/EnvironmentAccessGate.browser.test.tsx`
