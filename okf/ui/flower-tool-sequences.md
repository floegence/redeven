---
type: UI Contract
title: Redi consecutive tool sequences
tags: [ui, flower, activity, thinking, disclosure, accessibility]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Desktop and Env group agent Goal sets and Web Search like other tools. Successful no-op Goal reviews, scoped child calls, reports, completion, attention and waits join. Prose, users, interactions, compaction, approvals, non-tool errors, unlinked Goal changes, uncertain parent events and other waits break groups.

# Contract

## Membership and counts

Group ≥2 same-thread/turn/run nodes including a tool. Anchor first in published order. Fold [thinking](flower-live-timeline.md) with tools, excluding it from members, calls and failures. Show complete single calls directly with inspection and prior settlement. Saved searches join local tools. Restore first query, extra count and sources or target/find pattern. Inspect on demand. Show unknown outcomes once.

Use the typed Goal set operation for membership throughout execution. Apply ordinary status, failure, cancellation, preview and turn folding rules. Only a confirmed match merges the [Goal change](../ai/flower-goals.md) with its tool. Count the call once and preserve the objective in details.

Answered inputs, invalid outcomes and unknown text break groups. Confirmed empty prose leaves no gap. Join even late cancellations in place, counting separately from failures and labeling on expansion. Preserve deferred body, final, approval and uncertain-effect boundaries. [Read interruptions](flower-activity-interaction.md#saved-output-and-interruptions)

Require exact boundary/item/event coverage for counts, failures and unconfirmed outcomes. Otherwise label neutrally. Sparse islands share maximal proof from accepted endpoints or ≤8 indexed reads per baseline, none while streaming. Scope change, hidden prose/compaction/interactions and unknown, active or unsafe facts invalidate proof. Surviving endpoints retain ephemeral proof. Expand ≤40 members/page without resampling tail.

## Disclosure and bodies

Project drafts through publication once in turn order. Split at proven boundaries including draft prose. Retain disclosure identity, heading, counts and members. Open manual inspection preserves layout and blocks automatic ancestor folding through completion until last detail closes/unmounts. Respect explicit choices. Reading alone never pins. [Transcript visibility](flower-live-timeline.md)

Private turns share parent timeline. Reconcile live and published members/counts by thread/turn/run/item through admission. Use parent-scoped child adapter for reads/actions.

Fold complete activity-only work into one status/totals button above a noninteractive live preview. Preserve mixed prose, gaps and attention in order. Count approvals only on complete process page. Inspect decisions by authorized Floret item/leaf, flag unknowns. Composer owns pending actions and next-turn permission.

Default to collapsed summary/current preview. Open ordered previews below summary with loading/local retry. Keep one-line icons, descriptions and times past eviction. Between calls show latest settled tool by finish then journal order. Page headings with parent. Deduplicate scoped live/published IDs per group/turn. Hide unresolved totals. Show proven failures. Check gaps through final prose at every width.

Prioritize running calls in active folds, including parallel calls across approval boundaries. Preserve published preview across no-op compaction. When a preview disappears, retain only a confirmed success or error heading for the same reader, generation, execution, tail group, call count and failure count. Never revive that call from a delayed running sample. Keep each pane independent. For tools joined by confirmed blank prose show last tool at known same-turn/run tail. Never derive titles from counts or opening members, or substitute Goal receipt/cancellation for latest result.

Localize draft reads separately from edit-receipt lookups. Fold only live failed canvas reads sharing a recorded validation cause. Never infer repetition from error prose or hidden bodies.

Paging never expands former singletons. Key focus, gestures, selection, inspection, offsets and choices by execution/occurrence despite reused IDs. Share only first projected call ID with argument preview. Expose ordered public members in one accessible controlled region before scroll correction. Omit uninspected inactive interiors/empty wrappers. Hide and disable retained collapsed details. Preserve boundaries, previews, controls, anchors and title motion.

## Progressive completion

Main, private, SubAgent, Tessiven, Automations, Apps Build Studio, Projects and terminal readers share [timeline order](flower-timeline-ordering.md) with separate authority/receipts. Publish frames with journal leaf. Stop coalescing at leaf/reading changes. Page/navigation settlement wakes reads even on failure. Keep one streamed reply until committed body is readable.

Join and count live/published calls by Floret outer occurrence ID per document generation/turn/run. Direct rows, sequence anchors, previews and open members establish ownership. Retain confirmed live overlaps through folding/preview retirement. Committed calls may update headings without rows. Late observations cannot restart settled tools. Only execution facts settle calls/background work.

Only explicit open completes boundaries. On first-node change transfer anchor/focus/detail prepaint. Immutable pages preserve newer facts. Mutable members join bounded tail. Fence thread, connection, navigation, document and collapse. Hold slot until transport settles even after abort. Reuse interval events for parent receipts.

## Geometry and input

Space visible main/private blocks including final by 0.75 rem only at turn/reading level. Interactions need rows only for receipts/detail controls. Keep expanded members compact.

Reveal live row/gap over 220 ms. Preserve baseline, height, button and focus through replacement/publication. Use [shared heading reveal](flower-activity-interaction.md#thinking-and-motion) for folds. Time parallel arrivals separately. Chevron follows visible titles. Settle paging/manual reopen immediately. [Turn completion](flower-turn-process-disclosure.md#placement-and-motion)

Align parallel calls and localized statistics on one baseline. Truncate per field, prioritizing failures and preserving full accessible labels. Stop decoration when settled/offscreen.

Align full-width keyboard button with tool/Goal rows. Use transparent rest, regular secondary settled text and trailing chevron. Emphasize open total and indent once. Measure one viewport across owners. Announce loading over preview without extra height. Closing releases reads immediately, keeping inert rows until preview restoration/body removal. Guide spans summary icon center to last elbow. Clear 1.5 rem target (2.75 rem touch). Reveal button on deep fold. Respect reduced motion immediately.

Use 13 px/18 px labels, 2 rem rows (2.75 rem coarse), unlimited native transcript scrolling and edge chaining for details. Support narrow, touch, focus and forced colors across hosts.

# Boundaries

Grouping affects presentation only. Timeline, Activity and turn retain execution, context, outcomes and lifecycle.

# Evidence

[Publication qualification](../../scripts/check_flower_reply_publication.mjs) streams two real file reads via scripted provider, checks blank prose over HTTP and samples Chromium’s folded heading before one-click expansion.

`internal/flower_ui/src/flowerToolSequences.test.ts`, `internal/envapp/ui_src/src/ui/FlowerSurface.toolSequences.browser.test.tsx`, `FlowerSurface.readingSequence.browser.test.tsx`, `FlowerSurface.parentEvents.browser.test.tsx`, `FlowerToolSequenceNode.tsx`, `flowerToolSequenceLayout.ts`.
