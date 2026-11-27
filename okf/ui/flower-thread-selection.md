---
type: UI Contract
title: Flower conversation selection and detail reads
tags: [flower, navigation, cancellation, recovery, detail]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

Acknowledge navigation before transcript work. One loader owns select/reselect/reconnect/retry; position transcript/active sequence before reveal. Restored labels/groups/turns are static; folded turns cannot block readiness and manual folds retain labels.

# Contract

## Selection and navigation
Rail feedback precedes commit by two animation callbacks plus a task on first entry. Replacing a displayed transcript allows two additional compositor frames before expensive DOM replacement; hidden documents skip frames. Latest intent supersedes work; summaries cannot bypass it. Reveal the verified, complete, positioned latest reply without waiting for earlier bodies. Without a readable tail, prepare visible bodies before reveal, not overscan. Cached windows renew bounded interest only when needed. Cancellation cannot release newer selection.

An explicit selection with a connected observer starts its bounded tail read during rail feedback. Commit consumes that same request only for the matching thread, selection, observer epoch and reading revision. Navigation cancels superseded reads. Do not fetch on hover, install an obsolete window, or skip authorization on a warm hit.

During transcript teardown a disclosure without a reading anchor does not resolve its outer target. [Folded sequences](flower-tool-sequences.md) keep uninspected interiors out of the DOM; this does not virtualize visible history or change native scrolling.

No smooth initial positioning/timer fallback. One cancellable200ms feedback deadline spans reads/layout without delaying ready/error. Navigation/new chat/disposal cancels feedback; frame/composer persist, body failures retry locally. Cached destinations flush effects and check contentVisibilityAuto. ResizeObserver corrects above-viewport growth before paint; rAF/visibility handles reveal. No polls/per-row observers. Explicit wheel/touch/scrollbar/keyboard pauses follow, not mere scroll events. Two slots prioritize visible/margin bodies, cancel stale demand and reuse ThreadCache immutable content. Growth/refresh/completion preserves text/selection. [Live delivery](flower-live-timeline.md) owns retry. Open Latest; restoration is separate. Sort creation descending then ID ascending.

## Continuous history and concurrent activity
Open the verified latest window in natural top flow; only overflowing content scrolls to its real end. The 50 ms opening prefix can include a certified process boundary and adjacent dialogue within 8 KiB. After reveal, a short folded latest window can prepare one request preview without delaying the composer. Prepend offscreen while pinned to an already overflowing tail; otherwise adopt on upward input. Use one exact-leaf Floret range and one adjacent user item within 150 ms and 8 KiB. A same-run request locates the dialogue; it does not certify, count or join the intervening activity. Keep the gap pageable, including failures and compactions. Opening its turn reads an adjacent page from the request; never claim a tool sequence spans that gap. Unresolved work cannot supply this shortcut. Install settled context as reading history, not observed membership. Preserve typing, selection and manual disclosure.

Native scrolling reads bounded canonical windows, preserving visible/focused/selected rows, details and anchors through live updates. A missing interval reserves only measured space. Unmeasured boundaries remain readable in either direction without adding height; hidden disclosures do not trigger reads. Refill the interval itself, never skip beyond it. One blocked reading operation retains one loading notice across pages. During movement, recent latency and velocity may advance the adjacent read by at most one viewport; no larger pages, extra read slots or idle traversal. Collapsed short tails retain prepend room until outside view/filled; resize corrects anchors, destination preparation clears temporary geometry. Attach observation after mount and correct before paint without new reads/disclosures.

While the live tail is installed, root and child readers reuse the single adjacent-window response for settled items at the same canonical leaf and exact retained anchor. The independent read extends the local document, not live membership. Folded navigation reads the canonical skipped range with only its anchor retained, not a copy of the mounted rows. Latest stays local and cancels an outstanding preview. Background previews stay quiet while there is room to read; a reader stalled at the boundary for 350ms sees the same single localized loading notice used for visible content, outside scroll layout. Keep readable content and local failure actions. Mutable items, compaction metadata and unverified paths retain observed-window admission; a plain item page alone cannot supply historical decorations.

Latest sits above composer away from actual tail, including historical-window bottom, and hides during preparation. Installed tail scrolls smoothly and retires room on arrival; otherwise cancel old demand, install one bounded tail interest and reveal without page walking. Root/child share this owner. Reading/observer revisions admit baselines; equal canonical versions cannot deduplicate distinct membership. Full-view watermarks cannot suppress reading baselines; retire stale refresh markers without touching newer interest/budgets.

Collapsed skip-and-retain lets one gesture cross advancing folded-only pages until readable dialogue/canonical edge. Preserve page item/byte caps; stop on no progress, failure, disclosure or newer navigation. Explicit disclosure immediately shows cached rows then completes only its sequence with one request/document,40records/page, finite horizon. No replacement observer/full-content button. Delay geometry-neutral indicator150ms; cancellation hides it, only failure exposes Retry. Disclosure/thread/child/Latest cancels obsolete gaps; headers follow canonical order and transfer focus.

Tools/reports retain previews. Existing owner reads authorized bodies; collapse/navigation/disposal cancels unused demand, reconnect restores consumers. Empty Activity uses upstream defaults/source order. Unknown tool outcomes stay localized/readable, never success/retry/malformed. Published source-backed summaries avoid full tool enumeration; Runtime document owns live records/versions. No universal latency/expanded-output memory guarantee.

## Detail read ownership
Floret owns summaries/windows/bodies. ThreadCache has12entries and one bounded coordinator for navigation, command confirmation and reference preflight; cancellation never reconnects workspace stream.

# Boundaries

Floret owns the bounded cache of verified host-work bindings used to compute stop eligibility. The host still reauthorizes all targets; no cached display result grants control. Gap prefetch does not show a reading notice unless missing space actually obstructs the viewport at the feedback deadline.

Published Floret source locators reduce execution preparation reads. Host retains windows/visibility/input state; older-history first-use preparation yields between cancellable transactions, separate from transcript readiness and never permission for full-history UI reads. Qualification uses checksummed published modules, no sibling wiring. Vocabulary-scoped digest-only token cache changes no attribution/budgets/storage.

[Sidebar](flower-thread-sidebar.md) owns rows/rename/pending/pins; detail completion never marks unseen content read. View/Summary remain upstream. summary_unavailable preserves known history read-only; cold selection invents no detail/title/time, late marker cancels preparation, healthy replacement restores selection. Transient failures retain demand with capped backoff; elapsed time cannot fail connected slow reads.

# Evidence

`threadDetailLoader.test.ts` and the continuous-history browser suite cover selection and retry. A retried turn's latest run can differ from the request and range's original run. Register clipped wheel distance before a ready page moves the anchor. For a frozen incident, run `scripts/qualify_flower_folded_request.mjs --fixture=... --request-ordinal=... --output=...`; it verifies visible request text after one trusted wheel, not just DOM or HTTP presence.
