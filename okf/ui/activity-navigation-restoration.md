---
type: UI Contract
title: Activity navigation restoration
tags: [ui, desktop, navigation, persistence]
lifecycle: contract
reviewed_at: "2026-11-19"
---
# Summary

One Redeven Activity record selects the saved target before mounting and commits navigation/recency immediately. Legacy dynamic IDs remain pending until the current plugin directory can validate and migrate their stable target. Loading and cache authority follow [Env App resource snapshots](env-resource-cache.md).

# Contract

## Local record and migration
`activityNavigation` stores version 1 with a current target and `recentBuiltins`. Module placeholders read that same binding for view mode and layout; temporary lack of runtime metadata must not select a different preference store.

## Dynamic Activity pages
Only plugin instance, plugin, and surface identifiers are persisted. Execution plans, admission credentials, temporary URLs, and management revisions are resolved through the current plugin opening flow and never saved in navigation.

## User-owned Activity and Workbench placement
Desktop Activity lets every built-in destination be unpinned through its pointer or keyboard context menu. Unpinned available destinations appear only in the plain three-dot More panel. Pinning removes that row; an empty More disclosure disappears. Plugins retain their catalog and separate placement controls. Settings, environment switching and Dock mode controls stay in stable utility positions.

Activity and Workbench each own an independent hidden list and mixed-entry order in the renderer-scoped, environment-specific `redeven.navigation-placement` version 1 record. Initial Activity hides Codespaces, Tessiven and Containers, subtracting existing version 1 `redeven.activity-builtin-pins` selections. Workbench starts with its existing full Dock. The legacy record remains unchanged. Invalid versions are not rewritten on read. Availability never destroys hidden or ordered IDs; visible reorder results replace only visible slots, preserving unavailable/hidden entries. Plugin pin storage remains authoritative for plugin membership.

Floe owns thresholded pointer sorting, native trigger identity, keyboard ordering, insertion previews and interruptible neighbor/placement motion. Activity uses Alt+Shift+Up/Down; Dock uses Alt+Shift+Left/Right. Sorting does not navigate, filter or create. A Dock drag released on the bar commits order; a drag released on the canvas preserves existing creation semantics. Escape, pointer cancellation and invalid drops do not commit. Dragged entries track the pointer directly; neighbor motion changes only when the insertion slot changes. The Activity viewport uses its available height and preserves the last presented scroll position when unpinning clamps its scroll offset. Repeated unpins must not create transient scrollbars, reverse travel or fade retained icons. Reduced motion preserves direct manipulation without decorative travel. Mode and composition tools remain independent of the Workbench work-mode layout.

Desktop Activity presents the saved mixed order on its first visible frame. The local Desktop target supplies its scope synchronously; without a known target the shell reserves the rail width while identifying the environment. Neither path waits for the plugin directory to paint the workspace. Unverified pins reserve disabled slots, not permission to launch or display cached plugin details. The authorized installed directory resolves each exact instance: a launchable pin opens its view; another installed pin shows its own icon and opens its Plugin Center details. Confirmed absent pins leave the rail without changing saved membership or order. Only their keys are remembered for the next first paint; the same instance returning makes its pin visible again. Locked or failed discovery cannot change that hint. Explicit user reordering still uses Floe's normal motion.

Restoring a saved Workbench plugin pin must not block Env App startup, including when Activity is the initial mode. Resolve Dock items after initializing the current plugin inventory model; saved pins do not require live directory results for the shell to report readiness.

More opens on click, Enter/Space or the orientation's arrow key. Rows open through the normal destination/creation-leave or Dock focus/create path. Workbench More rows also expose Floe's public canvas drag gesture. Crossing the threshold dismisses the menu while the stable Dock retains pointer capture; dropping creates at the canvas point without changing pins. Escape or an invalid drop restores the menu and source-row focus. Blur or visibility loss cancels without reopening. Pin controls use the rounded diagonal Flower artwork. A retiring row becomes inert immediately, collapses through shared Floe presence, and yields focus to its next visible neighbor. Pinning the final row dismisses More and focuses the new bar entry. Unpinning never closes the current built-in page, alters navigation history or deletes an existing canvas window. Unpinned current Activity destinations highlight More and mark its stable trigger with `aria-current`.

Escape restores the disclosure; outside pointer/focus, blur, visibility loss, Settings, recovery and leaving the placement dismiss the panel. More and the plugin launcher remain mutually exclusive. Arrow keys/Home/End navigate rows; Tab reaches each pin and may leave the nonmodal panel. Floe anchored placement and presence own viewport clipping and transitions. Mobile navigation remains independent of desktop customization.

# Boundaries

A late restoration cannot replace explicit user navigation. Transient directory failure preserves the saved target for later startup or explicit retry; Floe does not write the product active-tab record.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/services/activityNavigation.ts` - Source.
- `redeven:internal/envapp/ui_src/scripts/checkActivityRailStartup.mjs` - Built Chromium first-frame order, per-frame positions, keyboard focus and isolated access/directory states; verifies Desktop readiness with saved pins in both Activity and Workbench; optional interleaved cold and reload timing against a baseline dist.
- `redeven:internal/envapp/ui_src/src/ui/services/navigationPlacement.test.ts` - Legacy migration, environment/placement isolation, normalization and retained ordering.
- `redeven:internal/envapp/ui_src/src/ui/EnvAppShell.flowerCompanion.browser.test.tsx` - Real shell launcher/pin/focus behavior, retained selection, remount persistence and creation leave review; compact light/dark panel geometry.
- `redeven:internal/envapp/ui_src/src/ui/icons/ActivityBarDockIcons.browser.test.tsx` - Shared rail icon selection and theme readability.
- `redeven:internal/envapp/ui_src/src/ui/NavigationMorePanel.browser.test.tsx` - Row retirement, reduced motion, last-pin dismissal and focus.
- `redeven:internal/envapp/ui_src/src/ui/workbench/WorkbenchNavigation.browser.test.tsx` - Published Dock placement, window retention, mixed plugin ordering and persistence.
