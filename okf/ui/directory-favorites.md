---
type: Product Contract
title: Personal directory favorites
tags: [filesystem, ui, storage, security, desktop, flower]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Runtime stores ordered favorites and revisions under the verified personal owner. Renewed logins retain their favorites. Independent logins have separate lists. The authenticated native host retains its original favorites. Files keeps authoritative roots directly accessible above personal favorites, deduplicated by absolute path. Mounted entries share one client for the authenticated environment.

# Contract

## Persistence and authentication
The Runtime opens apps/filesystem/directory-favorites.sqlite through sqliteutil before service readiness and closes it with Code App. Schema v1 is initialized transactionally; existing tables, objects and records are verified and unsupported or future schemas fail before a writable open.

There is no ten-item cap, automatic deletion, move tracking, grouping or custom naming.

## Client ownership and interaction
One in-memory client per authenticated environment supplies every mounted entry.

Initial load failure offers retry; refresh failure retains displayed paths.

Roots retain their labels and permission badges. Home and Computer stack in narrow sidebars and share a row when space permits. Ordered favorites stay one per line: basename first, parent visible at wider widths or to disambiguate duplicates. The full absolute path remains the accessible name and tooltip.

The favorites heading collapses the list or changes in place to a full-path filter. Neither hides roots. Short lists use their natural height; long lists scroll independently of roots and tree. Filtering holds the viewport height and restores its previous scroll on clear. Refresh retains rows, focus and query. Arrow/Home/End reveals the local target, including in scaled Workbench windows. Menus retain the captured directory and published focus ownership.

Only the exact active shortcut gets an accented icon and a check, never its containing root. A selected bookmark is solid; root glyphs use a lighter fill to preserve their details. Pending intent and busy semantics update immediately; a progress icon appears after 150ms. Current-page semantics identify only the displayed path. Neither selection nor hover changes label geometry.

The tree follows the divider without a heading row. A themed row fill and open folder identify the current directory without a leading stripe. Forced colors use the system selection colors; keyboard focus and drag targets stay distinct. The existing toolbar can reveal the current folder without navigation: open the sidebar, expand its ancestors, scroll and focus its row (the root shortcut for `/`). Reduced motion does not remove selection cues.

The entire 32px-high shortcut row is a native navigation button, including padding and permission badges, except for the separate trailing 32px menu button. No dead gaps or overlapping actions divide these targets; pointer, keyboard and touch retain the same navigation/menu ownership.

Published Sidebar owns the Files sidebar width; its body fits without a second fixed width or outer scroll owner.

Flower exposes favorites inside its directory picker. Conversation transcript and thread-list menus do not mutate directory favorites; their directory actions follow [working directory navigation](flower-working-directory-navigation.md).

## Compatibility
Runtime compatibility epoch 69 requires this exact authenticated resource and Desktop route allowlist. Floret APIs, domain schema, conversation lifecycle, file-operation authorization and Runtime Service protocol version remain unchanged.

# Boundaries

Favorites are personal navigation metadata owned by Redeven. Floret does not participate in this feature.

# Evidence

- redeven:internal/directoryfavorites/store.go

- redeven:internal/directoryfavorites/store_test.go

- redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserQuickAccess.browser.test.tsx
- redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.navigation.browser.test.tsx
