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

`redeven theme terminal list/schema/export/validate/import` operates on files, not client preferences. Design with Flower follows the [request-scoped client import](../desktop/desktop-shell-theme-state.md) using terminal validation and storage. Settings file imports still open a draft for review; a delivered file can also be installed from its preview. No CLI operation restarts a session.

## Placement

Split creates a Runtime view; subsequent placement edits update it. [Session groups](../ui/terminal-session-groups.md) owns catalog limits, templates, launch and close semantics. Floe SplitWorkspace owns docking, swapping, balanced 2–32-slot layouts and accessible resizing. Fit the latest membership, retaining order, selection, vacancies and unavailable sessions; disable layout adjustment for single slots. Only the view name truncates; thumbnail and menu remain independent targets.

Splitting an occupied pane launches a session in its group using its verified local cwd or the group's startup directory. A vacant pane offers all four directions from its upper-right button and context menu. Splitting adds a vacancy to the same view and keeps the targeted pane selected. Either vacancy can receive a session later. Group does not imply cwd. No global pane overlay or maximize mode; Alt+Shift+Left/Right cycles. Mobile tabs preserve desktop trees. Use terminal colors for panes and shell tokens for sidebar; keep hover, keyboard and touch actions accessible. Environment/view change fences placement.

## Projection

Activity lists all views; widgets show their own and restore selection/preferences by widget ID. Assign a legacy view to a widget only if every occupied pane resolves uniquely there. Mixed/shared sessions stay reachable in Activity without being killed on widget removal. Search navigates by exact ID. Compact tabs follow local dimensions, not zoom.

Window transfer validates source, destination and revisions atomically, including expected *absence* of a prior owner. Menu moves to standalone; drop fills a vacancy, splits an edge or displaces a center occupant to the sidebar. Source retains a vacancy. Confirm populated window closure by current count/membership and leave visible until acknowledged. `test:terminal-widget-views` exercises two built windows.

Wait for shell-confirmed access before reading/editing. Reconnect retains drafts, fences old replies and reads current catalog before enabling edits. Conflicts and uncertain saves require explicit reload/discard. Import unowned v1 splits once after session hydration; convert missing sessions to vacancies and clear local record only after ACK. Never prune geometry from incomplete lists.

Before publishing at startup the Runtime releases expired occupancy against its own registry in one revision, preserving view, home and geometry. Verify occupied IDs under catalog lock. Activity vacancy/split launches use the resolved widget owner. If a target moved before split completed, the new session stays in the sidebar. Vacancies support explicit creation/drop/removal. Failed close or over-limit drop preserves layout and selection; empty views remain selected. Attachment and controller transfers synchronize the current palette without restarting PTYs.

# Boundaries

Redeven supplies placement/permission/local-path capability/copy, not parsing/echo/history/rendering or duplicate shell token/layer/focus/recovery. Browser/semantic carriers verify integration; packaged Desktop qualification remains separate.

# Evidence

- `test:terminal-view-list`: WebKit and Chromium row geometry, hit targets and selection, including touch-sized controls.
- redeven:internal/envapp/ui_src/src/ui/widgets/terminalWorkspace.ts
- redeven:internal/envapp/ui_src/src/ui/services/terminalViewCatalog.ts
- redeven:internal/envapp/ui_src/scripts/checkTerminalWorkspace.mjs: real PTYs, retained nodes, cross-browser views/mobile/reload.
