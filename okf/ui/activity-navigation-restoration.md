---
type: UI Contract
title: Activity navigation restoration
tags: [ui, desktop, navigation, persistence]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

One Redeven Activity record selects the saved target before mounting and commits navigation/recency immediately. Legacy dynamic IDs remain pending until the current plugin directory can validate and migrate their stable target. Loading and cache authority follow [Env App resource snapshots](env-resource-cache.md).

# Contract

## Local record and migration
The Runtime keys personal layout and appearance by the verified owner. The authenticated native Environment transport selects the host profile. Plugin shortcuts belong to the Environment. Every current workspace reader receives the same pinned instance keys through Desktop, Gateway and Cloud. An update requires write permission. Shortcuts grant no execution rights.

`activityNavigation` stores version 1 with a current target and `recentBuiltins`. Module placeholders read that same binding for view mode and layout; temporary lack of runtime metadata must not select a different preference store.

## Dynamic Activity pages
Only plugin instance, plugin, and surface identifiers are persisted. Execution plans, admission credentials, temporary URLs, and management revisions are resolved through the current plugin opening flow and never saved in navigation.

## User-owned Activity and Workbench placement

Activity and Workbench keep hidden built-ins and mixed order in personal sections. The independent `plugin_pins` revision covers two ordered shortcut lists. On first access, seed them from the canonical native profile's existing pins. An explicitly empty saved list survives restart. Initially hide Codespaces, Tessiven and Containers in Activity and retain the full Workbench Dock. Preserve unavailable IDs and replace only visible slots on reorder. More holds available unpinned built-ins. Utility, mode and composition controls are independent.

Reserve rail width before identity/preferences arrive. A confirmed user's cached order may paint without directory readiness. Unverified pins reserve disabled slots only. Resolve exact instances to launchable view or installed details; only confirmed absence removes the visible slot, not membership/order. Initialize the inventory model before resolving Dock pins; never block startup on live directory discovery.

For ordinary desktop rail navigation, Floe highlights the request immediately. Only the latest committed choice activates and persists the page. Mobile panels, Tessiven windows, pending restoration and creation leave review retain their own actions.

Floe owns thresholded sorting and reversible neighbor motion. Alt+Shift+Up/Down sorts Activity, Left/Right sorts Dock. Release on Dock reorders; canvas drop creates at the point. Cancel, Escape or invalid drop does not commit. Preserve last presented rail scroll position when unpin clamps it. Reduced motion retains direct manipulation.

More opens by click, Enter/Space or orientation arrow. Each row pairs the destination with a separately focusable pin. Long labels wrap before the pin. Hover highlights the row while the current Activity keeps its selection and marks More `aria-current`. The panel scrolls to reveal the focused destination on open and on Arrow/Home/End. Tab can leave. Escape returns focus. Outside input, blur/hide, Settings, recovery or leaving dismisses. More and the plugin launcher are mutually exclusive. Mobile placement is independent.

Row navigation/creation uses normal leave/focus rules. A Workbench More drag transfers capture to the stable Dock. Invalid drop/Escape restores row focus and blur/hide cancels without reopening. Retiring rows become inert and yield focus to a neighbor. Pinning the last row focuses the new bar entry.

# Boundaries

A late restoration cannot replace explicit user navigation. Transient directory failure preserves the saved target for later startup or explicit retry; Floe does not write the product active-tab record.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/services/activityNavigation.ts` - Source.
- `redeven:internal/envapp/ui_src/scripts/checkActivityRailStartup.mjs` - Built Chromium first-frame order, per-frame positions, keyboard focus and isolated access/directory states; verifies Desktop readiness with saved pins in both Activity and Workbench; optional interleaved cold and reload timing against a baseline dist.
- `redeven:internal/envapp/ui_src/src/ui/services/navigationPlacement.test.ts` - Legacy migration, environment/placement isolation, normalization and retained ordering.
- `redeven:internal/envapp/ui_src/src/ui/EnvAppShell.flowerCompanion.browser.test.tsx` - Real shell launcher/pin/focus behavior, retained selection, remount persistence and creation leave review; compact light/dark panel geometry.
- `redeven:internal/envapp/ui_src/src/ui/icons/ActivityBarDockIcons.browser.test.tsx` - Shared rail icon selection and theme readability.
- `redeven:internal/envapp/ui_src/src/ui/NavigationMorePanel.browser.test.tsx` - Short-window focus visibility, long labels, row retirement, reduced motion and last-pin dismissal.
- `redeven:internal/envapp/ui_src/src/ui/workbench/WorkbenchNavigation.browser.test.tsx` - Published Dock placement, window retention, mixed plugin ordering and persistence.
