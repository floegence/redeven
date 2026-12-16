---
type: UI Contract
title: Dialog content placement
tags: [ui, dialogs, accessibility, desktop]
lifecycle: contract
reviewed_at: "2026-12-08"
---
# Summary

Published Floe owns Dialog structure; Redeven supplies localized content/actions. Floe Webapp 0.84.0 removes the ambiguous `description` parameter from `Dialog` and `ConfirmDialog`. Global dialogs and drawers reserve the visible application header before allocating their body height.

# Contract

Env Settings shares one background across navigation, content and a single header row with category navigation and Close. Route backdrop dismissal through Floe's topmost modal and retained close. Show generic refresh only for categories using that reader. Place resource refresh by its selector. Reserve Back for navigation.

Embed sections with one category scroll owner, omitting standalone wrappers and nested rails. Show category title only in header and actual subgroup titles in body. Use Floe heading visibility APIs to preserve accessible identity, metadata and actions without broad CSS or empty toolbars. See [runtime settings](runtime-settings.md). Application connections, processes and windows retain their lifecycles.

## Header-safe bounds

Redeven overrides Floe's inline top padding once in shared CSS. Reserve the greater of native Desktop titlebar or visible Floe shell header plus top safe inset, then the published gap. Floe owns visible viewport, keyboard response, other insets, panel maximum height, focus and dismissal. Avoid per-dialog subtraction and overflowing minimum heights.

Compact desktop height includes the divider. Other visible headers reserve `h-10` plus one border pixel. Exclude headerless mobile and inactive KeepAlive headers. Surface-local dialogs and Workbench confirmations already sit below the header. Keep side drawers edge-attached.

Scroll long bodies with headers, Close and footer actions reachable. Use published Dialog for Flower settings, nested editors and conversation rename. Preserve bounded [page-loading continuity](page-loading-continuity.md#page-continuity).

Floe owns height observation, animation and reduced motion. Its default scrolling body reserves a stable gutter to keep panel and body widths fixed across scroll thresholds during smooth transitions. Custom scroll layouts retain full width.

# Boundaries

Headers and title JSX contain identity and controls only. Put guidance in the shared Dialog body, excluding hidden descriptions and subtitles.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/primitives/EnvAppModal.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/styles/dialogHeaderBounds.browser.test.tsx` - Tests.
