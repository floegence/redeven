---
type: UI Contract
title: Dialog content placement
tags: [ui, dialogs, accessibility, desktop]
lifecycle: contract
reviewed_at: "2026-12-08"
---
# Summary

Published Floe owns Dialog structure. Redeven supplies localized content and actions. Floe Webapp 0.84.0 removed `description` from `Dialog` and `ConfirmDialog`. Global dialogs and drawers reserve the visible application header before sizing their bodies.

# Contract

Env Settings shares one background across navigation, content and the category header with Close. Backdrop dismissal uses Floe’s topmost modal and retained close. Limit generic refresh to categories using its reader. Place resource refresh by its selector. Back navigates.

Each category scrolls once without standalone wrappers or nested rails. Keep category titles in the header and subgroup titles in the body. Floe heading APIs preserve accessible names, metadata and actions without broad CSS or empty toolbars. See [runtime settings](runtime-settings.md). Preserve app connections, processes and windows.

## Header-safe bounds

Override Floe’s inline top padding once in shared CSS. Reserve the larger native Desktop titlebar or visible shell header plus top safe inset, then Floe’s gap. Floe owns viewport, keyboard, other insets, maximum height, focus and dismissal. Avoid per-dialog subtraction and oversized minima.

Compact height includes divider. Other headers reserve `h-10` plus 1px border. Exclude headerless mobile, inactive KeepAlive, local dialogs and Workbench confirmations. Keep drawers edge-attached.

Scroll bodies with header, Close and footer reachable. Use Dialog for Redi settings, nested editors and rename. Preserve [page-loading continuity](page-loading-continuity.md#page-continuity).

Floe owns height observation, animation and reduced motion. Its default stable gutter prevents width changes across scroll thresholds. Custom scroll layouts keep full width.

# Boundaries

Headers and title JSX show identity and controls only. Put guidance in Dialog body. No hidden descriptions or subtitles.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/primitives/EnvAppModal.tsx`
- `redeven:internal/envapp/ui_src/src/styles/dialogHeaderBounds.browser.test.tsx`
