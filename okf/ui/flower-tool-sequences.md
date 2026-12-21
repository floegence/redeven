---
type: UI Contract
title: Redi consecutive tool sequences
tags: [ui, flower, activity, thinking, disclosure, accessibility]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Desktop/Env group consecutive public activities. Prose/users/interactions/compaction/approvals/non-tool errors and unconfirmed Goal operations break groups. Confirmed applied Goal sets and successful no-op Goal reviews bridge adjacent activity. Goal/Web Search calls remain tools. Scoped child calls/reports/completion/attention/waits join; unknown parent/other waits break.

# Contract

## Membership and counts

Group ≥2 same-thread/turn/run nodes including a tool. Anchor on first member and retain published order. [Thinking records](flower-live-timeline.md) fold with their tools and never count as members, calls or failures. Render a complete one-call sequence directly without an extra heading. Saved searches join local tools. Preserve first query, additional count and sources or page target/find pattern on reopen. Inspect terms/sources on demand. Show unknown outcomes once. Singletons retain inspection and may settle prior work.

Break at answered inputs, uncertain parents, invalid outcomes or unknown text. Confirmed empty assistant text leaves no gap. Join settled cancellations in place even after late background settlement. Count separately from failures and label on expansion. Preserve deferred body, final, approval and uncertain-effect boundaries. [Read interruptions](flower-activity-interaction.md#saved-output-and-interruptions)

Show counts, failures and unconfirmed outcomes only with exact boundary/item/event coverage. Otherwise show the neutral group label. Sparse islands share maximal proof from accepted endpoints or ≤8 indexed reads per baseline. Streaming performs none. Scope changes, hidden prose/compaction/interactions and unknown, active or unsafe facts invalidate proof. Surviving endpoints retain ephemeral proof. Expand ≤40 members/page without tail resampling.

## Disclosure and bodies

Project draft through publication once in turn order. Split at proven boundaries including draft prose. Keep each disclosure’s identity, heading, counts and members. Show sole sequence members directly. While a manually inspected detail remains open, retain its group layout and suppress automatic ancestor folding through completion. Release after the last inspection closes or unmounts. Explicit group choices still apply; reading members alone never pins a group. Follow [transcript visibility contract](flower-live-timeline.md).

Private turns share parent timeline. Reconcile live activity, published members and counts by thread/turn/run/item through history admission. Use parent-scoped child adapter for reads and actions.

Fold complete activity-only work under one status/totals button with live preview on a separate noninteractive line. Preserve chronology for mixed prose, gaps and attention. Count approval tools only with complete process page. Inspect decisions by authorized Floret item/leaf and flag unknowns. Composer owns pending actions and next-turn permission.

Collapsed by default, show summary or current preview. Opening shows summary above ordered previews with loading or local retry. Retain one-line running icons, descriptions and times past draft eviction. Between tools show latest settled tool by finish then journal order. Page headings with parent. Count scoped live/published IDs once per group/turn. Hide unresolved totals and show proven failures. Check gaps through final prose at all widths.

In an active folded turn, running calls take priority. A no-op compaction leaves the published sequence preview intact. When confirmed blank prose joins individual tools, use the last tool itself at the known tail of the same turn and run. Never infer a heading from counts, reuse a Goal receipt or cancellation as the latest result, or open members to find a title.

Localize draft reads and edit-receipt lookups separately. Fold live failed canvas reads by identical recorded validation cause only. Other tools, causes and unclassified errors stay separate. Error prose and hidden bodies cannot prove repetition.

Paging alone never expands former singletons. Keep focus, gesture, selection, inspected detail, offsets and choices keyed by execution/occurrence despite reused call IDs. Argument preview shares only first projected call ID. Expose ordered public members in one accessible controlled region before scroll correction. Omit uninspected inactive interiors and empty wrappers. Hide and disable retained collapsed details. Preserve boundaries, previews, controls, anchors and title motion.

## Progressive completion

Main, private, SubAgent, Tessiven, Automations, Apps Build Studio, Projects and terminal conversations share the same [timeline order](flower-timeline-ordering.md). Each reader keeps its own authority and receipts. Publish accepted frames with the journal leaf. Coalescing stops at leaf or reading changes. Page and navigation settlement wake pending reads even after failure. Keep one streamed reply in place until the committed body is readable.

Join live and published calls by Floret outer occurrence ID within one document generation, turn and run. Direct rows, sequence anchors, previews and opened members establish ownership. Keep confirmed overlaps while the call remains live, even after folding or preview retirement. A committed call may update a heading without adding a row. Turn and group counts use the same identities. A late running observation cannot restart a settled tool. Only execution facts settle calls and background work.

Only explicit opening completes boundaries. If the first node changes, transfer anchor/focus/detail before paint. Preserve newer facts on immutable page arrival. Mutable members join the bounded tail. Fence thread, connection, navigation, document and collapse. An abort-ignoring transport retains its slot until settlement. Parent receipts reuse interval events.

## Geometry and input

Separate visible main/private blocks including final by 0.75 rem at turn/reading level only. Interactions always break groups but need rows only for receipts or detail controls. Keep expanded members compact.

Reveal live row and gap over 220 ms. Retain baseline, height, button and focus on replacement/publication. Use [shared heading reveal](flower-activity-interaction.md#thinking-and-motion) across folded calls. Time parallel arrivals independently. Chevron follows all visible titles. Settle paging/manual reopen immediately. [Turn completion](flower-turn-process-disclosure.md#placement-and-motion)

Keep one baseline for parallel calls and localized statistics. Truncate within each field, retain the full accessible label and give failure counts priority. Settled and offscreen icons do not run decorative tracks.

Align full-width keyboard button with tool/Goal rows. Use transparent rest, regular secondary settled text and inline trailing chevron. On open emphasize total and indent once. Measure one viewport across owners. Announce loading over a retained preview without extra height. Closing releases reads immediately and keeps rows inert until settled, then restores preview or removes body. Guide spans summary icon center to last elbow. Keep 1.5 rem target (2.75 rem touch) clear. Reveal button on deep fold. Settle reduced motion immediately.

Use 13 px/18 px labels and 2 rem rows (2.75 rem coarse). Expanded sequences use native transcript scrolling without size limits. Chain detail scrolling at edges. Support narrow, touch, focus and forced colors on both hosts.

# Boundaries

Grouping is presentation only. Canonical timeline, Activity and turn owners retain execution, context, outcomes and lifecycle.

# Evidence

[Publication qualification](../../scripts/check_flower_reply_publication.mjs) streams two real file reads through a scripted provider, checks the blank assistant boundary over HTTP and samples the folded heading in Chromium before opening both rows in one click.

`internal/flower_ui/src/flowerToolSequences.test.ts`, `internal/envapp/ui_src/src/ui/FlowerSurface.toolSequences.browser.test.tsx`, `FlowerSurface.readingSequence.browser.test.tsx`, `FlowerSurface.parentEvents.browser.test.tsx`, `FlowerToolSequenceNode.tsx`, `flowerToolSequenceLayout.ts`.
