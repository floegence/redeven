---
type: UI Contract
title: Absolute filesystem directory selection
tags: [ui, filesystem, flower, spaces, workbench]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Floe owns picker navigation, validity and request lifetime. Redeven supplies authoritative paths, connection, locales and form state. Show only the target’s cached snapshot during verification. For uncached targets keep the listing readable with separate pending intent.

# Contract

## Absolute paths and runtime authority
For DirectoryPicker, DirectoryInput and file pickers, [Filesystem policy](../security/permission-policy-and-filesystem-scope.md) reauthorizes every operation.

## Navigation state and failures
Scope directory, entries, input, hidden switch and validity per picker. Fence replies. Use parsePickerPath/formatPickerPath without prefixing absolute paths. Declare actual Workbench scrollports. Host/Floe own modal, focus and keys.

## Live language changes
Desktop/Env share Home/Root translation in place, retaining drafts, selection and authority.

## Product presentations
Project dialogs use Files single-line breadcrumbs. Fit root, current and nearest ancestors. Ellipsis scrolls omitted paths. Floe owns absolute selection, edits, favorites, validity and confirmation. Directory footer shows only actions. Files keep selection summary.

Keep listing plus one dismissible input-linked notice with selectable full path, copy and recovery. Without listing show a bounded card. Reflow at scale. Separate syntax/cancellation messages. Editing clears only invalid input. Retry preserves focus and geometry.

Ignore current clicks and share pending reads. Verify cached targets before commit and manual/hidden paths before display. Superseded reads immediately release the queue and cannot affect content, persistence or recovery.

Reveal changed tree targets once per visible container. Revalidation avoids repeated scrollIntoView. Pointer navigation keeps row anchor. Selection never animates typography or geometry.

## Creating a child directory
Floe owns anchored nonmodal New folder, parent, name, focus, actions, Enter and stale requests. No backdrop or resize. Idle Escape, Cancel or outside click closes only the popup. Retain name/error on failure. Shared authenticated Redi/DirectoryInput/Env callback accepts one child. Refresh parent on success. Enter/confirm explicitly. Picker cancel preserves draft and submitted work.

Use nonrecursive Env filesystem RPC/invalidation or Desktop POST `/_redeven_proxy/api/fs/mkdir` (epoch 70, upgrade older peers). Share filesystem/scope/Git mutation owners. Require write session, strict fields and existing parent. Preserve entries. Inspect uncertainty without synthesis or retry. Localize errors in ten locales. Keep Gateway/Floret/schema independent.

## Shared directory favorites
[Favorites](directory-favorites.md) owns persistence, refresh and errors. Shortcuts cannot confirm stale selection.

# Boundaries

Form validation conveys current intent only. Runtime checks access on execution.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/pages/ProjectFiles.browser.test.tsx` - Phone breadcrumbs, Escape and confirmation.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.localization.browser.test.tsx`
- `redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.tsx`

- redeven:internal/envapp/ui_src/src/ui/FlowerSurface.directoryPicker.test.shared.tsx — creation, confirmation, failure and cancel.
