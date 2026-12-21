---
type: UI Contract
title: Redi conversation selection and detail reads
tags: [flower, navigation, cancellation, recovery, detail]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Acknowledge navigation before transcript work. One loader owns select/reselect/reconnect/retry; position transcript/active sequence before reveal. Restored labels/groups/turns are static; folded turns cannot block readiness and manual folds retain labels.

# Contract

## Selection and navigation

New chat releases prior reading interest at a higher revision, keeping workspace stream and settings live. Renew observer only on adapters lacking release.

Paint rail feedback over two animation callbacks and a task before commit. Allow two more compositor frames over visible transcripts. Skip frames when hidden. Commit only latest explicit selection. While connected pre-read authorized tail for matching thread/selection/observer epoch/reading revision. Reauthorize cache hits and cancel stale work.

Open Latest. Reveal positioned, verified latest reply first. Without readable tail prepare visible bodies. Flush cached effects, check `content-visibility:auto` and renew bounded interest. One cancellable 200 ms feedback deadline spans reads/layout. Show ready/error immediately with frame, composer and local retry. Position initially, on prepaint ResizeObserver and on reveal via rAF/visibility. Wheel, touch, scrollbar and keyboard [reading intent](flower-streaming-stability.md#shared-conversation-presentation) pause follow. Scroll alone or a clipped gesture without earlier history cannot. Sort newest creation then ascending ID. [Body queue and retry](flower-live-timeline.md#bodies-and-transport)

Published adapters use reading sessions. Only others fetch receipt intervals on scroll. Hide and disable root/child until aligned. Queue visible bodies newest first at positioned tail. Close/reselect cancels and fences late reads.

## Continuous history and concurrent activity

Page authorized root/child siblings (≤40 rows/64 KiB). Open only messages, process titles and public events. Expand process/sequence for children, inspect tools for versioned details. Leave outer target unresolved during teardown without anchor read. [Folded sequences](flower-tool-sequences.md)

Reuse the last closed historical process’s verified first page per document (≤128 KiB with text). Recheck generation, process revision and terminal run. Anchor title through reversible reduced-motion-aware transitions with equal first-prose spacing. Closing live work or pending reads releases children immediately. Show slow read and Retry by header.

Keep visible/focused/selected rows, detail and anchors through paging/live changes. Reserve measured gaps. Refill either edge with one delayed notice across pages. Velocity/latency can advance demand one viewport within existing slots/page size. Reserve prepend room for short collapsed tails until filled or offscreen. Reset temporary geometry on preparation. Observe mounted rows and correct prepaint. Hidden folds and idle pages never read.

`ReadingTail` supplies controls, current facts and transient items. Pages own history, compactions and parent receipts. Open root page, usage, goal, lifecycle and first four per pending set atomically. Join drafts at resident execution watermark. Preserve ordered deltas across refresh, fencing explicit invalidation. On leaf change refresh mounted siblings, retaining closed descendants and position. Sample anchors at publication. Use summary titles. Resolve file targets on demand.

Outside preparation show Latest above composer when away from tail. Follow installed tail smoothly, retiring room on arrival. Otherwise replace demand with one bounded read. Admit by reading/observer revision and membership despite equal versions or full-view watermarks. Retire only stale refresh marker.

Keep bookmarks and manual disclosures for up to twelve destinations per surface. Restore under current authority. Ancestor close cancels descendants and blocks late focus/reopening. Preserve tool/report previews and reconnect authorized consumers. Empty Activity uses upstream defaults/order. Localize unknown outcomes. Runtime owns live versions. [Read confirmation](flower-read-state.md)

## Detail read ownership

Floret owns summaries, windows and bodies. ThreadCache coordinates 12 entries for navigation, command confirmation and reference preflight. Cancel reads independently of workspace stream. Desktop admits exact thread-scoped POSTs for siblings, controls, lookup, children and details. Separate observer release from mutation. Test native scroll and nested disclosure via Desktop bridge and direct Runtime.

# Boundaries

Reauthorize Stop despite Floret’s bounded verified host-work cache. Published locators accelerate preparation. Cold preparation yields between cancellable transactions independently of UI readiness. Preserve published checksummed modules, vocabulary-scoped digest-only token caching, attribution and budgets.

[Sidebar](flower-thread-sidebar.md) owns rows, rename, pending work and pins. `summary_unavailable` keeps known history read-only. Invent no cold title, time or detail. Late markers cancel preparation. Healthy replacement restores selection. Back off transient failures while demanded. [Recovery](flower-live-timeline.md#retention-and-recovery)

# Evidence

`threadDetailLoader.test.ts` and continuous-history browser tests cover selection/retry. Latest run may differ from original request/range run after retry. Register clipped wheel distance before anchor movement. For frozen incidents, `scripts/qualify_flower_folded_request.mjs --fixture=... --request-ordinal=... --output=...` verifies visible request text after one trusted wheel.
