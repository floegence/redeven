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

Focus on Activity open/reactivation unless `focus: false`. Floe handles focused Escape after nested controls. Accepted close restores latest available opener without scroll or overriding newer focus. Switch/cancel retains focus inside. Mobile Dialog owns focus.

Use published titleContent/WindowTabs/headerActions. Tabs are closeable and sortable, not drag/maximize grips. Keep focus/full-name tooltip; Alt+Shift+Left/Right sorts, Escape cancels; Arrow/Home/End/Delete remain tab-local. Preserve document/iframe/selection through sorting. Header owns Ask/More/window controls; More owns file actions.

Deduplicate by normalized path without rereading on reopen. RetainedPanel hides inactive drafts, scroll and documents inertly from users and assistive tech. Pause media. Keep load/errors/Retry local. Closing selects neighbor or closes empty window. Preserve selection on inactive close. Review all unsaved drafts on window close. Pending saves block discard. Separate attachment, inspector, widget and Back owners. [Downloads](../ai/flower-task-files.md#downloads-and-panel) preserve source/draft mapping. PDF.js uses Unicode/NeedAppearances without font substitution. Resolve live links currently and retain snapshot bytes.

## Ask Flower context

One active reader spans frame, title and portals. Freeze identity/selection before focus on pointerdown or Floe Shadow DOM/menu gesture. Attach path alone in Files or absent selection. Preview/editor may add literal selection with indentation, endings and dirty state. Use Monaco model. Standalone shares intent/anchor. Never replace snapshot with live content.

## Separate preview

More opens the saved active file separately, preserving original. Busy/loading disables; dirty requires explicit save, never auto-discard. Attachments have no filesystem action. Child renders read-only with local Ask/Find/Copy/Download/Retry. Preserve iframe/input on canceled or failed Ask; only explicit screenshots and one companion in invoking renderer. No shell shortcuts.

Authorized HTML links open a native preview or browser history entry. `window=file-preview&path` uses normal auth/sandbox, no URL credentials; ambiguous identity reads nothing. Browser opens on gesture with opener cleared; blocked opens do not replay. Native IPC validates bounded absolute path and trusted live main frame; derive URL/partition. Dedupe session+path by focus. Close retires child, session shutdown closes children. Never fall back to browser on native failure.

## Preview retirement

Carry transient citation line/column/range/heading across hosts without changing file identity. Valid standalone fragments update live documents. Markdown lines open read-only source, cross-file headings rendered content.

Accepted close immediately retires reads/edit/Retry and restores Files focus. Keep inert content until unmount. Reopen reverses presence and fences stale release. Tab switch retains access. Avoid timers, probes, blank iframe or input delay. Require <50 ms frames for 1,000 entries/five cycles.

# Boundaries

Body owns load/errors, [rendering](file-preview-viewport-and-rendering.md) geometry, controller requests/focus and host presentation. Preserve discard/presence guards. Compositor fixtures alone cannot certify displays/installers.

# Evidence

FilePreviewWorkspace/AttachmentPreviewTabs/TurnLauncher.preview and built check-{office-preview,file-preview-continuity,file-preview-popout} cover both hosts. check-ask-flower-previews.mjs --desktop-bundle <path> --output <dir> (or focused --binary) verifies actual selection/focus/canonical-provider context/file-tool replies. Private assets remain outside Git.
