---
type: UI Contract
title: Redi working directory navigation
tags: [ui, flower, filesystem, terminal, workbench]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Redi tracks draft/thread directories. Env App opens external folders, terminals and copy actions. Private paths open authorized temporary files in conversation. [Sidebar](flower-thread-sidebar.md#directory-view) can override one draft independently of preferences.

# Contract

[Directory selection](filesystem-picker-navigation.md) owns validation.

## Header and new-conversation entry points
Use borderless folder/name button for external paths in full headers. Welcome shows picker and accessible × even on mobile. Hide persistent path. Remember real directories on confirmation only. Clear persists temporary mode across restart.

Missing `working_dir` inherits ordinary chat preference, explicit empty overrides. Show “None selected” without browsing root. Freeze created cwd to selected directory or own scratch. `project_dir` only groups.

## Directory and menu ownership
Right-click captures thread/directory without loading, selection or acknowledgement. Block retargeting/nested propagation. Copy/cancel refocuses valid trigger without scroll.

Pin threads here, favorite paths in Files/picker.

Share localized “Reference”, “Copy ID”, “Open folder”, “Open terminal”, “Copy path”, “Copy”, “Pin”/“Unpin”, “Stop” and “Delete”. Show target path, permission reasons and deletion confirmation.

Align published icons/labels. Verify one line in actual floating layer across locales. Allow future wrapping.

## Destination behavior
Reuse Activity Files window/geometry or start new Terminal. Create matching Workbench widget. Preserve request IDs, lazy loading, admission and persistence. Pass ThreadID or captured group path. Drafts cannot launch terminals.

## Availability and recovery
Check browse and terminal independently. Explain failures/disabled actions. Never substitute Home. Reuse transport, process, access and persistence without local queues, mirrors or retries.

# Boundaries

Callbacks navigate only. They authorize no files or AI execution.

[Surface lifecycle](workbench-composition.md#surface-lifetime), [terminal interaction](workbench-terminal-interaction.md) and [companion](flower-activity-companion.md#companion) own placement and retention.

# Evidence

- `redeven:internal/flower_ui/src/threads/FlowerThreadList.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.directoryMenus.browser.test.tsx` - Tests.
