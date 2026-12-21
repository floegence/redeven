---
type: UI Contract
title: Redi conversation sidebar
tags: [flower, sidebar, navigation, pins, interaction]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Shared Desktop/Env rows are ThreadID-owned, pins endpoint-owned and details canonical ThreadCache-owned. Copy selection uses captured text after focus changes; explicit Copy message normalizes only that message. Weak row identity avoids transcript/backend scans.

# Contract

Seek authorized endpoint/namespace root pages by pin rank, last interaction and ID. Bind continuation to reader/workspace/plugin, connection epoch and ordering revision. Remember ≤4,096 prior root positions per settings connection. Restart, external write or expiry requires fresh page. Reauthorize before summaries. Initialize with ≤1 page of root IDs per observer.

## Resizing

Desktop prefers 272 CSS px (220–512), reserving 480px for content. Below 700px use drawer ≤380px. Preserve preference on clamp. Mobile/embedded/companion remain independent. Resize once per frame, save on settle (keyboard immediately). Storage failure cannot interrupt input or reparse history. Reveal overflow on hover/focus without renaming.

## Conversation header

Use 32px desktop header, 12px title and 28px actions (44px touch). Pencil edits by ThreadID via keyboard/touch even while loading or executing. Keep computer assistance here, connection/settings under More.

Show one header/companion status button only for actions, tasks, commands or errors. Closed, show command count or child activity. Link files, side conversations, commands and [subagent](flower-subagent-detail.md) detail. Embedded hosts arrange actions.

First send reveals host file/chat shortcuts and groups actions under More. Stabilize status, message and composer across receipt/live confirmation. Files/commands require confirmed ThreadID, side chats parent access. Remove provisional controls on failure.

On inline resize dock when column, card, trailing inset and two 2rem margins fit. Center text between navigation and card. Undock below 1.5rem per side. Reserve actions before inventory. Keep wide disclosure/position through selection or button replacement. Restore per-thread dock fully opaque. Manual toggles move transcript, composer, notices and Latest together over 200 ms (immediate with reduced motion), preserving wrap, selection and vertical position.

Anchor 0.5rem below transcript top even with private pane open. Compact mode centers text and overlays card on request. Reading, outside focus/chat click or thread switch dismisses. Down enters, Escape refocuses button.

Group scrolling commands, side chats and tasks under muted counted headings. Fix parent Conversation files in footer.

Align chat icons to heading start. Fade long single-line chat/task titles. Rows open child in [private pane](adaptive-desktop-layout.md), preserving parent selection. Share pages/ThreadIDs and command-row motion. Heading opens list, plus starts authorized draft.

Show new side title and composer immediately. First send uses [parent context and fresh scratch](../ai/flower-thread-fork-coordination.md#parent-scoped-membership) even during parent tools. Older hosts retain existing conversations. Preserve newer input through draft recovery. Show sending only during requests.

Focus composer on confirmed empty list if creation allowed. Distinguish loading, error and pending sync. Send starts child. Explicit retry after unknown outcome reuses frozen request. Move list/composer together. Key by ThreadID and refocus surviving row on Back. Show status icon/text, recency, ≤3 title lines and Delete on hover/focus or touch.

Animate command rows, headings and shortcuts together in place (immediate with reduced motion). A ≤2-line preview opens movable, resizable terminal. Preserve whitespace, wrap arguments, scroll/select command independently and copy exactly. For preview-only inventory read selected process even without output. Follow by conversation/run/process and retain final output. Closing refocuses command or status. Confirm Stop separately.

Use dark terminal across themes with forced colors support. Put status and red icon-only Stop in title bar, confirmation below. Fill height. Highlight executables, options, quotes, operators and variables.

## Selection and detail reads

Reserve rail feedback. [Selection](flower-thread-selection.md) owns commitment, reads and cancellation.

## Reference action

Right-click/More/Shift+F10 share ThreadID menu. [References](flower-composer-references.md#reference-previews-and-thread-references) owns deduplication, preview and admission.

## Context menu response

Show full menu on first frame with published compact tokens and 44px touch targets. One ResizeObserver supplies client border box. SurfaceFloatingLayer clamps preserving focus. Keep truncated path tooltips. Use error ink/10% tint for destruction. Preserve disabled state and link/editor/preview/terminal menus.

## Pending replies and approvals

Localize beside title within bounded progress width. Updates need no selection.

## Pin ordering

Single-line search clears separately from one removable attention/running/unread filter. Restore focus. Keep full accessible names when shortening narrow labels. Rank pins globally across directories/views. Keep work/unread slot, row and focus. Show pin on hover/focus/touch. Size rows/skeletons via `.flower-thread-rows` independently of moving cards. Expand needed batches. Revert only affected presentation on failure. Reconcile by stream or one command read.

## Directory view

Confirmed send/queue/explicit retry/resume/decision advances one navigation timestamp. Replays retain original, history defaults to creation. Group by local midnight. Preserve surviving first six unpinned in today/each directory, inserting newcomers first. Store only front IDs in host preferences. Search preserves order.

Sidebar, switcher, workspace and side rows use relative times today, `MM-DD` within year and `YY-MM-DD` otherwise. Running durations span midnight.

Filter authorized directories/pins without read acknowledgement. Freeze scoped root IDs five minutes, reauthorizing each page. Match baseline and fresh order. Action/running filters read bounded canonical pages (≤3 concurrent) for active runs. Use matching turn elapsed and oldest verified decisions first. Missing time never hides status. Close cancels.

Use accessible icons at local width ≤18rem (22.5 coarse), labels otherwise. Show full path and batches of six, resetting on collapse. Pin-only New preserves default. One summary pass includes unloaded collapsed work without header polls/history. Floe disclosure takes 280ms. Departing rows immediately inert/hidden. Reverse preserving identity. Respect reduced motion and scroll.

Header right-click/Shift+F10 offers New, Open folder, Open terminal, Copy path without selection/toggle. Unassigned New stays unbound with path actions disabled. [Directory navigation](flower-working-directory-navigation.md) owns destinations/capabilities.

Migrate renderer preference only to empty host preference. Reorder by title drag, Alt+Up/Down or touch hold. Swipe scrolls. Disable reorder in search. Coalesce hits/edge-scroll per frame, save on release. Cancel/Escape/blur/outside/disposal releases ownership. Picker searches pins. Directory owns unpinned paging/New. Clear blocking filter and open selected group/batch alone before scrolling. Expand destination before unpin. Wait for mobile drawer. Never scroll background.

## Stable presentation and convergence

Key by ThreadID. Apply revision/title rules once per batch, retaining focus, menus and waves. Fade right overflow without ellipsis or obscuring metadata/actions. Selection changes colors only. Keep visible focus and full accessible titles.

Retain side rows during same-parent/host refresh. Remove confirmed deletions immediately and reconcile on receipt. Clear on parent/host change.

# Boundaries

[Storage](../ai/flower-storage-ownership-and-migrations.md) owns upgrades. [Read state](flower-read-state.md) requires presentation beyond detail success.

# Evidence

- `FlowerSurface.transportDelivery.browser.test.tsx` verifies first send, shortcuts and rejection. `FlowerSurface.replyLoading.browser.test.tsx` checks hits, geometry and refresh. `FlowerThreadStatus.browser.test.tsx` checks companion, empty state, switching, focus, reversal and commands.
- `FlowerThreadList.directory.browser.test.tsx` covers pointer/touch, cancellation, disclosure, focus, pins, locales, persistence, label layers, resize and interrupted selection. `FlowerSurface.mobile` checks deferred reveal and `FlowerSideConversations.passages.browser.test.tsx` deletion during delayed refresh.
- `check_flower_sidebar_responsiveness.mjs` checks production Electron compact labels, motion, minification, reduced motion, resize, single save, content and fetch counts. `check_flower_directory_persistence.mjs` checks restart and ephemeral partitions. Browser/Electron context checks verify immediate menus/edit/exact copy. Runners clean owned resources.
