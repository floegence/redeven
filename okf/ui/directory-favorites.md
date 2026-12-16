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
Before readiness Runtime opens apps/filesystem/directory-favorites.sqlite via sqliteutil. Initialize schema v1 atomically. Verify tables, objects and records, rejecting unsupported or future schemas before writable open. Close with Code App.

No ten-item cap, auto-deletion, move tracking, grouping or custom names.

## Client ownership and interaction
The in-memory client offers Retry on load failure and retains paths on failed refresh.

Retain root labels and permission badges. Stack Home and Computer when narrow. Show ordered basenames, adding parents for duplicates or wider rows. Use absolute paths for accessible names and tooltips.

The heading collapses favorites or becomes a full-path filter. Keep roots visible. Size short lists naturally and scroll long ones independently of roots and tree. Filtering preserves viewport height and restores scroll on clear. Refresh preserves rows, focus and query. Arrow/Home/End reveals local targets even in scaled Workbench. Menus retain captured directory and published focus behavior.

Accent and check only the exact active shortcut. Fill selected bookmarks solidly and roots lightly. Show pending intent and busy state immediately, progress icon after 150ms. Only displayed paths claim current-page semantics. Selection and hover preserve label geometry.

Start the tree directly below the divider. Mark current directory with row fill and open folder, never a stripe. Respect system selection colors and reduced motion. Distinguish focus and drop targets. Toolbar Reveal opens sidebar, expands ancestors, scrolls and focuses the row (root shortcut for `/`) without navigating.

Use a 32px-high native navigation button covering padding and badges alongside a trailing 32px menu button. Keep targets adjacent and disjoint across pointer, keyboard and touch. Published Sidebar alone controls Files width. Avoid outer scrolling.

Manage Flower favorites in its directory picker. Transcript and thread-list menus follow [working directory navigation](flower-working-directory-navigation.md) only.

## Compatibility
Since Runtime epoch 69 require authenticated resource and Desktop route allowlist, independent of Floret APIs/schema, chat lifecycle, file permissions and Runtime Service version.

# Boundaries

Redeven owns this personal navigation metadata.

# Evidence

- redeven:internal/directoryfavorites/store.go

- redeven:internal/directoryfavorites/store_test.go

- redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserQuickAccess.browser.test.tsx
- redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.navigation.browser.test.tsx
