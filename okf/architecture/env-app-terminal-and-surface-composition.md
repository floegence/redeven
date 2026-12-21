---
type: Frontend Contract
title: Env App terminal and surface composition
tags: [architecture, env-app, terminal, ui]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Env App integrates Floeterm PTYs with Floe shell, focus, selection and KeepAlive. Preview files on the main surface by default. Selecting a session focuses its sole owning view from anywhere, or shows it alone if unowned. Compact tabs retain the split tree and mounted sessions.

# Contract

Chunked history remains an atomic canonical-dimension snapshot; compound controls use Floe CSS.

## Terminal palettes
Floeterm owns presets and rendering. `.terminal-theme.json` v1 specifies only `kind: terminal`, name, mode (light/dark) and 22 hex roles. System follows shell. Apply explicit palettes independently in Activity, Workbench and containers. Preview isolated drafts. Save ID and library together. Read legacy strings. Preserve ID on edit and create on import.

`redeven theme terminal list/schema/export/validate/import` manages files independently of preferences and sessions. Design with Redi uses [scoped import](../desktop/desktop-shell-theme-state.md) with terminal validation/storage. Settings stages drafts. Install deliveries from preview.

The [floating terminal in Redi](../ui/flower-terminal-activity.md#shared-shell-controls) shares the PTY without occupying a slot. Only its focused human controller sets geometry. Before handback check IME, immediate and queued input and ordered resize ACK. Never reactivate an earlier controller.

## Placement

Split creates a Runtime view, then edits update it. [Groups](../ui/terminal-session-groups.md) own limits, templates, launch and close. Floe SplitWorkspace docks, swaps, balances 2–32 slots and resizes accessibly. Preserve order, selection, vacancies and unavailable sessions when fitting members. Disable single-slot adjustment. Truncate only names. Separate menu and thumbnail targets.

Allow one [Ask Redi](../ui/flower-terminal-activity.md#shared-shell-controls) leaf per occupied shell. Both ends validate matching `redi:<source>` and `redi_for` in the same view. Exclude chat IDs from ownership and transport, including tab selection. Restore occupancy after docking. Remove chat when its source leaves. Identical save echoes retain tree identity for ongoing drags.

Floe enforces nested minima in local CSS pixels. Shells need 240×140 or enough for measured cells and chrome, Redi 280×180, vacancies 180×120. Clamp live grids to Floeterm limits even in solo panes. Preserve attachment errors during activation.

Split the clicked leaf using its source group and verified local cwd or group startup directory. Never infer cwd from membership. Recheck both IDs after creation. Split vacancies four ways by button or menu, keeping selection. Both accept same-view sessions. Alt+Shift+Left/Right cycles without overlay or maximize. Use pane colors and sidebar tokens. Support hover, keys and touch. Press focuses a direction, click launches. Fence Environment and view changes.

## Projection

Activity shows all Environment views. Widgets restore views, selection and preferences by ID. Keep the selected home while a transfer awaits vacancy notification. Resolve legacy views only by unanimous unique ownership. Keep mixed sessions in Activity after widget removal. Search exact IDs. Local dimensions set compact tabs independently of zoom.

Align the drawer button with toolbar padding. Hide idle feedback. Show errors after the title without shifting controls.

Key each Project terminal by Project ID. Restore its views and selection. Scope search, sessions and placement accordingly. Cancel pending work on switch.

Preview Project splits in place or as tabs without unmounting the original. Replace previews only with confirmed sessions or remove and report failure. Focus only while the panel owns input. Send membership immediately and coalesce divider changes.

Atomically verify transfer endpoints, revisions and expected owner absence. Menu moves to standalone. Drop fills vacancies, splits edges or moves displaced center to sidebar. Leave source vacant. Confirm populated close against current count/membership and keep visible until ACK. `test:terminal-widget-views` covers two built windows.

Require shell-confirmed access. On reconnect keep drafts, fence old replies and reload catalog before edits. Require reload/discard after conflicts or uncertain saves. Import unowned v1 splits once after hydration, substituting vacancies for missing sessions. Clear local record on ACK. Never prune geometry from partial lists.

At startup reconcile occupancy under catalog lock against Runtime registry. Release expired slots in one revision retaining view, home and geometry. Activity fills vacancies or splits for resolved widget owner. If target moved leave session in sidebar. Allow vacancy creation, drop and removal. Failed close or excessive drop preserves selection/layout even when empty. Apply palette to live PTYs on attachment/controller transfer.

# Boundaries

Redeven owns placement, permission, local-path capability and copy. Leave terminal mechanics and shell tokens, layers, focus and recovery upstream. Qualify packaged Desktop separately.

# Evidence

- `test:terminal-view-list`: WebKit and Chromium row geometry, hit targets and selection, including touch-sized controls.
- redeven:internal/envapp/ui_src/src/ui/widgets/terminalWorkspace.ts
- redeven:internal/envapp/ui_src/src/ui/services/terminalViewCatalog.ts
- redeven:internal/envapp/ui_src/scripts/checkProjectWorkspace.mjs verifies four split directions, keyboard input, group directory, compact tabs and restoration across Projects.
- redeven:internal/envapp/ui_src/scripts/checkTerminalWorkspace.mjs: real PTYs, retained nodes, cross-browser views/mobile/reload.
