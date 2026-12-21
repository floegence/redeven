---
type: UI Contract
title: Files context menus
tags: [ui, files, menus, mobile, workbench]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Floe owns file-menu placement, scrolling, gestures and dismissal. Redeven supplies bounds, actions and locales. Keep menus 8 CSS px inside the Files/surface/viewport intersection. Close on invalid bounds. Respect global layers and apply Workbench transforms once.

# Contract

## Layout ownership
Tree and content share `BrowserWorkspaceShell`. Measure on resize and before triggers.

## Input and navigation
Open near desktop pointer. Long-press release cannot navigate or act. Resize/rotation dismisses. Reposition on next trigger.

# Boundaries

## Diff inspection
Shell routes View Diff to the repository, workspace section and exact old/new paths captured on activation, independent of later Files navigation.

Use nonmodal Activity windows, persisted Workbench widgets or mobile modal. Unavailable targets retain empty/error state and explicit refresh.

## Mutation results
After creation close the name dialog. Insert and reveal new or copied entries in loaded parents without refresh.

## Menu ownership
Keep target snapshots, multi-selection, permissions, operations and confirmation owners. [Workbench surface lifecycle](workbench-composition.md#surface-lifetime) governs the projected host and local interaction.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/widgets/RemoteFileBrowser.e2e.test.tsx`
