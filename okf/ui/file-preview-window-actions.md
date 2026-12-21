---
type: UI Contract
title: File preview actions and dismissal
tags: [ui, files, preview, floating-windows, selection]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Redeven owns preview actions, drafts and immediate cancellation. Floe manages tabs, title bar and presence. Preserve selection and edits across tab/window changes. Retired presentations lose read/write access. Separate previews use authorized read-only renderers.

# Contract

## Window actions

Focus on Activity open/reactivation unless `focus: false`. Floe handles Escape after nested controls. Close restores latest opener without scrolling or overriding newer focus. Switch/cancel keeps focus inside. Mobile Dialog owns focus.

Use titleContent/WindowTabs/headerActions. Keep sortable, closable tabs separate from drag/maximize grips. Preserve focus, full-name tooltip, document, iframe and selection. Alt+Shift+Left/Right sorts, Escape cancels. Arrow/Home/End/Delete stay local. Header owns Ask/More/window controls, More owns file actions.

Reopen normalized paths without rereading. RetainedPanel keeps inactive drafts, scroll and documents inert and hidden from assistive tech. Pause media. Keep load/errors/Retry local. Close selects a neighbor only for active tabs. Close empty windows. Review all dirty drafts on window close. Pending saves block discard. Separate attachment, inspector, widget and Back owners. [Downloads](../ai/flower-task-files.md#downloads-and-panel) preserve source/draft mapping. PDF.js uses Unicode/NeedAppearances without font substitution. Resolve live links afresh and retain snapshot bytes.

## Ask Redi context

One active reader spans frame, title and portals. Freeze identity/selection before focus on pointerdown or Floe Shadow DOM/menu gesture. Attach path alone in Files or without selection. Preview/editor may include literal selection, indentation, endings and dirty state. Use Monaco model. Standalone shares intent/anchor. Preserve snapshots.

## Separate preview

More opens the saved file separately without changing the original. Disable while busy/loading. Require explicit save if dirty. Attachments lack filesystem actions. Child is read-only with local Ask/Find/Copy/Download/Retry. Failed or canceled Ask preserves iframe/input. Only explicit screenshots and one companion per invoking renderer. No shell shortcuts.

Authorized HTML links open native preview or browser history. `window=file-preview&path` uses standard auth/sandbox. No URL credentials or ambiguous reads. Browser requires gesture, clears opener and never replays blocked opens. Native IPC checks bounded absolute path and trusted live main frame, derives URL/partition and focuses existing session+path. Retire closed children and close all on session shutdown. No browser fallback.

## Preview retirement

Carry citation line/column/range/heading across hosts without changing identity. Standalone fragments update live documents. Markdown lines open read-only source, cross-file headings rendered content.

Close retires reads/edit/Retry and restores Files focus immediately. Keep content inert until unmount. Reopen reverses presence and fences stale release. Tab switches retain access. No timers, probes, blank iframe or input lag. Require <50 ms frames for 1,000 entries/five cycles.

# Boundaries

Body owns load/errors, [rendering](file-preview-viewport-and-rendering.md) geometry, controller requests/focus and host presentation. Keep discard/presence guards. Test displays/installers separately from compositor.

# Evidence

FilePreviewWorkspace/AttachmentPreviewTabs/TurnLauncher.preview and built check-{office-preview,file-preview-continuity,file-preview-popout} cover both hosts. check-ask-flower-previews.mjs --desktop-bundle <path> --output <dir> (or focused --binary) verifies selection/focus/canonical-provider context/file-tool replies. Keep private assets outside Git.
