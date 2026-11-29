---
type: UI Contract
title: Flower conversation selection and detail reads
tags: [flower, navigation, cancellation, recovery, detail]
lifecycle: contract
reviewed_at: "2026-11-28"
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
Root and child transcripts use the same authorized sibling pages. At open and during upward scrolling the root contains only directly visible messages, process titles and public events. Crossing a closed turn does not enumerate its tools. Opening a process or sequence requests its direct children; opening a tool requests that occurrence's version-bound detail. Pages contain at most 40 rows and 64 KiB. Large prose uses bounded fixed-source reads, not a growing preview presented as the finished message.

Native scrolling reads bounded canonical windows, preserving visible/focused/selected rows, details and anchors through live updates. A missing interval reserves only measured space. Unmeasured boundaries remain readable in either direction without adding height; hidden disclosures do not trigger reads. Refill the interval itself, never skip beyond it. One blocked reading operation retains one loading notice across pages. During movement, recent latency and velocity may advance the adjacent read by at most one viewport; no larger pages, extra read slots or idle traversal. Collapsed short tails retain prepend room until outside view/filled; resize corrects anchors, destination preparation clears temporary geometry. Attach observation after mount and correct before paint without new reads/disclosures.

The control subscription selects `ReadingTail`: pending controls, current facts and transient items. Committed members come from the page owner, including historical compaction and parent receipts. The observed leaf can invalidate mounted siblings; a refresh does not open new descendants or promote a historical reader to the latest page. Sample the reading anchor at publication, not when the network request was sent.

Root and child openings use one committed snapshot for the root page, current usage, goal, lifecycle and the first four entries of each pending control set. Drafts join at the resident execution watermark. Keep applying ordered deltas during routine control refreshes. Fence the interest on explicit invalidation. Reading a tool title needs only its published summary. Resolve interactive file targets on demand.

Latest sits above composer away from actual tail, including historical-window bottom, and hides during preparation. Installed tail scrolls smoothly and retires room on arrival; otherwise cancel old demand, install one bounded tail interest and reveal without page walking. Root/child share this owner. Reading/observer revisions admit baselines; equal canonical versions cannot deduplicate distinct membership. Full-view watermarks cannot suppress reading baselines; retire stale refresh markers without touching newer interest/budgets.

Disclosure and scroll bookmarks belong to the individual client and are not read receipts. Warm navigation can retain node identities and offsets for up to twelve destinations per surface, never the prior reader's authority. A restored child is read under its current owner. Closing an ancestor cancels its pending work; a late response cannot reopen it or steal focus.

Tools/reports retain previews. Existing owner reads authorized bodies; collapse/navigation/disposal cancels unused demand, reconnect restores consumers. Empty Activity uses upstream defaults/source order. Unknown tool outcomes stay localized/readable, never success/retry/malformed. Published source-backed summaries avoid full tool enumeration; Runtime document owns live records/versions. No universal latency/expanded-output memory guarantee.

## Detail read ownership
Floret owns summaries/windows/bodies. ThreadCache has12entries and one bounded coordinator for navigation, command confirmation and reference preflight; cancellation never reconnects workspace stream.

Desktop admits the adapter's exact thread-scoped POST reads for sibling pages, controls, lookup, children and tool details through its main-process route policy. The same paths support read cancellation; releasing an observer or mutating a thread is not a cancellable read. Exercise scrolling and nested disclosures through the Desktop bridge as well as the direct runtime transport.

# Boundaries

Floret owns the bounded cache of verified host-work bindings used to compute stop eligibility. The host still reauthorizes all targets; no cached display result grants control. Gap prefetch does not show a reading notice unless missing space actually obstructs the viewport at the feedback deadline.

Published Floret source locators reduce execution preparation reads. Host retains windows/visibility/input state; older-history first-use preparation yields between cancellable transactions, separate from transcript readiness and never permission for full-history UI reads. Qualification uses checksummed published modules, no sibling wiring. Vocabulary-scoped digest-only token cache changes no attribution/budgets/storage.

[Sidebar](flower-thread-sidebar.md) owns rows/rename/pending/pins; detail completion never marks unseen content read. View/Summary remain upstream. summary_unavailable preserves known history read-only; cold selection invents no detail/title/time, late marker cancels preparation, healthy replacement restores selection. Transient failures retain demand with capped backoff; elapsed time cannot fail connected slow reads.

# Evidence

`threadDetailLoader.test.ts` and the continuous-history browser suite cover selection and retry. A retried turn's latest run can differ from the request and range's original run. Register clipped wheel distance before a ready page moves the anchor. For a frozen incident, run `scripts/qualify_flower_folded_request.mjs --fixture=... --request-ordinal=... --output=...`; it verifies visible request text after one trusted wheel, not just DOM or HTTP presence.
