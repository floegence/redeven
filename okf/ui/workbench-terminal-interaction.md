---
type: UI Contract
title: Workbench terminal interaction
tags: [ui, terminal, workbench, activity, semantic]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Floeterm terminal-go owns PTY, VT, geometry, controller epoch, semantic history and atomic Presentation. terminal-web renders one canvas/view and collects local input. [Activity companion](flower-activity-companion.md#companion) owns its measured footer; Workbench supplies none.

# Contract

## Ownership
One SessionActor owns each session; sequence/geometry generation only advance. All views receive the same canonical-dimension Presentation. Paint complete background before cells/graphics/selection/cursor to prevent stale resize/activation/theme edges. Floeterm owns attachment/geometry arbitration; browser views never parse bytes, own history or hide extra renderers.

Activity and Workbench leave 4 CSS pixels above the terminal grid in each pane, including narrow layouts. The history scrollbar starts at the same height. The measured space below the inset determines how many complete rows fit.

Layout grants no attachment/control/input authority. TerminalInputBridge sends confirmed Unicode once, structured keys to native encoder and bounded paste. Reject script/malformed URLs, stale capabilities and remote paths.

IME marked text is underlined at the focused live view's cursor using the terminal palette. It is local to that view, never input, history or mirror content. Native candidate selection remains on the anchored textarea. Commit/cancel, blur, hiding the view or disconnecting clears the preview; input follows the IME's commit semantics, not a blur heuristic.

Clear is actor semantic reset, never canvas erasure/Ctrl-L/recreation/detach. Stale generations do nothing. Close/delete removes catalog/attachments/capabilities; late events cannot resurrect sessions.

## History
Published HistoryScrollbar owns capture, frame-coalesced navigation, minimum thumb, track paging and Arrow/Page/Home/End. Its theme-aware overlay appears during history scrolling, hover, dragging or keyboard focus without reserving columns. Only real history is seekable. Mouse-reporting applications receive primary-button gestures through the active controller; Shift preserves local text selection. Touch browses without clicking application controls. History controller alone owns offset; cancel/capture-loss/blur/disposal release dragging.

Accepted text/paste/pressed or repeated keys return live through Floeterm input-follow by default; release-only, preedit, selection/copy, modifiers/background output do not. Persisted terminal:follow_input can disable it across Activity/Workbench/container surfaces. Return clears search/errors/stale retry/trace; old replies cannot restore browsing.

Wheel and touch scrolling follow the current VT mode, not the group launcher. The live controller sends bounded wheel intents only when Floeterm advertises application scrolling. Other primary-screen views and historical projections browse local history; an unsupported alternate screen sends no input. Scrolling never transfers control. Hide the terminal history counter while the application owns scrolling.

Application-drawn rails remain terminal content. Floeterm renders the single-cell `│`, `┃` and `█` shapes continuously at the backing pixel scale; Redeven does not substitute a history thumb or infer application scroll position from those cells.

Settings separate new-session Runtime defaults from explicit current-session apply. Blank uses native defaults; zero grants no history budget. Rows and bytes (MiB display) jointly constrain page-granular storage, excluding live screen; neither means character count/screen dimensions. Only admins save defaults. Current-session apply needs interaction permission and confirmation for irreversible pruning; process/live screen/canonical geometry remain.

Fence reads/confirmation to selected session. Late defaults save refreshes visible defaults after selection changes. Unknown mutation blocks changes until explicit read-only reload, never replay. Old runtimes show unavailable; all shipped locales cover labels/feedback/confirmation.

## Product state
Dormant sessions are metadata-only; catalog has no renderer. Ask Flower reads selection or bounded visible semantic text; cwd requires current local-path capability. Canonical active/running/idle state and saved activity indicators remain authoritative. Opaque bodies/neutral static shadows stay unchanged during activation/drag/resize.

# Boundaries

Redeven adapts Flowersec transport, permissions, local paths, responsive placement, notifications and Desktop URL/file actions. Never duplicate parsing/key encoding/history/arbitration/geometry/frame/cursor/graphics/rendering. No sibling links, raw-byte fallbacks, hidden renderers, resize reattach, swallowed errors or sequence rollback.

# Evidence

- `redeven:internal/terminal/manager.go` - Source.
- `redeven:internal/terminal/live_stream_test.go` - Tests.
