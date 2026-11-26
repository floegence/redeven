---
type: UI Contract
title: Flower conversation sidebar
tags: [flower, sidebar, navigation, pins, interaction]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

Shared Desktop/Env rows are ThreadID-owned, pins endpoint-owned and details canonical ThreadCache-owned. Copy selection uses captured text after focus changes; explicit Copy message normalizes only that message. Weak row identity avoids transcript/backend scans.

# Contract

## Resizing
Desktop prefers 272 CSS px (220–512). Inline width reserves 480 px of the local content box; below 700 px use a drawer. Temporary narrowing never overwrites the preference. Desktop drawers retain their 380 px cap; mobile, companion and embedded layouts stay independent. Primary-pointer resizing updates at most once per frame and saves once on settlement; keyboard saves immediately. Storage failure cannot break input or reparse history.

Only an overflowing hovered or keyboard-focused title reveals its full canonical text. Fitting rows keep their normal appearance and no additional tab stop is introduced. Generated names come from Floret; historical, fallback and manual names are not rewritten.

## Conversation header
The full-page desktop header uses a 32px row, 12px title and 28px action targets; touch retains 44px targets. Selecting the title edits the existing ThreadID during loading or execution. The pencil appears on hover or keyboard focus and remains visible on touch. Header and sidebar share save/cache ownership.

Conversation files and [subagents](flower-subagent-detail.md) open directly, including when the child list is empty. More contains only available connection management and settings actions for the selected conversation. The computer viewer or assistance entry remains direct. A new conversation keeps its settings shortcut; companion and embedded hosts retain their own action layout.

## Selection and detail reads
[Selection](flower-thread-selection.md) owns commitment/bounded reads/cancellation; sidebar reserves feedback, ThreadCache owns committed detail.

## Reference action
Right-click/More/Shift+F10 share a ThreadID menu; [references](flower-composer-references.md#reference-previews-and-thread-references) owns dedupe/preview/admission.

## Context menu response
First-frame complete menus use compact published tokens/44px touch targets. One ResizeObserver provides client border box; SurfaceFloatingLayer clamps without replacing focus. Truncated paths keep hover text. Destructive text uses error ink/10% tint; disabled stays disabled. Links/editors/previews/terminals retain their menus.

## Pending replies and approvals
Localized labels sit beside title within bounded progress width; updates require no selection.

## Pin ordering
Search stays one line with a trailing status menu. Selecting needs attention, running or unread replaces the icon with one removable badge. Reopen its label to switch; its close button restores the icon and input focus without changing the query. Counts use the existing exclusive status groups. Narrow rails shorten the attention label without changing its accessible name. A nonempty query has a separate clear button that restores input focus and preserves status; pin reordering remains disabled while searching.

Stable .flower-thread-rows owns actual/skeleton inline size; movable cards are not size containers. Keyboard/search/overlay order matches. Both views have one globally ranked pin region spanning directories; never duplicate pins. Heading identifies pins without permanent decorative pin. Leading slot remains for work/unread; hover/focus/touch exposes pin. Retain row/focus, expand required batches; failure reverses only its own presentation and reconciles via stream/one command read.

## Directory view

Confirmed sends, queued input, explicit retry/resume and interaction decisions advance one product navigation timestamp. Repeated receipts retain the original time. Existing rows use their creation time until a confirmed interaction is recorded. Calendar groups use local midnight. The six most recent unpinned conversations in today's group and in each directory keep their relative positions while they remain in that group’s first six. A new member enters at the front. Search filters this same order. The host preference scope remembers only these front-row IDs across restarts.

The sidebar can filter its authorized inventory by required action, running work or unread results across directories and pins. A filter shows the workspace on each matching row. Reading a filter leaves the existing read-confirmation contract in charge. Product list pages freeze scoped root identities for five minutes and recheck access on every read. The live baseline and a fresh page use the same interaction ordering.

Opening the running or action filter requests a bounded canonical item page per matching active run with at most three concurrent reads. Running rows show elapsed time from the matching turn start. Decisions with a verified pending timestamp appear oldest first. Missing timing leaves the status visible. Closing the filter cancels outstanding reads.

One header owns time/directory, workspace and refresh. At local width <=18 rem (22.5 coarse), published SegmentedControl shows centered icons in both modes; wider restores labels. Keep accessible names/tooltips/focus and 44 px targets. Unpinned rows group by full-path search, fixed folder slot reflects `aria-expanded`; pin-only directories still support New without changing personal defaults. Six initial/six more, reset on collapse. One summary pass reports collapsed unpinned work including unloaded rows, no per-header scans/polls/history.

Floe height/opacity disclosure 280 ms (support minified ms/s) keeps following groups below. Departing rows become inert/hidden immediately, then unmount; reversal retains geometry/identity. Reorder independent. Search/removal instant; mode change opacity-only, no remount; respect reduced motion.

Host storage migrates renderer values only if absent. Drag title without extra grip/focus stop; show folder/count and group insertion line. One rAF drives geometry/edge-scroll; release saves once, cancel/Escape/blur/teardown/outside release cleans up. Drag settles motion. Alt+Up/Down and touch long press reorder, swipe scrolls, search disables reorder.

Workspace uses Floe Dialog/Card, fixed search and sole result scroll; independent desktop columns, narrow one column with 44 px controls. Search includes pins; directory owns unpinned loading/New. One retained row owner preserves focus/activity. Selection clears blocking filter and opens only needed group/batch before scrolling; unpin expands destination first. On mobile wait for reopened drawer. Background changes never scroll.

## Stable presentation and convergence
Key rows by ThreadID/labels separately. Publish each summary batch once under revision/title rules; retain focus/menus/waves.

Only overflowing conversation titles fade at the right edge, without an ellipsis. Titles that fit, timestamps, status and actions stay clear. Selection changes colors, not title weight or visible prefix; keyboard focus stays visible and the accessible name retains the full title.

# Boundaries

[Storage](../ai/flower-storage-ownership-and-migrations.md) owns upgrades; [read state](flower-read-state.md) owns acknowledgement. Detail success proves no seen content.

# Evidence

FlowerThreadList.directory.browser.test.tsx covers native pointer/touch/cancel/disclosure/focus/pins/locales/persistence, both painted label layers, breakpoint resize and interrupted selection; FlowerSurface.mobile covers deferred reveal. check_flower_sidebar_responsiveness.mjs verifies production Electron compact native/painted labels, motion/minification/reduced motion/resize/one save/content/no extra fetch. check_flower_directory_persistence.mjs verifies restart and ephemeral partitions. Context-action browser/Electron checks cover immediate menus/edit/exact copy; runners clean owned resources.
