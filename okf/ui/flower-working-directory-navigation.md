---
type: UI Contract
title: Flower working directory navigation
tags: [ui, flower, filesystem, terminal, workbench]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Flower owns draft/thread directory intent; Env App destination navigation. The [conversation sidebar](flower-thread-sidebar.md#directory-view) can start a new draft from a listed directory. Private thread-directory actions open temporary files in the conversation file panel; external directory menus retain folder, terminal and copy actions.

# Contract

[Directory selection](filesystem-picker-navigation.md) owns validation; this contract owns entry points and destinations.

## Header and new-conversation entry points
The full-page header has a borderless folder/name browse button for external working directories; private directories use conversation file actions. New-conversation welcome selects the draft directory without persistent full-path secondary text. Picker confirmation remembers a validated real directory; the adjacent accessible × explicitly clears the choice and remembers temporary-workspace mode. Both controls remain visible on mobile. Browsing, cancellation, suggestions and destination navigation never write it; created-thread directories remain immutable.

New chats inherit the last choice until the user changes or clears it. Omitted `working_dir` inherits the personal preference; an explicit empty string overrides it and selects no project. With no prior choice, there is also no project. Every new thread uses its own scratch as cwd, independently of the selected project. HTTP, plugin and one-shot launch preparation preserve this distinction. Persist the project choice, including empty; `project_dir` exposes it separately from actual `working_dir` and `thread_workspace`. The empty draft shows the localized Temporary workspace label; sidebar grouping uses project identity and shares one no-project group. Private directory actions open authorized task files; Fork gets its own scratch. Sidebar directory-group actions supply a draft-only override and never change personal preferences.

## Directory and menu ownership
Right-click captures its row's thread/directory without loading, selecting or acknowledging it. Updates cannot retarget actions; handled child events cannot open outer menus. Copy/cancel restores valid triggers without scrolling.

They never expose directory Favorite or Unfavorite actions; thread pinning remains a separate conversation action. Directory favorites belong to filesystem surfaces and the directory picker.

Menu actions use concise localized verbs without repeating the conversation or working-directory context: "Reference", "Copy ID", "Open folder", "Open terminal", "Copy path", "Copy", "Pin"/"Unpin", "Stop", and "Delete". The directory section retains its target path; permission explanations and deletion confirmations stay explicit. Env App and Desktop share the same labels in every shipped locale.

Directory actions retain real icons and aligned labels. Their current labels fit one line in every shipped locale; longer future labels can wrap within the menu instead of introducing horizontal scrolling. Browser visual acceptance uses the published icons and floating layer.

## Destination behavior
Activity Files reuses its singleton window/geometry; Terminal creates a new session. Workbench creates the matching widget. Request IDs, lazy loading, terminal admission and layout persistence retain ownership. Created-thread browsing includes ThreadID; menu/terminal actions require it.

## Availability and recovery
Browsing and Terminal availability are separate. Disabled reasons/errors are explicit; rejected terminal paths cannot silently fall back to Home. Existing transport, process, authorization and persistence owners remain; Flower adds no queue, lifecycle mirror or retry owner.

# Boundaries

Directory callbacks express product navigation, not file-action authorization or AI execution.

[Surface lifecycle](workbench-composition.md#surface-lifetime), [terminal interaction](workbench-terminal-interaction.md) and [Activity companion](flower-activity-companion.md#companion) own destination placement and retained product state.

# Evidence

- `redeven:internal/flower_ui/src/threads/FlowerThreadList.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.directoryMenus.browser.test.tsx` - Tests.
