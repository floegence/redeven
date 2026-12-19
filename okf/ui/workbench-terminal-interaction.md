---
type: UI Contract
title: Workbench terminal interaction
tags: [ui, terminal, workbench, activity, semantic]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Floeterm owns the PTY, controller epoch, geometry, semantic history and atomic Presentation; terminal-web renders one view and collects its input. Activity and Workbench adapt that view to authorized placement. The shared desktop [Activity companion](flower-activity-companion.md#companion) is a titlebar surface, not a terminal footer.

# Contract

## Ownership

One SessionActor advances sequence and geometry generation for all views. Render the canonical Presentation at its dimensions, background before cells/graphics/selection/cursor. Leave 4 CSS px above grid and scrollbar; measure complete rows below it. Floeterm arbitrates attachment and geometry. Layout grants no control.

Send confirmed Unicode once, structured keys to the native encoder and bounded paste. Reject malformed/script URLs, stale capabilities and remote paths. IME preedit underlines the focused live cursor only; retain native candidate selection on its anchored textarea. Clear preview on commit/cancel/blur/hide/disconnect, never infer commit from blur. Clear resets actor semantics, not canvas/PTY. Ignore stale generations; deletion retires catalog, attachments and capabilities.

## History

Only the history controller owns offset. Published overlay scrollbar reserves no columns and supports pointer capture, track paging and keyboard navigation; cancel, blur or disposal releases capture. Primary-button mouse reporting belongs to the active application; Shift selects locally, touch browses without clicking. Wheel follows VT mode: send bounded intents only for an advertised live application controller, never transfer control. Other primary/history views browse locally; unsupported alternate screen sends nothing. Hide history count during application scroll; app-drawn rails are Floeterm pixel-scaled glyphs, not host controls.

Accepted text, paste and keypress/repeat return live unless `terminal:follow_input` is disabled. Preedit, release, modifiers, copy/selection and background output never do. Return clears stale search/error state and fences late reads.

Only admins save future Runtime defaults. Applying limits to the selected session requires interaction permission and confirmed irreversible pruning. Row and byte limits jointly bound page storage, excluding live screen; blank uses native defaults, zero no budget. Preserve process and geometry. Fence reads/confirmation by session; reconcile late default saves. Unknown writes block further changes until explicit read-only reload. Old runtimes show unavailable.

## Product state
Dormant sessions are metadata-only; catalog has no renderer. Ask Redi opens the exact terminal’s [conversation](flower-terminal-activity.md#shared-shell-controls). Selected text is a removable draft reference. Automatic page references keep bounded visible text. Local paths require current capability. Canonical active/running/idle state and saved activity indicators remain authoritative. Opaque bodies/neutral static shadows stay unchanged during activation/drag/resize.

# Boundaries

Redeven adapts Flowersec transport, permissions, local paths, responsive placement, notifications and Desktop URL/file actions. Never duplicate parsing/key encoding/history/arbitration/geometry/frame/cursor/graphics/rendering. No sibling links, raw-byte fallbacks, hidden renderers, resize reattach, swallowed errors or sequence rollback.

# Evidence

- `redeven:internal/terminal/manager.go` - Source.
- `redeven:internal/terminal/live_stream_test.go` - Tests.
