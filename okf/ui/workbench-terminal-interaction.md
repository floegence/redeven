---
type: UI Contract
title: Workbench terminal interaction
tags: [ui, terminal, workbench, activity, semantic]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Floeterm owns PTY, controller epoch, geometry, history and atomic Presentation. terminal-web renders and collects input per view. Activity and Workbench authorize placement. Keep desktop [companion](flower-activity-companion.md#companion) in titlebar, clear of terminal footer.

# Contract

## Ownership

One SessionActor advances sequence/geometry generation across views. Render canonical dimensions, background then cells/graphics/selection/cursor. Reserve 4 CSS px above grid/scrollbar and measure whole rows below. Floeterm arbitrates attachment/geometry. Layout grants no control.

Send confirmed Unicode once, encode structured keys natively and bound paste. Reject malformed/script URLs, stale capabilities and remote paths. Underline IME preedit only at focused live cursor. Anchor native candidate textarea. Clear preview on commit/cancel/blur/hide/disconnect. Blur never commits. Clear resets actor semantics alone. Ignore stale generations. Delete retires catalog, attachments and capabilities.

## History

History controller owns offset. Use zero-column overlay scrollbar with capture, track paging and keyboard. Cancel/blur/disposal releases capture. Active app owns primary-button mouse reporting. Shift selects locally. Touch browses without clicks. Follow VT wheel mode. Send bounded intents only for advertised live app controller. Never transfer control. Other primary/history views browse locally. Unsupported alternate screen sends nothing. Hide history count during app scrolling. App rails are Floeterm pixel-scaled glyphs.

Accepted text, paste and keypress/repeat return live unless `terminal:follow_input` disabled. Exclude preedit, release, modifiers, copy/selection and background output. Return clears stale search/errors and fences late reads.

Only admins save Runtime defaults. Session limits require interaction permission and confirmed irreversible pruning. Bound stored pages by rows and bytes excluding live screen. Blank uses native defaults, zero no budget. Preserve process/geometry. Scope reads/confirmation to session and reconcile late saves. Unknown writes block until explicit read-only reload. Show unavailable on old runtimes.

## Product state
Dormant sessions retain metadata alone. Catalog owns no renderer. Ask Redi opens exact [conversation](flower-terminal-activity.md#shared-shell-controls). Attach selection as removable draft reference. Bound automatic references to visible text. Require current local-path capability. Honor canonical active/running/idle and saved indicators. Keep opaque bodies and neutral static shadows through activation/drag/resize.

# Boundaries

Redeven adapts Flowersec, permissions, paths, responsive placement, notifications and Desktop URL/file actions. Never duplicate parsing, key encoding, history, arbitration, geometry, frame, cursor, graphics or rendering. No sibling links, byte fallbacks, hidden renderers, resize reattach, swallowed errors or sequence rollback.

# Evidence

- `redeven:internal/terminal/manager.go` - Source.
- `redeven:internal/terminal/live_stream_test.go` - Tests.
