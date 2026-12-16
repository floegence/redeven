---
type: UI Contract
title: Flower conversation selection and detail reads
tags: [flower, navigation, cancellation, recovery, detail]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Acknowledge navigation before transcript work. One loader owns select/reselect/reconnect/retry; position transcript/active sequence before reveal. Restored labels/groups/turns are static; folded turns cannot block readiness and manual folds retain labels.

# Contract

## Selection and navigation

Starting a new conversation releases the previous thread's reading interest at a higher revision. Keep the workspace stream and settings active. Only adapters without a release operation need a fresh observer.

Before commit paint rail feedback over two animation callbacks and a task. Allow two extra compositor frames over visible transcripts. Hidden documents skip frames. Commit only latest explicit selection. While connected pre-read authorized tail for same thread, selection, observer epoch and reading revision. Reauthorize warm hits and cancel superseded work.

Open Latest. Reveal positioned verified latest reply before earlier bodies. Without readable tail prepare visible bodies. Flush cached effects, check `content-visibility:auto` and renew bounded interest. One cancellable 200 ms feedback deadline spans reads/layout. Show ready/error immediately with frame, composer and local body retry. Position initially, via ResizeObserver prepaint and rAF/visibility on reveal. Wheel, touch, scrollbar and keyboard [reading intent](flower-streaming-stability.md#shared-conversation-presentation) pause follow. A clipped gesture without earlier history or a scroll event alone cannot pause it. Sort newest creation then ascending ID. [Body queue and retry](flower-live-timeline.md#bodies-and-transport)

Only adapters without published reading pages fetch receipt intervals on scroll. Published adapters use their own reading session. Hide and disable root/child until aligned. Queue missing visible bodies newest first at positioned tail. Closing/reselection cancels and fences late reads.

## Continuous history and concurrent activity

Page authorized direct siblings (≤40 rows/64 KiB) at root and child levels. Open messages, process titles and public events only. Expand process/sequence to read children, inspect tool for versioned details. During teardown leave outer target unresolved without reading anchor. [Folded sequences](flower-tool-sequences.md)

A document can reuse the last closed historical process’s verified first page (≤128 KiB including hydrated text). Check generation, process revision and terminal run on reopen. Keep title anchored through reversible reduced-motion-aware transitions and equal first-prose spacing. Closing active work or pending reads releases children immediately. Show slow first read and Retry beside header.

Retain visible/focused/selected rows, detail and anchors through paging/live changes. Reserve measured gaps only. Refill either edge with one delayed loading notice across pages. Velocity/latency can advance demand one viewport within existing slots/page size. Keep prepend room for short collapsed tail until filled or offscreen. Reset temporary geometry on preparation. Observe mounted rows and correct prepaint. Hidden folds and idle pages request nothing.

`ReadingTail` supplies pending controls, current facts and transient items. Pages own history, compactions and parent receipts. Open root page, usage, goal, lifecycle and first four per pending set atomically. Join drafts at resident execution watermark. Apply ordered deltas through routine refresh, fencing explicit invalidation. Refresh mounted siblings on leaf change, preserving closed descendants and position. Sample anchors at publication. Use summary titles and resolve file targets on demand.

Outside preparation show Latest above composer whenever away from true tail. Follow installed tail smoothly and retire room on arrival, else replace old demand with one bounded read. Admit by reading/observer revision and membership despite equal versions or full-view watermarks. Retire only stale refresh marker.

Keep client bookmarks and manual disclosures for up to twelve destinations per surface. Restore under the current authority. Closing an ancestor cancels descendant work and prevents late focus or reopening. Tools/reports retain previews and authorized consumers reconnect. Empty Activity follows upstream defaults and source order. Localize unknown tool outcomes. Runtime owns live record versions. [Read confirmation](flower-read-state.md)

## Detail read ownership

Floret owns summaries, windows and bodies. ThreadCache's 12-entry coordinator serves navigation, command confirmation and reference preflight. Cancel reads independently of the workspace stream. Desktop admits exact thread-scoped POSTs for sibling pages, controls, lookup, children and details. Observer release and mutation use separate paths. Exercise native scrolling and nested disclosure through both the Desktop bridge and direct Runtime.

# Boundaries

Host reauthorizes Stop despite Floret's bounded verified host-work binding cache. Published source locators accelerate execution preparation. Cold preparation yields between cancellable transactions independently of UI readiness. Keep published checksummed modules and vocabulary-scoped digest-only token caching with original attribution and budgets.

Sidebar owns rows, rename, pending work and pins. `summary_unavailable` preserves known history read-only. Cold failures invent no title, time or detail. A late marker cancels preparation and a healthy replacement restores selection. Back off transient failures while demand remains. [Sidebar](flower-thread-sidebar.md) · [Recovery](flower-live-timeline.md#retention-and-recovery)

# Evidence

`threadDetailLoader.test.ts` and the continuous-history browser suite cover selection and retry. A retried turn's latest run can differ from the request and range's original run. Register clipped wheel distance before a ready page moves the anchor. For a frozen incident, run `scripts/qualify_flower_folded_request.mjs --fixture=... --request-ordinal=... --output=...`; it verifies visible request text after one trusted wheel, not just DOM or HTTP presence.
