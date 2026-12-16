---
type: UI Contract
title: Flower working directory navigation
tags: [ui, flower, filesystem, terminal, workbench]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Flower tracks draft and thread directories. Env App routes folder, terminal and copy actions for external paths. Private paths open authorized temporary files in the conversation panel. The [conversation sidebar](flower-thread-sidebar.md#directory-view) can override the directory for one new draft independently of preferences.

# Contract

[Directory selection](filesystem-picker-navigation.md) owns validation.

## Header and new-conversation entry points
Use a borderless folder/name button for external paths in full-page headers. Welcome shows picker and accessible × even on mobile without persistent full path. Only confirmation remembers a real directory. Clear persists temporary-workspace mode across restart.

Ordinary chats inherit the remembered choice on missing `working_dir`. Explicit empty overrides it. Without selection show “None selected” and no browsing root. Created chats keep immutable cwd (selected directory or own scratch). `project_dir` groups only.

## Directory and menu ownership
Right-click captures thread/directory without loading, selecting or acknowledging. Prevent retargeting and nested menu propagation. Copy/cancel restores valid trigger focus without scrolling.

Keep thread pinning here and favorites in filesystem surfaces/picker.

Localize “Reference”, “Copy ID”, “Open folder”, “Open terminal”, “Copy path”, “Copy”, “Pin”/“Unpin”, “Stop” and “Delete” identically across hosts. Keep target path, permission reasons and deletion confirmation explicit.

Align published icons and labels. Check one-line fit in every shipped locale with real floating layer. Allow future labels to wrap.

## Destination behavior
Reuse Activity Files window/geometry or start a new Terminal session. Create matching Workbench widget. Preserve request IDs, lazy loading, admission and persistence. Pass ThreadID for threads and captured project path for groups. Drafts cannot start terminals.

## Availability and recovery
Check browse and terminal separately. Explain errors and disabled actions. Never substitute Home. Reuse transport, process, access and persistence without local queues, mirrors or retries.

# Boundaries

Directory callbacks express product navigation, not file-action authorization or AI execution.

[Surface lifecycle](workbench-composition.md#surface-lifetime), [terminal interaction](workbench-terminal-interaction.md) and [Activity companion](flower-activity-companion.md#companion) own destination placement and retained product state.

# Evidence

- `redeven:internal/flower_ui/src/threads/FlowerThreadList.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.directoryMenus.browser.test.tsx` - Tests.
