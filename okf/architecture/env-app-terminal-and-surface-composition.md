---
type: Frontend Contract
title: Env App terminal and surface composition
tags: [architecture, env-app, terminal, ui]
lifecycle: contract
reviewed_at: "2026-12-06"
---
# Summary

Env App adapts Floeterm PTY facts and Floe shell, focus, selection and KeepAlive. File preview defaults to main surface. A session owns <=one view. Selecting it activates/focuses that view, even from standalone/another view; unowned sessions appear alone.

# Contract

Chunked history remains an atomic canonical-dimension snapshot; compound controls use Floe CSS.

## Terminal palettes
Floeterm owns presets/rendering. `.terminal-theme.json` v1 has `kind: terminal`, name, light/dark mode and 22 hex roles, never fonts/session/shell styles. System follows shell; explicit palettes are independent across Activity, Workbench and containers. Preview an isolated draft. Save selected ID/library together; legacy strings remain readable. Edit keeps ID, import creates one.

`redeven theme terminal list/schema/export/validate/import` manages files. Client preferences and running sessions stay intact. Design with Flower uses [request-scoped import](../desktop/desktop-shell-theme-state.md) with terminal validation and storage. Settings opens imports as drafts. Delivered files support installation from preview.

## Placement

Split creates a Runtime view. Later edits update it. [Session groups](../ui/terminal-session-groups.md) owns limits, templates, launch and close. Floe SplitWorkspace owns docking, swapping, balanced 2–32-slot layouts and accessible resizing. Fit current membership while preserving order, selection, vacancies and unavailable sessions. Disable layout adjustment for one slot. Only names truncate. Thumbnails and menus have separate targets.

Splitting an occupied pane launches a session in its group at its verified local cwd or group startup directory. Vacant panes split four ways from the upper-right button or context menu. Both vacancies can accept sessions in the same view. The target stays selected. Group alone cannot determine cwd. Alt+Shift+Left/Right cycles panes without global overlay or maximize. Mobile tabs retain desktop trees. Use terminal pane colors and sidebar shell tokens. Support hover, keyboard and touch. Fence placement on environment/view change.

## Projection

Activity lists every view. Widgets restore their own views, selection and preferences by ID. Assign legacy views only when all occupied panes resolve uniquely to one widget. Mixed/shared sessions survive widget removal in Activity. Search uses exact IDs. Local dimensions control compact tabs independently of zoom.

Window transfer validates source, destination and revisions atomically, including expected *absence* of a prior owner. Menu moves to standalone; drop fills a vacancy, splits an edge or displaces a center occupant to the sidebar. Source retains a vacancy. Confirm populated window closure by current count/membership and leave visible until acknowledged. `test:terminal-widget-views` exercises two built windows.

Wait for shell-confirmed access before reading/editing. Reconnect retains drafts, fences old replies and reads current catalog before enabling edits. Conflicts and uncertain saves require explicit reload/discard. Import unowned v1 splits once after session hydration; convert missing sessions to vacancies and clear local record only after ACK. Never prune geometry from incomplete lists.

At startup Runtime checks occupancy against its registry under catalog lock, releases expired slots in one revision and publishes the original view, home and geometry. Activity launches into vacancies or splits with the resolved widget owner. A moved split target leaves the new session in the sidebar. Users can create, drop into or remove vacancies. Failed closes and over-limit drops preserve layout and selection, including empty views. Attachment and controller transfers apply the current palette to running PTYs.

# Boundaries

Redeven supplies placement/permission/local-path capability/copy, not parsing/echo/history/rendering or duplicate shell token/layer/focus/recovery. Browser/semantic carriers verify integration; packaged Desktop qualification remains separate.

# Evidence

- `test:terminal-view-list`: WebKit and Chromium row geometry, hit targets and selection, including touch-sized controls.
- redeven:internal/envapp/ui_src/src/ui/widgets/terminalWorkspace.ts
- redeven:internal/envapp/ui_src/src/ui/services/terminalViewCatalog.ts
- redeven:internal/envapp/ui_src/scripts/checkTerminalWorkspace.mjs: real PTYs, retained nodes, cross-browser views/mobile/reload.
