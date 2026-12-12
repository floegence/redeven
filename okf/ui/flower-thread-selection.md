---
type: UI Contract
title: Flower conversation selection and detail reads
tags: [flower, navigation, cancellation, recovery, detail]
lifecycle: contract
reviewed_at: "2026-12-11"
---
# Summary

Acknowledge navigation before transcript work. One loader owns select/reselect/reconnect/retry; position transcript/active sequence before reveal. Restored labels/groups/turns are static; folded turns cannot block readiness and manual folds retain labels.

# Contract

## Selection and navigation

On first entry, paint rail feedback across two animation callbacks and a task before committing. Replacing a visible transcript allows two additional compositor frames. Hidden documents skip frames. Only the latest explicit selection can commit. If already connected, start the authorized tail read during feedback and reuse it only for the same thread, selection, observer epoch and reading revision. Warm hits reauthorize. Cancel superseded work. Hover and summary arrivals do not select.

Open Latest. Reveal the verified, positioned complete latest reply without waiting for earlier bodies. If no readable tail exists, prepare visible bodies first. Cached destinations flush effects, check `content-visibility:auto` and renew bounded interest as needed. One cancellable 200 ms deadline spans read/layout feedback without delaying ready/error. Retain frame and composer, retry body failures locally. Use immediate initial positioning, ResizeObserver before paint and rAF/visibility on reveal. Explicit wheel, touch, scrollbar or keyboard input pauses follow. Scrolling events alone do not. Sort by descending creation then ascending ID. [Body queue and retry](flower-live-timeline.md#bodies-and-transport)

For adapters without published reading pages, scroll intent pages the receipt interval. Root and child destinations stay hidden and inert until initial receipts align. At the positioned tail, request missing visible bodies newest first through the shared read queue. Closing or reselecting a destination cancels its requests; late replies cannot reopen it. Published-page adapters keep their own reading session and must not issue a parallel receipt page request on scroll.

## Continuous history and concurrent activity

Root and child windows page authorized direct siblings, ≤40 rows and 64 KiB per page. Opening shows messages, process titles and public events. Crossing closed work reads no interiors. Expanding a process or sequence reads direct children. A tool reads version-bound details on inspection. During teardown, a disclosure lacking a reading anchor leaves its outer target unresolved. [Folded sequences](flower-tool-sequences.md)

The current reading document can reuse the most recently closed historical process's verified first page (up to 128 KiB including hydrated text). Reopening checks the published generation, process revision and terminal run. Historical disclosure keeps the title anchored through a reversible height transition and honors reduced motion. The first line of prose below the summary has the same spacing when folded and expanded. Closing the active run or a pending read releases its children immediately so later updates can proceed. A slow first read shows status beside the clicked header and offers a local retry on failure.

Preserve visible/focused/selected rows, details and anchors through sliding windows and live updates. Only measured gaps reserve height. Refill the missing interval from either edge. Keep one loading notice across pages while obstructed at the deadline. While moving, velocity and recent latency can advance adjacent demand by one viewport within the same slots and page size. A collapsed short tail retains prepend room until filled or outside view. Clear temporary geometry at destination preparation. Observe after mount and correct before paint. Hidden disclosures and idle pages create no demand.

`ReadingTail` controls supply pending controls, current facts and transient items. Committed history, compactions and parent receipts come from published pages. One opening snapshot binds root page, usage, goal, lifecycle and first four of each pending set. Drafts join at the resident execution watermark. Apply ordered deltas through routine control refresh, fence explicit invalidation. A leaf change refreshes mounted siblings, preserving closed descendants and historical position. Sample anchors at publication. Titles use summaries, interactive file targets resolve on demand.

Latest sits above the composer away from the real tail, including the bottom of a historical window. Hide it during preparation. Smoothly follow an installed tail and retire room on arrival, otherwise replace old demand with one bounded tail read. Admit by reading/observer revision and membership even at equal canonical versions. Full-view watermarks cannot suppress reading baselines. Retire only the stale refresh marker.

Keep client bookmarks and manual disclosures for up to twelve destinations per surface. Restore under the current authority. Closing an ancestor cancels descendant work and prevents late focus or reopening. Tools/reports retain previews and authorized consumers reconnect. Empty Activity follows upstream defaults and source order. Localize unknown tool outcomes. Runtime owns live record versions. [Read confirmation](flower-read-state.md)

## Detail read ownership

Floret owns summaries, windows and bodies. ThreadCache's 12-entry coordinator serves navigation, command confirmation and reference preflight. Cancel reads independently of the workspace stream. Desktop admits exact thread-scoped POSTs for sibling pages, controls, lookup, children and details. Observer release and mutation use separate paths. Exercise native scrolling and nested disclosure through both the Desktop bridge and direct Runtime.

# Boundaries

Host reauthorizes Stop despite Floret's bounded verified host-work binding cache. Published source locators accelerate execution preparation. Cold preparation yields between cancellable transactions independently of UI readiness. Keep published checksummed modules and vocabulary-scoped digest-only token caching with original attribution and budgets.

Sidebar owns rows, rename, pending work and pins. `summary_unavailable` preserves known history read-only. Cold failures invent no title, time or detail. A late marker cancels preparation and a healthy replacement restores selection. Back off transient failures while demand remains. [Sidebar](flower-thread-sidebar.md) · [Recovery](flower-live-timeline.md#retention-and-recovery)

# Evidence

`threadDetailLoader.test.ts` and the continuous-history browser suite cover selection and retry. A retried turn's latest run can differ from the request and range's original run. Register clipped wheel distance before a ready page moves the anchor. For a frozen incident, run `scripts/qualify_flower_folded_request.mjs --fixture=... --request-ordinal=... --output=...`; it verifies visible request text after one trusted wheel, not just DOM or HTTP presence.
