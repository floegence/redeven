---
type: UI Contract
title: File preview actions and dismissal
tags: [ui, files, preview, floating-windows, selection]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Redeven owns preview actions,drafts and immediate cancellation; Floe owns tabs/titlebar/presence. One controller per file preserves selected documents and edits across tab/window changes. Retained presentation during exit grants no read/write authority. Separate previews use existing authorization and read-only renderers.

# Contract

## Window actions

Published titleContent/WindowTabs/headerActions provide one title or scrollable closeable tabs. Tabs are neither drag nor maximize targets; blank header/grip/separators remain. Keep portal input, nonselectable labels, visible focus/full-name tooltip. Alt+Shift+Left/Right sorts, Escape cancels; Arrow/Home/End/Delete stay local. Preserve DOM, iframe and selection through sorting; commit on release, cancel restores, reduced motion skips settle. Header keeps Ask Flower/More/window controls; More owns Find/Copy path/Edit/Save/Discard/Download, no path row.

Normalize filesystem path to one controller; reopen selects without reread. Floe RetainedPanel keeps layout, drafts and scroll while inactive hidden/inert/ARIA-hidden, with paused media. Loading/error/Retry per tab. Closing inactive leaves selection, active selects neighbor, last closes. Whole-window close reviews all unsaved drafts; cancel preserves and pending save blocks discard. Attachments key source identity with independent loading/cancel/URL; inspectors/widgets/file-back retain separate owners.

Body starts below header except sync notices; keys cannot reach canvas/shell. FilePreviewActions owns feedback and availability. [Downloads](../ai/flower-task-files.md#downloads-and-panel) retain source/draft mapping. PDF.js edits use Unicode/NeedAppearances without replacement-font embedding. Live links resolve current objects, snapshots keep bytes, failures offer Retry/Open parent.

## Ask Flower context

One active-file reader covers frame/titlebar/portals. Freeze identity/selection before focus (buttons on pointerdown; Floe owns Shadow DOM/menu gestures). No selection means file only; preview/editor can attach explicit text snapshot with path, indentation, endings and unsaved state; Files remains path-only. Monaco reads model selection, not hidden input. Live file never replaces captured text. Standalone read-only shares exact intent/anchor.

## Separate preview

More opens saved active filesystem file natively or in browser; busy/loading disables, dirty asks to save first. No autosave/discard or attachment filesystem action. Original remains. Child has read-only render, Ask, Find, Copy, Download, Retry; no shell shortcuts. Ask preserves iframe/input across failure/cancel and admits one companion in invoking renderer with normal context/cwd and explicit screenshots only. Local model/runtime/directory actions stay scoped. Downloads retain local state; lazy panels retain exit mounts.

Authorized HTML links open another native preview or navigate browser history, not hidden tabs. `window=file-preview&path` uses normal access/recovery/controller/sandbox with no URL credentials; ambiguous identity reads nothing. Browser opens in gesture with bootstrap and opener cleared; blocked open fails without replay. Native IPC validates bounded absolute path and trusted main-frame live Env session, deriving its URL/partition. Share theme/language/bounds; dedupe session+path by focus. Close retires and reopen starts fresh. No browser fallback on native failure; session shutdown owns children.

## Preview retirement

Accepted close immediately fences reads/edit/retry while inert title/document/resources survive exit. Release on unmount; tab switch isn't close. Reopen reverses same presence, stale release cannot clear new content. Files close restores focus immediately while retaining inert presentation and retiring detached results. No extra timers, probes or blank iframe; underlying input never awaits animation. 1,000 entries/five cycles require frames under 50 ms.

# Boundaries

Body owns loading/errors; [rendering](file-preview-viewport-and-rendering.md) owns geometry. No discard/presence bypass. Controller owns requests/focus,host only presentation; compositor fixtures do not certify every display/installer.

# Evidence

FilePreviewWorkspace/AttachmentPreviewTabs/TurnLauncher.preview and built check-{office-preview,file-preview-continuity,file-preview-popout} cover both hosts. check-ask-flower-previews.mjs --desktop-bundle <path> --output <dir> (or focused --binary) verifies actual selection/focus/canonical-provider context/file-tool replies. Private assets remain outside Git.
