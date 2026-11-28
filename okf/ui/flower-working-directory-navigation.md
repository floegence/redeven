---
type: UI Contract
title: Flower working directory navigation
tags: [ui, flower, filesystem, terminal, workbench]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Flower owns draft/thread directory intent; Env App destination navigation. The [conversation sidebar](flower-thread-sidebar.md#directory-view) can start a new draft from a listed directory. Private thread-directory actions open temporary files in the conversation file panel; external directory menus retain folder, terminal and copy actions.

# Contract

[Directory selection](filesystem-picker-navigation.md) owns validation; this contract owns entry points and destinations.

## Header and new-conversation entry points
The full-page header has a borderless folder/name browse button for external working directories; private directories use conversation file actions. New-conversation welcome selects the draft directory without persistent full-path secondary text. Picker confirmation remembers a validated real directory; the adjacent accessible × explicitly clears the choice and remembers temporary-workspace mode. Both controls remain visible on mobile. Browsing, cancellation, suggestions and destination navigation never write it; created-thread directories remain immutable.

For ordinary chats an omitted `working_dir` inherits the remembered choice. An explicit empty value overrides it; clearing the picker persists that choice across restart. Without a choice the draft shows “None selected” and has no browsing root. A created chat exposes its actual `working_dir`: the selected directory, or its own scratch. `project_dir` is the grouping identity, not permission. Existing chats keep their original cwd. Private directory actions open authorized task files. Sidebar group actions supply a draft-only override without changing preferences.

## Directory and menu ownership
Right-click captures its row's thread/directory without loading, selecting or acknowledging it. Updates cannot retarget actions; handled child events cannot open outer menus. Copy/cancel restores valid triggers without scrolling.

They never expose directory Favorite or Unfavorite actions; thread pinning remains a separate conversation action. Directory favorites belong to filesystem surfaces and the directory picker.

Menu actions use concise localized verbs without repeating the conversation or working-directory context: "Reference", "Copy ID", "Open folder", "Open terminal", "Copy path", "Copy", "Pin"/"Unpin", "Stop", and "Delete". The directory section retains its target path; permission explanations and deletion confirmations stay explicit. Env App and Desktop share the same labels in every shipped locale.

Directory actions retain real icons and aligned labels. Their current labels fit one line in every shipped locale; longer future labels can wrap within the menu instead of introducing horizontal scrolling. Browser visual acceptance uses the published icons and floating layer.

## Destination behavior
Activity Files reuses its singleton window/geometry; Terminal creates a new session. Workbench creates the matching widget. Request IDs, lazy loading, terminal admission and layout persistence retain ownership. Thread actions carry ThreadID; directory-group actions carry the captured project path, not a representative thread. A draft alone cannot start a terminal.

## Availability and recovery
Browsing and Terminal availability are separate. Disabled reasons/errors are explicit; rejected terminal paths cannot silently fall back to Home. Existing transport, process, authorization and persistence owners remain; Flower adds no queue, lifecycle mirror or retry owner.

# Boundaries

Directory callbacks express product navigation, not file-action authorization or AI execution.

[Surface lifecycle](workbench-composition.md#surface-lifetime), [terminal interaction](workbench-terminal-interaction.md) and [Activity companion](flower-activity-companion.md#companion) own destination placement and retained product state.

# Evidence

- `redeven:internal/flower_ui/src/threads/FlowerThreadList.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.directoryMenus.browser.test.tsx` - Tests.
