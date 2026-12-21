---
type: Frontend Contract
title: Env App terminal and surface composition
tags: [architecture, env-app, terminal, ui]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Env App adapts Floeterm PTY facts and Floe shell, focus, selection and KeepAlive. File preview defaults to main surface. A session owns <=one view. Selecting it activates/focuses that view, even from standalone/another view; unowned sessions appear alone.

# Contract

Chunked history remains an atomic canonical-dimension snapshot; compound controls use Floe CSS.

## Terminal palettes
Floeterm owns presets and rendering. `.terminal-theme.json` v1 specifies only `kind: terminal`, name, mode (light/dark) and 22 hex roles. System follows shell. Apply explicit palettes independently in Activity, Workbench and containers. Preview isolated drafts. Save ID and library together. Read legacy strings. Preserve ID on edit and create on import.

`redeven theme terminal list/schema/export/validate/import` manages files independently of preferences and sessions. Design with Redi uses [scoped import](../desktop/desktop-shell-theme-state.md) with terminal validation/storage. Settings stages drafts. Install deliveries from preview.

The [floating terminal in Redi](../ui/flower-terminal-activity.md#shared-shell-controls) follows the same PTY and has no workspace placement of its own. The focused human controller alone supplies its geometry. A handback checks pending IME composition, immediate keys, queued interactions and the ordered resize acknowledgement without reactivating a former controller.

## Placement

Split creates a Runtime view, then edits update it. [Groups](../ui/terminal-session-groups.md) own limits, templates, launch and close. Floe SplitWorkspace docks, swaps, balances 2–32 slots and resizes accessibly. Preserve order, selection, vacancies and unavailable sessions when fitting members. Disable single-slot adjustment. Truncate only names. Separate menu and thumbnail targets.

An [Ask Redi](../ui/flower-terminal-activity.md#shared-shell-controls) pane is a leaf in this same tree. A layout may contain one `redi:<source>` per occupied shell. Its `redi_for` must match that shell in the same view. Validate this on both sides, restore occupancy metadata after docking and exclude it from session ownership and transport. Removing or transferring the source retires its chat leaf. Keep the layout object stable on identical save echoes so ongoing pointer resizes can commit. Compact tabs select a chat without sending its pane ID to a session.

Split at the clicked leaf. Use its source shell's group and verified local cwd or group startup directory. Never infer cwd from membership. Recheck both leaf and source after creation. Vacancies split four ways via upper-right button or menu. Both accept same-view sessions. Keep the vacancy selected. Alt+Shift+Left/Right cycles without overlay/maximize. Mobile tabs retain desktop trees. Use pane colors and sidebar shell tokens. Support hover, keys and touch. Primary mouse press keeps focus on the submenu direction until click. Press alone must not launch a shell. Fence on Environment/view changes.

## Projection

Activity shows all Environment views. Widgets restore views, selection and preferences by ID. Assign legacy views only on unanimous unique occupied-pane resolution. Retain shared/mixed sessions in Activity after widget removal. Search exact IDs. Local dimensions set compact tabs independently of zoom.

When navigation uses a drawer, its button starts at the toolbar padding. Keep idle feedback out of the layout. Show errors after the session title so the drawer and action buttons stay in place.

Each Project registers one terminal destination keyed by its ID and backed by its sessions. Restore its views and active selection by this identity. Limit search and placement to the current Project. Retire pending work on Project change.

Preview a Project split immediately in its requested position or as a compact tab. Keep the original terminal mounted. Only the confirmed Runtime session may occupy the new pane. On failure remove the preview and surface the error. Focus the new terminal if the panel still owns keyboard input. Send membership changes immediately and coalesce divider movement.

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
