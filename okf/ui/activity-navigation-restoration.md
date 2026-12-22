---
type: UI Contract
title: Activity navigation restoration
tags: [ui, desktop, navigation, persistence]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

One Redeven Activity record selects the saved target before mounting and commits navigation/recency immediately. Legacy dynamic IDs remain pending until the current plugin directory can validate and migrate their stable target. Loading and cache authority follow [Env App resource snapshots](env-resource-cache.md).

# Contract

## Local record and migration
Verified owner scopes layout and appearance. Native auth selects host profile. Desktop/Gateway/Cloud readers share Environment shortcuts. Writes require permission. Pins grant no execution.

`activityNavigation` v1 keeps target and `recentBuiltins`. Placeholders share bindings before metadata arrives.

[Dashboards](../architecture/documents.md#dashboards) belong to Docs. Map legacy Activity targets and recency to Docs. Remove only the retired `dashboard` ID from local Activity pins, order and visibility, cached preferences and synchronized reads and writes. Preserve other entries, hidden Docs, Workbench and plugin pins. Reads never write linked profiles or advance revisions. Keep the console return action separate.

## Dynamic Activity pages
Persist instance/plugin/surface IDs only. Resolve plans, credentials, temporary URLs and revisions on open.

## User-owned Activity and Workbench placement

Keep personal visibility and mixed order per surface. Seed both lists once from native pins under independent `plugin_pins` revision. Persist empty lists. Initially hide Codespaces, Tessiven and Containers in Activity. Dock starts full. Reorder visible slots only, retaining unavailable IDs. More lists unpinned built-ins. Keep utility/mode/composition controls separate.

Reserve rail width before identity/preferences load. Show confirmed users’ cached order with unverified pins disabled. Initialize inventory before resolving Dock pins, without awaiting discovery. Open exact instances or installed details. Hide only confirmed absences, retaining membership and order.

Floe highlights rail requests immediately. Only latest commit activates/saves. Separate mobile panels, Tessiven windows, restoration and creation leave review.

Floe owns sort thresholds and reversible motion. Activity clicks tolerate horizontal drift and vertical movement under 8 CSS pixels when released on the same button. Label and badge refreshes preserve the press. Once dragging starts, returning to the original slot cannot activate the page. Alt+Shift+Up/Down reorders Activity, Left/Right Dock. Drop on Dock to reorder or canvas to create there. Cancel, Escape and invalid drops discard. Preserve pre-clamp scroll on unpin and direct manipulation under reduced motion.

Click, Enter/Space or orientation arrow opens More. Wrap labels before focusable pins. Hover preserves selection and `aria-current`. Reveal focus on open and Arrow/Home/End. Tab exits, Escape restores focus. Dismiss on outside input, blur/hide, Settings, recovery or departure. Exclude plugin launcher. Mobile placement stays independent.

Honor navigation/creation leave and focus rules. Workbench More transfers drag to Dock. Invalid drops/Escape restore row focus. Blur/hide cancels without reopening. Inert retiring rows focus a neighbor or last pin’s new bar entry.

# Boundaries

Explicit navigation wins. Retain targets on directory failure for startup/retry. Only Redeven writes active tab.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/services/activityNavigation.ts`
- `redeven:internal/envapp/ui_src/scripts/checkActivityRailStartup.mjs` - Chromium frames, pointer drift, focus, access isolation, Desktop pins and cold/reload baselines.
- `redeven:internal/envapp/ui_src/src/ui/services/navigationPlacement.test.ts` - Migration and ordering.
- `redeven:internal/envapp/ui_src/src/ui/EnvAppShell.flowerCompanion.browser.test.tsx` - Launcher, focus, remount and leave review.
- `redeven:internal/envapp/ui_src/src/ui/icons/ActivityBarDockIcons.browser.test.tsx` - Selection and themes.
- `redeven:internal/envapp/ui_src/src/ui/NavigationMorePanel.browser.test.tsx` - Wrapping, focus, reduced motion, final pin.
- `redeven:internal/envapp/ui_src/src/ui/workbench/WorkbenchNavigation.browser.test.tsx` - Dock order and retention.
