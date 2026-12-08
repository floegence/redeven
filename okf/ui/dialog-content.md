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

Custom headers and title JSX must not recreate the removed explanatory subtitle.

The Env Settings header contains category navigation and close in one row, using the same background as navigation and content. Env Settings permits backdrop dismissal through Floe's topmost-modal behavior and its existing retained close path. Generic read refresh belongs there only for categories using that owner; domain resource refresh belongs beside its selector. A category root never uses Back as a disguised close action. Embedded settings supply section content and one category scroll owner; standalone page wrappers and nested navigation rails must not be copied into the modal. See [runtime settings](runtime-settings.md) for the exact feature boundary.

The category title appears in the header only; body headings distinguish actual subgroups. Embedded page sections use Floe's public heading visibility API while retaining accessible identity and meaningful metadata/actions. Do not hide headings through broad CSS rules or replace them with empty toolbar spacing.

This contract changes no application connection, process, or window lifecycle.

## Header-safe bounds

The shared Redeven stylesheet applies the larger of the native
Desktop titlebar and Floe's visible shell top bar plus its top safe inset, followed
by the published presentation gap. Floe owns the visible viewport, keyboard
response, remaining safe edges, panel maximum height, focus and dismissal. The
single product top-padding override is intentional because the published Dialog
sets that padding inline. Do not reintroduce per-dialog viewport subtraction or
minimum heights that can overflow short windows.

The compact desktop shell header includes its divider in the native height. Other
visible shell headers reserve Floe's `h-10` content plus its one-pixel border. A
headerless mobile shell adds no phantom header; inactive KeepAlive views do not
count as visible headers. Surface-local dialogs and Workbench window confirmations
stay within their existing host below the shell header without subtracting it a
second time. Side drawers keep their edge-attached presentation.

Headers, close controls and footer actions remain reachable while long content
scrolls inside the body. Flower settings, nested editors and conversation rename
use the published Dialog. Preserve the bounded loading geometry defined in
[page-loading continuity](page-loading-continuity.md#page-continuity).

Published Floe reserves a stable scrollbar gutter when the default Dialog body
owns scrolling. Panel and body widths stay fixed as content crosses the scrolling
threshold during the existing smooth height transition. Custom layouts that
replace body scrolling retain their full width without an empty gutter. Floe
continues to own height observation, animation and reduced-motion behavior.

# Boundaries

Headers contain identity and controls only. Missing guidance must be repaired in the body through the shared Dialog contract; a custom header, hidden description or restored subtitle is not a recovery path.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/primitives/EnvAppModal.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/styles/dialogHeaderBounds.browser.test.tsx` - Tests.
