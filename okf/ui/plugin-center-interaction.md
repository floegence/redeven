---
type: UI Contract
title: Plugin Center interaction
tags: [ui, plugins, plugin-center, workbench, accessibility]
lifecycle: contract
reviewed_at: "2026-11-20"
---
# Summary

Redeven owns retained Plugin Center navigation, search, selection and authoring; Floe owns shared surfaces, presence and input. Discovery/navigation grant no execution. Candidate builds preserve previews/drafts, and application changes use explicit immutable identity and close review. Installation, configuration and recovery retain separate owners.

# Contract

## Management and navigation

Center is a lazy retained Applications page, not a separate rail item or modal. Center/history/authoring select Plugins while preserving the underlying workspace and Activity content edge. Launcher hover does not navigate; canceled departure preserves selection. One shell breadcrumb spans loading/failure/content: workspace root returns directly, linked ancestors go to Center/history, current section stays visible. Below 768 px collapse middle ancestors into Floe Dropdown with 44 px targets; hide/cover/destination closes it. Keep list actions by history and project toolbar in authoring; no duplicate title/return row.

All authoring departures await close/persistence. While pending guard repeat activation without dropping focus; cancellation retains route/document/composer. Commit atomically with one history entry. Return focuses visible current-mode entry or content host; ancestors focus heading. Reselect mode returns to its workspace with tab focus; switching modes resizes same plugin content. Escape stays with nested dialogs/details. Preserve canvas/windows/drafts and Center selection/search/scroll without remount/entrance/layout travel. Lock/recovery keeps pages inert; global Settings/confirmation gate input through exit outside Workbench ancestors.

Floe's trigger-anchored portal owns Applications; Workbench keeps Dock material. The Activity launcher animates as one surface; its content, icons and labels do not fade in separately or stagger on reopen. Hover uses a bidirectional measured corridor, no focus/nav or exit delay. Focus/nested menus retain it; outside click, external iframe entry, blur or hide closes. Click/Enter selects remembered destination (default Center) idempotently; Arrow Down opens keyboard launcher. Touch uses plugin tab or More→Plugins; wait for presence before focus/navigation. No iframe reparenting.

Center owns catalog/install/update/remove; exact configuration opens retained global Settings. Open from Center creates/reuses its owner window in either mode; reads, completion and recovery cannot dismiss Center. Creation Open preserves route/composer/thread/preview in a separate owner window. Stale targets fail in place. Only explicit navigation leaves.

Published cards/controls use quiet fills, no resting contours/lift. Stable sort slot across Discover/Installed/Updates; inactive sort invisible/unfocusable. Tab/filter/count/locale changes cannot move toolbar/content. Equal source tabs truncate with full names; fixed primary detail actions, disclosed evidence. Pin uses one accented filled icon retaining focus/hit states. Cards group mark/name/source, publisher, two-line summary and fixed metadata/actions. Discover shows adoption/version; Installed leads with state/version. As inventory arrives or tabs and filters change, directory cards appear in place without fades or stagger; refresh retains cards by identity. Under 1024 px share search/sort/filter row; under 544 px Add is horizontal. Managers see Add in unfiltered Discover/Installed, including empty but not loading/error; choose creation, clear-to-market or source review with focus return. Refresh outside grids. Desktop 32 px controls; coarse 44 px.

## Creation

[Plugin creation interaction](plugin-creation-interaction.md) owns durable drafts/history, authoring, preview/install review and decoration; [visual comments](plugin-visual-comments.md) owns screenshot review and annotations. All creation destinations use the shared shell navigation and departure guard above.

## Recovery

Details discovers retained data read-only even when enabled; date/instance suffix identifies recovery. Disable and continue requests exact Host review with retention warning, never auto-enables or hides behind hashes. Bind owner/instance/current RW-admin authority. Refresh retains review; close aborts reads. Unknown recovery checks status; unknown disable rereads inventory without repeating writes. Committed recovery survives list failure. Native radios/Floe Dialog own isolation/focus/keyboard/mobile targets.

# Boundaries

Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus.

# Evidence

`pnpm test:activity-plugin-layout` samples the built Activity edge while leaving all three plugin destinations. `EnvAppShell.flowerCompanion.browser.test.tsx`, `PluginWorkspaceNavigation.browser.test.tsx` and `PluginCenterWorkbench.browser.test.tsx` cover guard/history/focus, locale and responsive geometry, and retained canvas windows/content.

November 9–14 published Floe/ReDevPlugin qualification covered browser/native navigation, history and exact preview restoration. `check_plugin_creation_model.mjs` generated, revised with native comments, installed and restarted a timer; deleting its draft kept the installation. Owned processes/credentials were cleaned and source profile unchanged. IndexedDB/recovery fixtures cover lost receipts and exact authority. Navigation fixtures prove neither model execution nor build-phase streaming. Git retains full run records.
