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
Desktop projects iframe-relative native drag regions. Settled snapshots stop scheduling frames. Upstream owns native pointers and geometry.

## Global bands
Reserve 1000–1099 for windows, 2000 expanded Flower, 2100–2199 its previews, 3000 plugin Panel, 3100 plugin menu, 4000 modals and 5000 command palette. Keep menus, tooltips and recovery in their surface band.

## Dialog placement
Mobile plugin/tools navigation lives in Shell content. Backdrops dismiss Dialog without activating Activity. Titlebar controls stay no-drag.

## Visible viewport boundaries
Floe owns visible viewport, safe areas, Safari fixed-origin conversion and projected-surface intersection. Avoid fixed positions, uncapped viewport heights and overriding transforms. Retain preferred size under temporary constraints.

Maximized header drag restores preferred size at grab point mid-gesture. Preserve controls, double-click and mounted body. Redeven supplies insets and saves settled geometry only.

## Movable window order
A Shell provider assigns bounded MRU order per band, retaining stable IDs until the last owner unregisters. Minimized Debug Console is a base-band launcher.

## Flower dismissal
Floe detects outside pointers in the host document. For author previews, pinned pages, Workbench and plugin windows, the shared frame reports trusted ReDevPlugin activation, focus and action from the visible surface. Outside activation collapses the island, preserving first click and draft without refocusing the composer. Owned layers, wheel, selection and hidden, inert or retired frames cannot dismiss it.

Floe places eight reachable handles outside rounded clipping on outer geometry. Hide them on compact and maximized windows.

# Boundaries

For cross-surface stacking and Activity/Workbench dialogs, use existing bands or update this contract and browser hit tests. Forbid escape values, document dismissal patches, per-Dialog branches and component-specific global counters.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/widgets/PersistentFloatingWindow.browser.test.tsx` - Tests.
