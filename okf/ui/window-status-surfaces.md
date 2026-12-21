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
Mount Environment recovery outside Workbench transforms.

## Visual and accessibility behavior
Use published `window-status.css` slots and `window-status` art. Center access on opaque backdrop with one glyph above Environment identity and heading. Announce checking/resuming. Keep Reload during resume. Offer Retry when blocked. Show failures once by actions. Provide labeled password field and unlock action, adding factor instructions/countdown when applicable.

[Web Service browser](../desktop/web-service-browser-window.md) pairs slots, refresh and shimmer with route art. Only here widen Runtime terminal mark cells and lighten bottom edge. Hide transport addresses.

Exclude movable canvas components.

# Boundaries

Keep recovery, standalone documents and access gates opaque. Draggable surfaces use separate material. Appearance grants no authority.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/reconnect/ConnectionRecoveryView.tsx`
- `redeven:internal/envapp/ui_src/src/ui/EnvironmentAccessGate.browser.test.tsx`
