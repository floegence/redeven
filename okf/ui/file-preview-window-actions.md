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

Compose published titleContent/WindowTabs/headerActions: one title or scrollable closeable tabs,never replacing controls. Tabs cannot drag/maximize window; blank header/grip/feedback/separators can. Portaled controls retain input; labels are not text-selectable. Sort with Alt+Shift+Left/Right,Escape cancels sort before dismissal; local Arrow/Home/End/Delete,visible focus/full-name tooltip. Preserve selection/panels/iframes; release commits/cancel restores,reduced motion skips settle. Header has Ask Flower/More/fixed controls; More owns Find/Copy path/Edit/Save/Discard/Download,no path row.

Normalize file path to one controller/panel; reopen selects without reread/discard. Tab changes preserve nodes/drafts/position/mode and pause inactive media. Floe RetainedPanel stays laid out hidden/inert/ARIA-hidden,not display:none; tab sort never moves DOM. Per-tab loading/error/Retry; closing inactive preserves selection,active chooses neighbor,last closes. Whole-window unsaved review includes all drafts; cancellation preserves all and saving prevents discard until settlement. Attachments instead key source identity with separate loader/cancel/URL; inspectors/widgets/file-back keep distinct owners.

Workbench body starts below header except sync notices; keys cannot leak to canvas/shell. FilePreviewActions owns feedback/availability; child downloads use [Downloads](../ai/flower-task-files.md#downloads-and-panel) and retain draft mapping. Writable PDFs use PDF.js Unicode/NeedAppearances without replacement-font embedding. Live links resolve current objects,snapshots retain bytes,failed targets offer Retry/Open parent.

## Ask Flower context

One active-file reader covers frame/titlebar/portals; menus freeze identity/selection before focus. No selection means file reference only. Preview/editor may add explicit text snapshot (path,indent,endings,unsaved state),Files actions remain path-only. Live authorized file never replaces frozen selection. Standalone read-only uses same capture/intent/anchor,not no-arg callback. Monaco reads model selection,not hidden input. Buttons capture on pointerdown; published Floe owns Shadow DOM/menu activation focus across press/release,no product timing patch.

## Separate preview

More opens saved active filesystem file in native Desktop/browser. Disable busy/loading; unsaved gets save-first feedback,no autosave/discard. Original document/draft stays; attachments gain no filesystem action. Child is read-only with Ask/Find/Copy/Download/render/Retry. Ask stays in invoking renderer,creates one retained companion after admission,not another tab. Preserve iframe/scroll/focus through cancel/completion; normal context/cwd/launcher,explicit screenshots only. Local model/runtime/directory surfaces and only supported commands; omit terminal/app/plugin/main-shell shortcuts.

Downloads show local state/Retry; lazy task/mobile panels retain exit mounts/localized pending. Route detection stays separate from implementation/budget. Authorized HTML links open another native preview or navigate browser with history,not accumulating hidden panels. window=file-preview&path uses same access/recovery/controller/sandbox,no shell/URL credentials; invalid/ambiguous identity reads nothing. Click synchronously opens browser with session bootstrap/opener cleared; blocked open fails without retry.

Dedicated IPC accepts bounded absolute identity; main validates live session/top-level trusted Env sender,derives partition/URL. Native children share theme/language/reading bounds. session+path dedupes by focus without navigation,close retires,reopen fresh. Native failure cannot fall through to browser; session shutdown owns children.

## Preview retirement

Accepted close immediately aborts/fences reads and disallows edit/retry/probe while document/title/resources persist through published exit. Release on unmount; tab switch does not close. Reopen reverses same presence owner,stale release cannot clear new content. Keep constant presentation refs,no copied lifecycle/timers/blank iframes/extra reads. Files close likewise clears requests/restores focus immediately,retains inert title/key/browser; old completions/detached owners retire. Underlying actions never wait for animation; 1,000-entry/five-cycle test requires <50ms frames.

# Boundaries

Body owns loading/errors; [rendering](file-preview-viewport-and-rendering.md) owns geometry. No discard/presence bypass. Controller owns requests/focus,host only presentation; compositor fixtures do not certify every display/installer.

# Evidence

FilePreviewWorkspace/AttachmentPreviewTabs/TurnLauncher.preview and built check-{office-preview,file-preview-continuity,file-preview-popout} cover both hosts. check-ask-flower-previews.mjs --desktop-bundle <path> --output <dir> (or focused --binary) verifies actual selection/focus/canonical-provider context/file-tool replies. Private assets remain outside Git.
