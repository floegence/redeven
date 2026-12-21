---
type: Product Contract
title: Personal directory favorites
tags: [filesystem, ui, storage, security, desktop, flower]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Runtime retains ordered favorites and revisions across login renewal, isolating verified owners and preserving native host favorites. Files deduplicates absolute paths beneath authoritative roots. Mounted entries share one authenticated Environment client.

# Contract

## Persistence and authentication
Before readiness open apps/filesystem/directory-favorites.sqlite via sqliteutil. Initialize v1 atomically. Verify tables/objects/records and reject future or unsupported schemas before writable open. Close with Code App.

No ten-item cap, auto-deletion, move tracking, grouping or custom names.

## Client ownership and interaction
Offer Retry on load failure. Retain paths on refresh failure.

Keep root labels and permission badges. Stack Home/Computer when narrow. List basenames in order, adding parents for duplicates or wide rows. Use absolute tooltips and accessible names.

The heading collapses favorites or filters full paths. Keep roots visible. Short lists size naturally, long lists scroll separately. Filtering preserves height and clearing restores scroll. Refresh preserves rows, focus and query. Arrow/Home/End reveals targets even in scaled Workbench. Menus retain the captured directory and published focus behavior.

Accent and check only the active shortcut. Fill bookmarks solidly and roots lightly. Show intent and busy state immediately, progress icon after 150ms. Only displayed paths claim current-page semantics. Selection and hover preserve label geometry.

Start the tree below the divider. Use row fill and an open folder for the current directory. Respect system selection colors and reduced motion. Distinguish focus from drop targets. Toolbar Reveal opens the sidebar, expands ancestors and focuses the row in view (root shortcut for `/`) without navigating.

Use adjacent, disjoint 32px-high navigation and menu buttons for pointer, keyboard and touch. Include padding and badges in the native navigation target. Only Sidebar sets Files width. Avoid outer scrolling.

Manage Redi favorites in its picker. Transcript/list menus follow [working directory navigation](flower-working-directory-navigation.md).

## Compatibility
Runtime epoch 69 requires authenticated resource and Desktop route allowlist, independent of Floret APIs/schema, chat lifecycle, file rights and Runtime Service version.

# Boundaries

Redeven owns this personal navigation metadata.

# Evidence

- redeven:internal/directoryfavorites/store.go

- redeven:internal/directoryfavorites/store_test.go

- redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserQuickAccess.browser.test.tsx
- redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.navigation.browser.test.tsx
