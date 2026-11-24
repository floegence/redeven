---
type: Frontend Contract
title: Env App terminal and surface composition
tags: [architecture, env-app, terminal, ui]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Env App adapts Floeterm PTY facts and Floe shell, focus, selection and KeepAlive. File preview defaults to main surface. A session owns <=one view. Selecting it activates/focuses that view, even from standalone/another view; unowned sessions appear alone.

# Contract

Chunked history remains an atomic canonical-dimension snapshot; compound controls use Floe CSS.

## Terminal palettes
Floeterm owns presets/rendering. `.terminal-theme.json` v1 has `kind: terminal`, name, light/dark mode and 22 hex roles, never fonts/session/shell styles. System follows shell; explicit palettes are independent across Activity, Workbench and containers. Preview an isolated draft. Save selected ID/library together; legacy strings remain readable. Edit keeps ID, import creates one.

`redeven theme terminal list/schema/export/validate/import` operates on files, not client preferences. Design with Flower follows the [request-scoped client import](../desktop/desktop-shell-theme-state.md) using terminal validation and storage. Settings file imports still open a draft for review; a delivered file can also be installed from its preview. No CLI operation restarts a session.

## Placement
Published SplitWorkspace owns splits/adaptive layouts/docking/swaps/accessible resize. Split creates backend view; subsequent placement edits update it. Named independent views have thumbnails, layout/rename/delete controls and creation above Groups.

Cross-view drag atomically moves membership, leaving a vacancy. Pane/sidebar close terminates the named session and removes its pane once the Runtime confirms deletion. The sibling subtree fills the space without remounting other terminals. Removing an empty split pane edits only the layout. Closing its sole terminal leaves the named view with an unsplit New session surface. Delete view releases its members without stopping them. Creating a view saves the chosen geometry with all panes vacant, including when an existing session has focus.

Footer targets current view; row picker targets its view without activation. Only the name truncates in a narrow sidebar; thumbnail, name and menu remain separate hit targets without horizontal scrolling. Preserve members/unavailable sessions/vacancies/order/selection. Published options deduplicate balanced layouts for 2–32 slots; disable standalone/single-slot. Adjust layout offers accessible names/selection/keyboard. Apply to latest membership. Add only by explicit split/drag/vacancy creation. Split uses target group and verified local cwd or its startup directory; group/cwd stay independent.

Desktop begins at pane headers with preference-controlled Workbench indicators. Footer keeps layout/search/clear/settings/create; Groups scoped creation and overlay toolbar/drawer remain. Split/attach never globally covers panes. Environment/view changes fence placement. Mobile tabs do not rewrite desktop trees. No maximize mode; Alt+Shift+Left/Right cycles.

Pane chrome uses terminal foreground/background, not ANSI blue; sidebar shell tokens. Session tiles14px, fine borders/neutral fills; headers28px. Rename preselects existing name via Floe autofocus. Idle hover pointer; dragging grabbing. Sidebar close hover/focus/touch. Previews use foreground border/background isolation/contrasting fill; no shared geometry notices.

## Projection
Activity lists all environment views. A Workbench terminal lists its own views and restores selection and navigation preferences by widget ID. A legacy layout belongs in a widget only when every occupied pane resolves uniquely to that widget. Mixed or unassigned layouts remain reachable in Activity. Sessions referenced by multiple legacy widgets are accessible in Activity. Removing one of those widgets preserves the shared shell. Sidebar search can navigate to another window or Activity by exact ID. Unavailable occupied panes retain their placement. Compact widget tabs follow the local content box and preserve the saved split across canvas zoom and window resize.

The session menu moves a running shell to another terminal window as a standalone session. A drop fills a vacancy, splits an occupied pane at its edge, or replaces its occupant at the center. A displaced shell remains available in the sidebar. Activity and Workbench use the same window-transfer transaction. It checks the expected owners and revisions, including that an unplaced session still belongs to no window. The source view retains a vacant slot. Removing a populated window asks for confirmation with the session count. A changed membership invalidates the confirmation. The window stays visible until the Runtime acknowledges closure. Run `test:terminal-widget-views` against the built Env App for two-window browser acceptance.
One environment provider atomically checks source/destination revisions. Retain edits through ACK or conflict with explicit reload/discard. Catalog/edits await shell-confirmed access/current transport. Reconnect pauses requests, retains drafts and reloads on access; retired connections cannot publish. One lifecycle resets changed environment/permissions, preserving readiness/drafts when unchanged.

Active view is panel-local. Import unowned legacyv1 local splits once, clearing only after backend acknowledgement. Missing sessions alone never prune geometry. Vacancies accept creation or an exact drop; in a split, each also has a labeled removal button on desktop and mobile. Within-view moves leave a vacancy. A failed close leaves the layout intact; an empty view stays selected rather than choosing an unrelated session. Views never restart PTYs.

At Runtime startup, the session manager checks saved occupancy against its own session registry before publishing views. It releases expired references to vacant slots in one revision, preserving view identity, home and split geometry. A client reconnect or surface switch retains occupancy while the session list loads. Creating a session in a vacancy or splitting a pane from Activity uses the view's resolved terminal window when one exists. Both surfaces show the same resulting session.

View writes verify occupied session IDs under the catalog lock. Legacy browser imports wait for session hydration and retain missing panes as vacancies. A split completing after its target moved leaves the newly created session in the sidebar. Creation controls honor the catalog's 64 views, 32 panes per view and maximum split depth of 16. On connection loss during a save, the client retains the uncertain draft for explicit reload. The next connection reads the current catalog before enabling edits.

A drop exceeding a layout limit keeps the previous placement and selection and explains the limit. Attachment metadata supplies the initial controller palette. Theme changes during attachment and subsequent controller transfers synchronize the current palette.

# Boundaries

Redeven supplies placement/permission/local-path capability/copy, not parsing/echo/history/rendering or duplicate shell token/layer/focus/recovery. Browser/semantic carriers verify integration; packaged Desktop qualification remains separate.

# Evidence

- `test:terminal-view-list`: WebKit and Chromium row geometry, hit targets and selection, including touch-sized controls.
- redeven:internal/envapp/ui_src/src/ui/widgets/terminalWorkspace.ts
- redeven:internal/envapp/ui_src/src/ui/services/terminalViewCatalog.ts
- redeven:internal/envapp/ui_src/scripts/checkTerminalWorkspace.mjs: real PTYs, retained nodes, cross-browser views/mobile/reload.
