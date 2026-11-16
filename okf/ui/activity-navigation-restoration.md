---
type: UI Contract
title: Activity navigation restoration
tags: [ui, desktop, navigation, persistence]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

One Redeven Activity record selects the saved target before mounting and commits navigation/recency immediately. Legacy dynamic IDs remain pending until the current plugin directory can validate and migrate their stable target. Loading and cache authority follow [Env App resource snapshots](env-resource-cache.md).

# Contract

## Local record and migration
`activityNavigation` stores version 1 with a current target and `recentBuiltins`. Module placeholders read that same binding for view mode and layout; temporary lack of runtime metadata must not select a different preference store.

## Dynamic Activity pages
Only plugin instance, plugin, and surface identifiers are persisted. Execution plans, admission credentials, temporary URLs, and management revisions are resolved through the current plugin opening flow and never saved in navigation.

## Secondary built-in destinations
Desktop Activity groups Codespaces, Tessiven and Containers under a plain three-dot More entry without an enclosing icon frame, after Plugins. Tessiven retains its local-runtime availability. The compact viewport-anchored panel opens on click, Enter/Space or Arrow Down; rows open destinations, with independent accessible pin toggles. More and plugin placement controls reuse the rounded diagonal Flower pin artwork: outlined when unpinned, with a filled head when pinned. Opening the panel does not navigate or request creation leave review. Choosing a destination uses normal navigation, including pending draft persistence/cancellation.

Unpinned current destinations highlight the More glyph and mark its stable trigger with `aria-current`; pinned destinations select their individual rail entry. The disclosure keeps its identity through navigation, preserving other rail controls and hover/focus state. Pins use the renderer-scoped, environment-specific `redeven.activity-builtin-pins` version 1 record, initially empty. Changing pins never closes or replaces the current built-in page or modifies navigation history. All available destinations stay in More, including pinned ones. A pinned rail entry also offers Unpin through its context menu. Rail reconciliation preserves the open panel and focused pin control. Existing mobile navigation and Workbench placement remain independent.

Escape restores the current More trigger; outside pointer/focus, window blur, visibility loss, Settings, recovery and leaving desktop Activity dismiss the panel. More and the plugin launcher are mutually exclusive. Arrow keys/Home/End navigate rows; Tab reaches each pin and can leave the nonmodal panel. Shared Floe placement, presence and icon geometry own clipping, transitions and rail selection; reduced motion and forced colors remain supported.

# Boundaries

A late restoration cannot replace explicit user navigation. Transient directory failure preserves the saved target for later startup or explicit retry; Floe does not write the product active-tab record.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/services/activityNavigation.ts` - Source.
- `redeven:internal/envapp/ui_src/src/ui/services/activityBuiltinPins.test.ts` - Default, environment isolation and invalid-record handling.
- `redeven:internal/envapp/ui_src/src/ui/EnvAppShell.flowerCompanion.browser.test.tsx` - Real shell launcher/pin/focus behavior, retained selection, remount persistence and creation leave review; compact light/dark panel geometry.
- `redeven:internal/envapp/ui_src/src/ui/icons/ActivityBarDockIcons.browser.test.tsx` - Shared rail icon selection and theme readability.
