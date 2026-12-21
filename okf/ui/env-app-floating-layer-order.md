---
type: UI Contract
title: Env App floating layer order
tags: [ui, floating-windows, flower, plugins, dialogs, focus]
lifecycle: contract
reviewed_at: "2026-11-23"
---
# Summary

Env App reserves global bands for windows, Redi, plugins, modals and commands. Interaction reorders only its band. Floe resists drag overflow, keeps headers reachable and returns windows inside safe bounds on both release and interruption, preserving preferred size.

# Contract

## Drag-region synchronization
Desktop projects iframe-relative native drag regions and stops frames on settlement. Floe owns pointers and geometry.

## Global bands
Windows use 1000–1099, expanded Redi 2000, its previews 2100–2199, plugin Panel 3000, plugin menu 3100, modals 4000 and command palette 5000. Scope menus, tooltips and recovery locally.

## Dialog placement
Mobile plugin/tools navigation lives in Shell content. Backdrops dismiss Dialog without activating Activity. Titlebar controls stay no-drag.

## Visible viewport boundaries
Floe owns viewport, safe areas, Safari fixed-origin conversion and projected bounds. Avoid fixed positions, uncapped heights and transform overrides.

Maximized drag restores preferred size at grab point. Preserve controls, double-click and body. Redeven supplies insets and saves settled geometry.

## Movable window order
Shell assigns bounded MRU order per band. Keep IDs until last owner unregisters. Minimized Debug Console launches from base band.

## Redi dismissal
Floe detects outside pointers in the host document. Shared frames report trusted ReDevPlugin activation, focus and actions from visible author previews, pinned pages, Workbench and plugin windows. Outside activation collapses the island without losing the first click, draft or destination focus. Owned layers, wheel, selection and hidden, inert or retired frames cannot dismiss it.

Floe keeps eight handles outside rounded clipping except when compact or maximized.

# Boundaries

Use existing bands for cross-surface stacking and Activity/Workbench dialogs or update this contract and hit tests. No escape values, dismissal patches, per-dialog branches or component-specific global counters.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/widgets/PersistentFloatingWindow.browser.test.tsx`
