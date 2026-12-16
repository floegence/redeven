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
Runtime keys layout and appearance by verified owner. Authenticated native transport selects the host profile. All workspace readers share Environment plugin shortcuts across Desktop, Gateway and Cloud. Changes require write permission. Pins grant no execution rights.

`activityNavigation` v1 stores current target and `recentBuiltins`. Module placeholders use the same view/layout binding even before runtime metadata arrives.

## Dynamic Activity pages
Save only plugin instance, plugin and surface IDs. Resolve execution plans, credentials, temporary URLs and management revisions at open.

## User-owned Activity and Workbench placement

Activity and Workbench store hidden built-ins and mixed order personally. Seed both ordered shortcut lists under independent `plugin_pins` revision once from canonical native pins. Preserve explicit empty lists across restarts. Activity initially hides Codespaces, Tessiven and Containers. Workbench starts with a full Dock. Reorder only visible slots, retaining unavailable IDs. More lists available unpinned built-ins. Utility, mode and composition controls stay independent.

Reserve rail width before identity/preferences. Show confirmed users' cached order immediately, disabling unverified pins. Initialize inventory before resolving Dock pins without awaiting live discovery. Open exact instances or show installed details. Only confirmed absence hides a slot, preserving membership and order.

Floe highlights desktop rail requests immediately. Only the latest commit activates and saves. Mobile panels, Tessiven windows, restoration and creation leave review act independently.

Floe owns sort thresholds and reversible neighbor motion. Use Alt+Shift+Up/Down for Activity and Left/Right for Dock. Drop on Dock to reorder or canvas to create at that point. Cancel, Escape and invalid drops discard changes. Retain pre-clamp rail scroll on unpin and direct manipulation under reduced motion.

Click, Enter/Space or orientation arrow opens More. Wrap labels before separately focusable pins. Hover preserves Activity selection and More's `aria-current`. Reveal focus on open and Arrow/Home/End. Tab may leave. Escape returns focus. Outside input, blur/hide, Settings, recovery or departure dismisses. More excludes the plugin launcher. Mobile placement is independent.

Rows follow navigation/creation leave and focus rules. Workbench More transfers drag capture to Dock. Invalid drops and Escape restore row focus. Blur/hide cancels without reopening. Retiring rows become inert and focus a neighbor, or the new bar entry on last pin.

# Boundaries

Explicit navigation beats late restoration. Keep targets through directory failures for startup or retry. Only Redeven writes the active-tab record.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/services/activityNavigation.ts`
- `redeven:internal/envapp/ui_src/scripts/checkActivityRailStartup.mjs` - Built Chromium frames, focus, access/directory isolation, Desktop readiness with both pin sets and optional interleaved baseline cold/reload timings.
- `redeven:internal/envapp/ui_src/src/ui/services/navigationPlacement.test.ts` - Migration, placement isolation, normalization, order.
- `redeven:internal/envapp/ui_src/src/ui/EnvAppShell.flowerCompanion.browser.test.tsx` - Launcher, pins, focus, selection, remount, leave review and compact theme geometry.
- `redeven:internal/envapp/ui_src/src/ui/icons/ActivityBarDockIcons.browser.test.tsx` - Rail selection and theme legibility.
- `redeven:internal/envapp/ui_src/src/ui/NavigationMorePanel.browser.test.tsx` - Short-window focus, wrapping, retirement, reduced motion and final pin.
- `redeven:internal/envapp/ui_src/src/ui/workbench/WorkbenchNavigation.browser.test.tsx` - Dock retention, placement, mixed order and persistence.
