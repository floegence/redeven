---
type: UI Contract
title: Env App floating layer order
tags: [ui, floating-windows, flower, plugins, dialogs, focus]
lifecycle: contract
reviewed_at: "2026-11-23"
---
# Summary

Env App assigns global bands for windows, Flower, plugins, modals and commands; interaction reorders only its band. Upstream elastic dragging resists boundary overflow, retains a reachable header and returns the window inside safe bounds on release/interruption.

# Contract

## Drag-region synchronization
Desktop projects iframe-relative native drag regions. A settled snapshot must not schedule another frame by rebuilding itself; native pointer/geometry ownership remains upstream.

## Global bands
Ordinary windows use 1000–1099; expanded Flower 2000; its context previews 2100–2199; plugin Panel 3000 and plugin context menu 3100; product modals 4000; command palette 5000. Local menus, tooltips and recovery UI stay within their surface's global band.

## Dialog placement
Mobile plugin/tools navigation belongs to Shell content, not a global Launcher. Backdrop clicks close only the Dialog without reaching Activity beneath it; titlebar controls remain no-drag.

## Visible viewport boundaries
Published Floe owns visible viewport/safe areas, Safari fixed-origin conversion and projected-surface intersection. Do not bypass it with fixed positions, uncapped viewport heights or transforms. Temporary constraints preserve preferred size.

Dragging a maximized header restores preferred size at the grab point and continues the gesture; controls, double-click and mounted body remain independent. Redeven supplies safe-area insets and persists only settled geometry.

## Movable window order
A Shell-lifetime provider registers stable IDs, retains multiply registered IDs until all owners unregister, and assigns bounded MRU order within each window band. Minimized Debug Console is a base-band launcher, not an open window.

## Flower dismissal
Expanded Flower sits above ordinary windows; owned previews sit above Flower and below plugin Panels. Floe handles outside pointer input in the host document. For author previews, pinned pages, Workbench and plugin windows, the shared plugin frame reports trusted ReDevPlugin activation, focus and action from the current visible surface to the shell. Outside activation collapses the island without consuming the first click, restoring composer focus or losing the draft. Owned layers stay open. Wheel, selection and events from hidden, inert or retired frames cannot dismiss it.

Published Floe keeps resize handles on the outer geometry surface, outside rounded content clipping. All eight handles remain pointer-reachable; compact and maximized windows expose none.

# Boundaries

This contract governs cross-surface Env App stacking and the Activity-versus-Workbench Dialog boundary. New global UI must select an existing band or update this contract and its browser hit-testing evidence; arbitrary escape values, document-level dismissal patches, per-Dialog placement branches, and component-specific global counters are forbidden.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/widgets/PersistentFloatingWindow.browser.test.tsx` - Tests.
