---
type: UI Contract
title: Absolute filesystem directory selection
tags: [ui, filesystem, flower, spaces, workbench]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Floe owns picker navigation/validity/request lifetime; Redeven supplies authoritative path context/connection/locales/form. Existing browse/cache owner shows only visited target's snapshot while verifying. Uncached targets preserve readable listing with separate pending intent.

# Contract

## Absolute paths and runtime authority
Floe DirectoryPicker, DirectoryInput and file pickers own navigation, validity and request lifetime. Redeven supplies runtime paths, connection, i18n and form state. [Filesystem policy](../security/permission-policy-and-filesystem-scope.md) reauthorizes operations regardless of Home, Root or context.

## Navigation state and failures
Own directory, entries, input, hidden switch and validity per picker. Fence stale replies. Use parsePickerPath/formatPickerPath without prefixing absolute paths. Declare Workbench local-scroll on real viewports. Leave modal, focus and keyboard to host/Floe.

## Live language changes
Translate Home/Root in place without replacing drafts/selection or reloading authority; Desktop/Env App share the adapter.

## Product presentations
Project dialogs use Files single-line breadcrumbs. Fit root, current and nearest ancestors. Ellipsis scrolls omitted paths and delegates absolute selection to Floe alongside edits, favorites, validity and confirmation. Directory footer has actions only. Files keep selection summary.

Keep listing and one dismissible, input-linked notice with full selectable path, copy and recovery. Without listing use bounded card. Wrap/reflow at scale. Separate syntax/cancellation feedback. Editing clears invalid input only. Retry retains focus and geometry through failure.

Current clicks do not reload; pending duplicates share a request. Unverified cached destinations still verify/commit. Superseded reads release queue immediately and cannot alter content/persistence/recovery. Manual/hidden-path changes verify first.

Reveal each changed tree destination once per visible container; revalidation cannot repeat scrollIntoView or undo user scroll. Pointer navigation keeps row anchor; selection typography/geometry never transitions.

## Creating a child directory
Floe owns New folder in an anchored nonmodal popup with parent, name, actions, focus, Enter and stale request handling. Avoid backdrop/resize. Idle Escape, Cancel or outside click closes popup alone. Retain failed name/error. Shared authenticated Flower/DirectoryInput/Env callback accepts one child only. Refresh parent on success. Enter/confirm explicitly. Picker cancel preserves draft and submitted work.

Use nonrecursive Env filesystem RPC/invalidation or exact Desktop POST `/_redeven_proxy/api/fs/mkdir` (compatibility epoch 70, upgrade older peers). Share filesystem/scope/Git mutation owners. Require write session, strict fields and existing parent. Preserve entries. Inspect unknown effects without synthetic lists or auto-retry. Translate errors in all ten locales. Gateway/Floret/schema stay independent.

## Shared directory favorites
[Favorites](directory-favorites.md) owns scoped persistence/refresh/failures; shortcut views cannot confirm an old selection.

# Boundaries

Form validation conveys current intent only. Runtime checks access on execution.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/pages/ProjectFiles.browser.test.tsx` covers hidden ancestors, Escape, selection and confirmation at phone widths.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.localization.browser.test.tsx` - Tests.
- `redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.tsx` - Source.

- redeven:internal/envapp/ui_src/src/ui/FlowerSurface.directoryPicker.test.shared.tsx — creation, explicit confirmation, failed-name retention and canceled draft preservation.
