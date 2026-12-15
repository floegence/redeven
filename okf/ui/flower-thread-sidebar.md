---
type: UI Contract
title: Flower conversation sidebar
tags: [flower, sidebar, navigation, pins, interaction]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Shared Desktop/Env rows are ThreadID-owned, pins endpoint-owned and details canonical ThreadCache-owned. Copy selection uses captured text after focus changes; explicit Copy message normalizes only that message. Weak row identity avoids transcript/backend scans.

# Contract

Seek authorized endpoint/namespace root pages by pin rank, last interaction and ID. Bind continuation to reader/workspace/plugin, connection epoch and ordering revision. Remember previous positions of ≤4,096 root changes per settings connection. Restart, external write or expired revision requires fresh page. Reauthorize membership before summaries. During initialization retain ≤1 page of root IDs per observer.

## Resizing

Desktop prefers 272 CSS px (220–512), leaving 480px for content. Below 700px use drawer ≤380px. Clamping preserves preference; mobile/embedded/companion independent. Resize once per frame, save on settle (keyboard immediately). Storage failure cannot interrupt input or reparse history. Hover/focus reveals overflowing titles without renaming.

## Conversation header

The desktop header uses a 32px row, 12px title and 28px actions (44px for touch). Edit the title by ThreadID during loading and execution. The pencil supports keyboard and touch. The header provides computer assistance and More groups connection and settings actions.

The conversation header or companion island owns one status button. Omit it when there are no actions, tasks, commands or errors. A closed button shows the command count or a child-task indicator. The panel provides side conversations, files and background commands. Each [subagent](flower-subagent-detail.md) row opens its detail directly. Embedded hosts own their action layout.

Show the host’s file and side conversation shortcuts with the first submitted message. Group header actions under More at the same time so the status button, card, message and composer stay in place through receipt or live confirmation. Files and command reads require the confirmed ThreadID. Enable side conversations only when the parent grants access. Remove provisional controls if the send fails.

When the chat viewport fits the full reading column, status card, trailing inset and two 2rem margins, center the column between navigation and the card. Undock below 1.5rem per side to avoid oscillation while resizing. Measure on inline resize only. Keep the wide disclosure choice and column position through selection and replacement of the status button. Reserve space for known actions before command inventory loads. Each thread owns its controls and restores an open dock at full opacity. A manual toggle moves the transcript, composer, notices and Latest together over 200 ms, preserving line breaks, selection and vertical position. Reduced motion settles immediately.

Anchor the status card 0.5rem below the top of the main transcript in both layouts, including when the private pane is open. In compact layouts, center the reading column and show the card on request as a temporary overlay. Reading, moving focus outside the overlay, clicking elsewhere in the chat or switching conversations dismisses it. Down Arrow enters the panel and Escape restores button focus.

Background commands, side conversations and subagents scroll together below the status title. Each group uses a muted heading with its count beside the label. A separate footer keeps the selected parent’s Conversation files action visible as the groups scroll.

Side conversations appear directly below their heading. Chat icons align with the heading’s leading edge. Long conversation and subagent titles use the sidebar’s single-line fade. Activating a chat row opens that child directly in the [private pane](adaptive-desktop-layout.md) and keeps the parent selected. The card and pane share list pages and ThreadIDs. Rows enter and leave in place with the same motion as commands. The heading opens the full list and the plus starts a draft when allowed.

When the parent [supports a fresh workspace](../ai/flower-thread-fork-coordination.md#parent-scoped-membership), default to context only and offer file copying on the first draft. A busy copy keeps the selection and offers parent tasks and retry. In narrow layouts, viewing tasks reveals the parent and preserves the draft for reopening. Clearing the checkbox dismisses the notice and waits for Send. Preserve newer input during recovery. Only an active request shows the sending indicator.

Opening an empty, confirmed list focuses the first-message composer when creation is allowed. Loading, errors and pending synchronization have distinct states. Send starts the child. If the result is unknown, explicit retry reuses the frozen first request. Full-list rows keep their ThreadID identity across refreshes, and Back restores focus to the selected row if present. Each pairs a status icon with a title of up to three lines, status text and recency. The delete control appears on hover or keyboard focus and stays visible on touchscreens. Rows and the composer move with the pane as a unit.

Running commands enter and leave in place. Each row previews up to two lines. The heading and neighboring shortcuts move with the list, and reduced motion settles changes immediately. Select a row to open a draggable, resizable terminal. Its selectable command wraps long arguments, preserves shell whitespace and scrolls independently of live output. Copy uses the exact executed command. When inventory supplies only a preview, the window reads the selected process even if it has emitted no output. The reader follows output for that conversation, run and process and keeps the final output visible after exit. Closing returns focus to the command or the status button. Stopping requires a separate confirmation.

The dark title bar shows process status beside a red icon-only stop control. Confirmation opens beneath it. Output fills the window to its bottom edge. Both workspace themes use the same dark terminal palette. Shell syntax colors distinguish executable names, options, quoted strings, operators and variables. System forced colors remain available.

## Selection and detail reads

Rail reserves feedback; [selection](flower-thread-selection.md) owns commitment, reads and cancellation. ThreadCache owns detail.

## Reference action

Right-click/More/Shift+F10 share ThreadID menu. [References](flower-composer-references.md#reference-previews-and-thread-references) owns deduplication, preview and admission.

## Context menu response

Show complete menu on first frame using published compact tokens and 44px touch targets. One ResizeObserver supplies client border box; SurfaceFloatingLayer clamps without replacing focus. Truncated paths keep hover text. Destructive text uses error ink/10% tint. Preserve disabled state and link/editor/preview/terminal menus.

## Pending replies and approvals

Localize beside title within bounded progress width. Updates need no selection.

## Pin ordering

Single-line search has independent clear and exclusive removable attention/running/unread filter. Restore input focus without clearing other filter; shorten narrow label, not accessible name. One global ranked pin region across directories/views. Keep work/unread slot, row and focus; show pin on hover/focus/touch. Size rows/skeletons via `.flower-thread-rows`, not moving cards. Expand needed batches. Failure reverts affected presentation only; reconcile by stream or one command read.

## Directory view

Confirmed send/queue/explicit retry/resume/decision advances one navigation timestamp. Replays keep original; historical default creation. Group by local midnight. Keep relative order of surviving first six unpinned in today/each directory; insert newcomers first. Remember only front IDs in host preference scope. Search filters this order.

Sidebar, switcher, workspace and side conversation rows show relative times for today, `MM-DD` for other days this year and `YY-MM-DD` for other years. Running durations measure elapsed time across midnight.

Filter authorized directories/pins without acknowledging reads. Freeze scoped root IDs five minutes and reauthorize each page. Baseline and fresh page share order. For active runs, action/running filters read bounded canonical pages (≤3 concurrent); elapsed from matching turn, verified decisions oldest first. Missing time never hides status. Close cancels.

Use accessible icon selector at local width ≤18rem (22.5 coarse), labels elsewhere. Directory shows full path, batches of six, reset on collapse. Pin-only directory allows New without changing default. One summary pass includes unloaded collapsed work; no header polls/history. Floe disclosure 280ms; departing rows immediately inert/hidden. Reversal retains identity; respect reduced motion and user scroll.

Header right-click/Shift+F10 offers group New, Open folder, Open terminal, Copy path without selecting/toggling. Unassigned New is explicitly unbound; disable path actions. [Directory navigation](flower-working-directory-navigation.md) owns destinations/capabilities.

Migrate renderer preference only if host has none. Drag title, Alt+Up/Down or touch long press reorders. Swipe scrolls; search disables reorder. Coalesce hits/edge-scroll per frame, save once on release. Cancel/Escape/blur/outside/disposal releases ownership. Picker searches pins; directory owns unpinned paging/New. Clear blocking filter and open only selected group/batch before scroll. Unpin expands destination first; wait for mobile drawer. No background scroll.

## Stable presentation and convergence

Key rows by ThreadID independently of label. Publish each summary batch once under revision/title rules; retain focus, menus and waves. Fade only overflowing titles at right, no ellipsis. Keep timestamps/status/actions clear. Selection changes colors, not weight or prefix. Keep visible keyboard focus and complete accessible title.

Keep loaded side-conversation rows visible while refreshing the same parent and host. Remove a successfully deleted ThreadID immediately, then replace rows from the refreshed list. Clear rows when the parent or host changes.

# Boundaries

[Storage](../ai/flower-storage-ownership-and-migrations.md) owns upgrades; [read state](flower-read-state.md) owns acknowledgement. Detail success proves no seen content.

# Evidence

`FlowerSurface.transportDelivery.browser.test.tsx` checks first-send geometry, shortcut availability and rejection. `FlowerSurface.replyLoading.browser.test.tsx` checks hit testing, frame-by-frame stability, responsive placement and refresh. `FlowerThreadStatus.browser.test.tsx` checks the companion island, empty inventory, switching, keyboard focus, reversible motion and command access.

FlowerThreadList.directory.browser.test.tsx covers native pointer/touch/cancel/disclosure/focus/pins/locales/persistence, both painted label layers, breakpoint resize and interrupted selection; FlowerSurface.mobile covers deferred reveal. FlowerSideConversations.passages.browser.test.tsx covers retaining remaining rows during delayed refresh after deletion. check_flower_sidebar_responsiveness.mjs verifies production Electron compact native/painted labels, motion/minification/reduced motion/resize/one save/content/no extra fetch. check_flower_directory_persistence.mjs verifies restart and ephemeral partitions. Context-action browser/Electron checks cover immediate menus/edit/exact copy; runners clean owned resources.
