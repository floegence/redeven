---
type: Frontend Contract
title: Env App terminal and surface composition
tags: [architecture, env-app, terminal, ui]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Env App combines Floeterm PTYs with Floe shell, focus, selection and KeepAlive. Preview files on main surface by default. Session selection focuses its sole owner anywhere or shows unowned sessions alone. Compact tabs keep split tree and sessions mounted.

# Contract

Keep chunked history atomic at canonical dimensions. Use Floe CSS for compound controls.

## Terminal palettes

Floeterm owns presets/rendering. `.terminal-theme.json` v1 allows only `kind: terminal`, name, light/dark mode and 22 hex roles. System follows shell. Set Activity, Workbench and container palettes separately. Isolate previews. Save ID with library. Accept legacy strings. Keep ID on edit, create on import.

`redeven theme terminal list/schema/export/validate/import` manages files apart from preferences and sessions. Design with Redi uses [scoped import](../desktop/desktop-shell-theme-state.md) with terminal checks/storage. Stage drafts in Settings. Install deliveries from preview.

The [floating terminal](../ui/flower-terminal-activity.md#shared-shell-controls) shares a PTY without a slot. Only its focused human controller sets geometry. Check IME, immediate and queued input and ordered resize ACK before handback. Never reactivate earlier controllers.

## Placement

Split creates an editable Runtime view. [Groups](../ui/terminal-session-groups.md) own limits, templates, launch and close. Floe SplitWorkspace docks, swaps, balances and accessibly resizes 2–32 slots. Fit in order retaining selection, vacancies and unavailable sessions. Disable single-slot adjustment. Truncate names only. Separate menu and thumbnail targets.

Allow one [Ask Redi](../ui/flower-terminal-activity.md#shared-shell-controls) leaf per occupied shell. Both ends match `redi:<source>` and `redi_for` within view. Exclude chat IDs from ownership, transport and tab selection. Restore occupancy after docking. Remove chat with source. Identical save echoes retain tree identity during drags.

Floe enforces nested minima in local CSS px. Allow shells 240×140 or enough for measured cells/chrome, Redi 280×180, vacancies 180×120. Clamp grids to Floeterm limits even solo. Keep attachment errors through activation.

Split clicked leaf by source group and verified local cwd or startup directory. Never infer cwd from membership. Recheck IDs after creation. Split vacancies four ways via button/menu, retaining selection. Accept same-view sessions. Alt+Shift+Left/Right cycles without overlay/maximize. Use pane colors/sidebar tokens. Support hover, keys and touch. Press focuses direction, click launches. Fence Environment/view changes.

## Projection

Activity lists all Environment views. Restore widget views, selection and preferences by ID. Keep home pending vacancy notice. Require unanimous unique legacy ownership. Keep mixed sessions in Activity on widget removal. Search exact IDs. Use local size for compact tabs regardless of zoom.

Align drawer button to toolbar padding. Hide idle feedback. Show errors after title without shifting controls.

Restore views/selection per Project ID. Scope search, sessions and placement likewise. Cancel pending work on switch. Preview splits inline or as tabs without unmount. Confirm before replacement or remove and report failure. Focus only with panel input ownership. Send membership immediately, coalesce divider changes.

Atomically verify transfer endpoints, revisions and expected owner absence. Menu moves to standalone. Drop fills vacancies, splits edges or sends displaced center to sidebar. Leave source vacant. Confirm populated close against live count/membership. Keep visible until ACK. `test:terminal-widget-views` covers two built windows.

Require shell-confirmed access. On reconnect retain drafts, fence replies and reload catalog before edits. Require reload/discard on conflicts or uncertain saves. Once hydrated, import unowned v1 splits once with vacancies for missing sessions. Clear local record on ACK. Never prune from partial lists.

At startup reconcile against Runtime registry under catalog lock. Release expired slots in one revision keeping view, home and geometry. Activity fills or splits for resolved widget owner. Keep session in sidebar if target moved. Allow vacancy creation/drop/removal. Failed close or excessive drop keeps selection/layout even empty. Apply palette on PTY attachment/controller transfer.

# Boundaries

Redeven owns placement, permission, local paths and copy. Leave terminal mechanics, shell tokens, layers, focus and recovery upstream. Qualify packaged Desktop separately.

# Evidence

- `test:terminal-view-list` covers WebKit/Chromium row geometry, touch targets and selection.
- redeven:internal/envapp/ui_src/src/ui/widgets/terminalWorkspace.ts
- redeven:internal/envapp/ui_src/src/ui/services/terminalViewCatalog.ts
- redeven:internal/envapp/ui_src/scripts/checkProjectWorkspace.mjs checks Project splits and restoration.
- redeven:internal/envapp/ui_src/scripts/checkTerminalWorkspace.mjs checks real PTYs across reload.
