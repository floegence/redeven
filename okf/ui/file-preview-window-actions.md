---
type: UI Contract
title: File preview actions and dismissal
tags: [ui, files, preview, floating-windows, selection]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Redeven owns preview actions,drafts and immediate cancellation; Floe owns tabs/titlebar/presence. One controller per file preserves selected documents and edits across tab/window changes. Retained presentation during exit grants no read/write authority. Separate previews use existing authorization and read-only renderers.

# Contract

## Window actions

Activity opens and reactivates the floating file preview with focus unless `focus: false`. Floe handles Escape within the focused window after nested controls. An accepted window close restores the latest available opener without scrolling or overriding a new focus destination. Tab switches and canceled closes keep focus inside. Mobile Dialog manages its own focus.

Use published titleContent/WindowTabs/headerActions. Tabs are closeable and sortable, not drag/maximize grips. Keep focus/full-name tooltip; Alt+Shift+Left/Right sorts, Escape cancels; Arrow/Home/End/Delete remain tab-local. Preserve document/iframe/selection through sorting. Header owns Ask/More/window controls; More owns file actions.

Normalize path to one controller; reopen selects without reading again. RetainedPanel keeps inactive documents/drafts/scroll hidden, inert and ARIA-hidden, media paused. Loading/error/Retry are tab-local. Close active to neighbor, last to window close; closing inactive preserves selection. Review every unsaved draft on whole-window close; pending save blocks discard. Attachment identities and inspector/widget/back owners are separate. [Downloads](../ai/flower-task-files.md#downloads-and-panel) retain source/draft mapping. PDF.js edits use Unicode/NeedAppearances, no replacement font. Live links resolve current objects; snapshots keep original bytes.

## Ask Flower context

One active-file reader covers frame/titlebar/portals. Freeze identity/selection before focus (buttons on pointerdown; Floe owns Shadow DOM/menu gestures). No selection means file only; preview/editor can attach explicit text snapshot with path, indentation, endings and unsaved state; Files remains path-only. Monaco reads model selection, not hidden input. Live file never replaces captured text. Standalone read-only shares exact intent/anchor.

## Separate preview

More opens the saved active file separately, preserving original. Busy/loading disables; dirty requires explicit save, never auto-discard. Attachments have no filesystem action. Child renders read-only with local Ask/Find/Copy/Download/Retry. Preserve iframe/input on canceled or failed Ask; only explicit screenshots and one companion in invoking renderer. No shell shortcuts.

Authorized HTML links open a native preview or browser history entry. `window=file-preview&path` uses normal auth/sandbox, no URL credentials; ambiguous identity reads nothing. Browser opens on gesture with opener cleared; blocked opens do not replay. Native IPC validates bounded absolute path and trusted live main frame; derive URL/partition. Dedupe session+path by focus. Close retires child, session shutdown closes children. Never fall back to browser on native failure.

## Preview retirement

Source citations carry a transient line, column, range or document heading. Activity, Workbench and separate windows preserve file identity across locations. A validated fragment on the standalone route updates a live document. Markdown source lines open a read-only source view. A cross-file heading opens the rendered document.

Accepted close immediately fences reads/edit/retry while inert title/document/resources survive exit. Release on unmount; tab switch isn't close. Reopen reverses same presence, stale release cannot clear new content. Files close restores focus immediately while retaining inert presentation and retiring detached results. No extra timers, probes or blank iframe; underlying input never awaits animation. 1,000 entries/five cycles require frames under 50 ms.

# Boundaries

Body owns loading/errors; [rendering](file-preview-viewport-and-rendering.md) owns geometry. No discard/presence bypass. Controller owns requests/focus,host only presentation; compositor fixtures do not certify every display/installer.

# Evidence

FilePreviewWorkspace/AttachmentPreviewTabs/TurnLauncher.preview and built check-{office-preview,file-preview-continuity,file-preview-popout} cover both hosts. check-ask-flower-previews.mjs --desktop-bundle <path> --output <dir> (or focused --binary) verifies actual selection/focus/canonical-provider context/file-tool replies. Private assets remain outside Git.
