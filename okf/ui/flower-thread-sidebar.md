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

Seek authorized endpoint/namespace root pages by pin rank, last interaction and ID. Bind continuation to reader/workspace/plugin, connection epoch and ordering revision. Remember previous positions of ≤4,096 root changes per settings connection. Restart, external write or expired revision requires fresh page. Reauthorize membership before summaries. During initialization retain ≤1 page of root IDs per observer.

## Resizing

Desktop prefers 272 CSS px (220–512), leaving 480px for content. Below 700px use drawer ≤380px. Clamping preserves preference; mobile/embedded/companion independent. Resize once per frame, save on settle (keyboard immediately). Storage failure cannot interrupt input or reparse history. Hover/focus reveals overflowing titles without renaming.

## Conversation header

Use a 32px desktop header, 12px title and 28px actions (44px touch). The pencil edits by ThreadID via keyboard/touch even during loading or execution. Keep computer assistance here and connection/settings under More.

Show one header or companion status button only for actions, tasks, commands or errors. When closed show command count or child activity. Link files, side conversations, commands and direct [subagent](flower-subagent-detail.md) detail. Embedded hosts arrange their actions.

On first send expose host file/chat shortcuts and group actions under More. Keep status, message and composer stable through receipt or live confirmation. Gate files/commands on confirmed ThreadID and side chats on parent access. Remove provisional controls on failure.

On inline resize dock if column, card, trailing inset and two 2rem margins fit. Center text between navigation and card. Undock below 1.5rem per side. Reserve actions before inventory loads. Retain wide disclosure and position through selection/button replacement. Restore each thread’s dock fully opaque. Manual toggles move transcript, composer, notices and Latest together over 200 ms (immediate with reduced motion), preserving wrapping, selection and vertical position.

Anchor 0.5rem below main transcript top even with private pane open. Compact mode centers text and overlays the card on request. Dismiss on reading, outside focus/chat click or thread switch. Down enters and Escape returns button focus.

Commands, side chats and tasks scroll together under muted counted headings. Fix the selected parent’s Conversation files in the footer.

Align chat icons to heading start. Fade long chat/task titles on one line. Each row opens its child directly in the [private pane](adaptive-desktop-layout.md) and retains parent selection. Share pages/ThreadIDs and command-row motion. Heading opens full list, plus starts an authorized draft.

Show the new side conversation title and composer without a setup step. First send always uses [parent context and fresh scratch](../ai/flower-thread-fork-coordination.md#parent-scoped-membership), even while parent tools run. Keep existing conversations available on older hosts that cannot create this way. Preserve newer input during draft recovery. Only an active request shows the sending indicator.

Focus composer on confirmed empty list if creation allowed. Distinguish loading, error and pending sync. Send starts child. Explicit retry of unknown outcome reuses frozen request. Move list/composer together. Key by ThreadID and restore row focus on Back if present. Show status icon/text, recency and ≤3 title lines. Show Delete on hover/focus and always on touch.

Animate command rows, headings and shortcuts together in place (immediate with reduced motion). A ≤2-line preview opens a movable, resizable terminal. Preserve whitespace, wrap arguments and allow independent command scroll/selection. Copy exact command. If inventory provides only a preview, read the selected process even without output. Follow by conversation/run/process and retain final output. Close restores command or status focus. Confirm Stop separately.

Use a dark terminal in both themes with forced colors supported. Put status and red icon-only Stop in title bar, confirmation below. Extend output to bottom. Highlight executables, options, quotes, operators and variables.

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

Key by ThreadID. Apply revision/title rules once per batch, retaining focus, menus and waves. Fade overflow at right without ellipsis or obscuring metadata/actions. Selection changes colors only. Keep focus visible and accessible titles complete.

Retain side rows during same-parent/host refresh. Remove confirmed deletions immediately and reconcile on receipt. Clear on parent/host change.

# Boundaries

[Storage](../ai/flower-storage-ownership-and-migrations.md) owns upgrades; [read state](flower-read-state.md) owns acknowledgement. Detail success proves no seen content.

# Evidence

`FlowerSurface.transportDelivery.browser.test.tsx` covers first send, shortcuts and rejection. `FlowerSurface.replyLoading.browser.test.tsx` covers hit testing, painted geometry and refresh. `FlowerThreadStatus.browser.test.tsx` covers companion, empty state, switching, focus, reversal and commands.

FlowerThreadList.directory.browser.test.tsx covers native pointer/touch/cancel/disclosure/focus/pins/locales/persistence, both painted label layers, breakpoint resize and interrupted selection; FlowerSurface.mobile covers deferred reveal. FlowerSideConversations.passages.browser.test.tsx covers retaining remaining rows during delayed refresh after deletion. check_flower_sidebar_responsiveness.mjs verifies production Electron compact native/painted labels, motion/minification/reduced motion/resize/one save/content/no extra fetch. check_flower_directory_persistence.mjs verifies restart and ephemeral partitions. Context-action browser/Electron checks cover immediate menus/edit/exact copy; runners clean owned resources.
