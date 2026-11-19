---
type: UI Contract
title: Plugin Center interaction
tags: [ui, plugins, plugin-center, workbench, accessibility]
lifecycle: contract
reviewed_at: "2026-11-18"
---
# Summary

Redeven owns retained Plugin Center navigation, search, selection and authoring; Floe owns shared surfaces, presence and input. Discovery/navigation grant no execution. Candidate builds preserve previews/drafts, and application changes use explicit immutable identity and close review. Installation, configuration and recovery retain separate owners.

# Contract

## Management and navigation

The Activity rail and mobile tabs select Plugins while Center, creation history or authoring is in the foreground. The workspace keeps its own page for return. Activity pages own their sidebars; the Floe Shell has no sidebar of its own. The desktop content edge stays aligned with the rail on every frame when leaving a plugin page. Opening the launcher alone does not select Plugins, and a canceled departure does not change selection.

Center is a lazy retained Applications page using shell chrome, not another Activity item/modal/drawer. One retained shell viewport owns the workspace breadcrumb above Center, creation history, authoring, loading and failure content. Its borderless arrow/Activity-or-Workbench root always returns directly to the current workspace; linked ancestors expose Center and history, followed by the current section. Below 768px the middle ancestors use a published Dropdown while the workspace exit and current section stay visible, with 44px targets. Hiding/covering the page or changing its destination dismisses that menu. History places refresh/create beside its list tools; authoring retains its project identity/save/preview toolbar without a second back arrow. Center does not repeat the shell heading or return row.

Accepted workspace return reveals the retained canvas/page and focuses its current visible plugin entry, falling back to the content host; never focus an entry from another hidden mode. Ancestor navigation moves keyboard focus to the current breadcrumb heading. Every creation departure, including direct ancestor/workspace navigation, awaits existing close/persistence review; pending breadcrumb actions reject repeated activation without dropping keyboard focus, and cancellation preserves route/document/composer. Commit route state atomically and add exactly one history entry per destination. Selecting the already-current shell mode also returns to its workspace, retaining that tab's focus. Switching to the other mode resizes the same plugin content. Escape belongs to narrow details/nested dialogs. Preserve canvas viewport/windows/drafts and Center search/filter/selection/scroll without remount or layout travel. The shared navigation does not replay a page entrance; button color/hover uses short Floe transitions and respects reduced motion. Lock/recovery keeps covered pages mounted/inert and yields windows. Global Settings/confirmations sit outside transformed/inert Workbench ancestors and gate input/portals through exit.

Applications uses Floe's bounded trigger-anchored viewport portal; Workbench keeps local Dock material. Documents never remount/reparent on launch. Hover opens Applications without focus/navigation. The measured trigger-panel corridor permits traversal both ways; leaving removes hover immediately, without delay/exit layer. Focused controls/nested menus retain interaction; outside click, external iframe entry, blur or hiding dismisses it. Click/Enter opens the remembered plugin destination (default Center), idempotently if current; Arrow Down opens the positioned keyboard launcher. Touch navigates via plugin tab and opens Applications through More→Plugins. Mobile actions await presence before focus/navigation. Floe supplies button refs/geometry; Redeven owns actions.

Center owns catalog/install/update/remove; exact installed/preview configuration uses global Settings and returns. Card/detail/Launcher Open while Center is current creates a Center-owned window in either mode. Success, failure, repeats, delayed completion, startup and mode restoration cannot dismiss Center; only explicit destination navigation/Back leaves. Opening installed from creation similarly retains its route/composer/thread/preview and opens a separate creation-owned surface; stale targets fail in place.

Use published controls/cards/Tags/fills without resting contours/lift/shadows. Desktop controls are 32px, compact targets 44px. Sorting occupies one stable toolbar slot across Discover/Installed/Updates; inactive sort is invisible/unfocusable. Committed tab/filter/count/locale changes retain toolbar height/content origin; no loading row. Wait for committed panels in acceptance. Source tabs are equal-width, truncate with full names available. Primary detail actions stay outside scroll; evidence is disclosed. Pin state is a filled accented icon only; preserve ghost hover/focus/pressed/hit area.

Cards group icon/name/source, publisher below, two-line summary and fixed metadata/actions. Discover shows adoption/version; Installed prioritizes state/version with adoption in details. Reconcile by inventory identity to preserve nodes/focus/position without replayed entrance. Below 1024px search/icon sort/filters share a row; sort tooltip/menu identifies selection. Below 544px Add plugin is a quiet horizontal action. Managers see Add only in unfiltered discovery/installed grids, including empty, never loading/error/Updates. Menu routes creation, cleared-filter market or source review and restores focus. Refresh stays outside grids.

## Creation

[Plugin creation interaction](plugin-creation-interaction.md) owns durable drafts/history, authoring, preview/install review and decoration; [visual comments](plugin-visual-comments.md) owns screenshot review and annotations. All creation destinations use the shared shell navigation and departure guard above.

## Recovery

Details discovers retained data read-only even when enabled; date/instance suffix identifies recovery. Disable and continue requests exact Host review with retention warning, never auto-enables or hides behind hashes. Bind owner/instance/current RW-admin authority. Refresh retains review; close aborts reads. Unknown recovery checks status; unknown disable rereads inventory without repeating writes. Committed recovery survives list failure. Native radios/Floe Dialog own isolation/focus/keyboard/mobile targets.

# Boundaries

Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus.

# Evidence

`pnpm test:activity-plugin-layout` in the Env App UI checks the built shell in Chromium, sampling the content edge during rail navigation from authoring, history and Center to ordinary Activity pages.

`EnvAppShell.flowerCompanion.browser.test.tsx` reproduces the missing history/authoring workspace exit and verifies persistent navigation identity, readiness, direct ancestors, single history entries, save/cancel, mode re-selection and current-mode focus. `PluginWorkspaceNavigation.browser.test.tsx` covers all ten locales, 320–1280px geometry, compact ancestors, keyboard/focus, accessibility and history composition. `PluginCenterWorkbench.browser.test.tsx` checks the published canvas across repeated returns, retaining viewport, window geometry and edited content over consecutive frames; marketplace fixtures cover toolbar geometry and nested input ownership.

November 9–14 published Floe/ReDevPlugin browser and native Desktop qualification covered retained navigation, hover corridors/immediate dismissal, focus/mobile handoff, toolbar geometry, exact historical preview/reload/Follow latest, pin styling and cleanup. `check_plugin_creation_model.mjs` generated/revised/installed/restarted a real timer via native comments; deleting its creation retained the installed timer. No page errors; owned processes/temporary credentials were removed and source profile unchanged. IndexedDB/outbox fixtures cover lost receipts; recovery fixtures cover exact commits/authority/locales. Navigation-only fixtures establish no model execution or build-stage streaming. Git retains detailed run inventories.
