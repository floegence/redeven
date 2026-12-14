---
type: UI Contract
title: Flower consecutive tool sequences
tags: [ui, flower, activity, thinking, disclosure, accessibility]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

Desktop/Env group consecutive public activities. Prose/users/interactions/compaction/approvals/non-tool errors and unconfirmed Goal operations break groups. Confirmed applied Goal sets and successful no-op Goal reviews bridge adjacent activity. Goal/Web Search calls remain tools. Scoped child calls/reports/completion/attention/waits join; unknown parent/other waits break.

# Contract

## Membership and counts

Group ≥2 same-thread/turn/run nodes including a tool. First member anchors the disclosure through publication. Hidden reasoning cannot create a group or a heading. Preserve published groups and their tool order. Saved search outcomes group with local tools. Headings/previews retain first query, additional count and reported sources, or page target and find pattern, through reopening. Inspect full terms and sources on demand. Show each unknown outcome once. Singletons may settle prior work and retain inspection. Answered inputs, uncertain parents and invalid outcomes break groups. Confirmed empty assistant text has no row or gap. A settled cancellation joins adjacent activities in its original position, including when background work settles later. Count cancellations separately from failures and label the canceled member on expansion. Deferred bodies, final replies, approvals and uncertain effects on canceled calls preserve boundaries. Unknown text proves no continuity. [Read interruptions](flower-activity-interaction.md#saved-output-and-interruptions)

Show counts, failures and unconfirmed outcomes only with exact boundary/item/event coverage. Otherwise show the neutral group label. Sparse islands share maximal proof from accepted endpoints or ≤8 indexed reads per baseline. Streaming performs none. Scope changes, hidden prose/compaction/interactions and unknown, active or unsafe facts invalidate proof. Surviving endpoints retain ephemeral proof. Expand ≤40 members/page without tail resampling.

## Disclosure and bodies

First paint uses the same sequence membership as publication. A single ordered projection within the turn starts or closes a group at each proven boundary, including intermediate draft prose. Each group owns its draft members, heading and counts. Publishing their members preserves the disclosure identity. Reading a sole sequence displays its members directly. If later prose makes the sequence independently foldable, only an explicit choice keeps it open. Public rows and previews follow the [transcript visibility contract](flower-live-timeline.md).

Private conversations place live tools in their owning turn using the same timeline as the parent. Once that turn appears in the child's history, its disclosure reconciles current activity, counts and published members by thread, turn, run and item. Reads and actions use the child's parent-scoped adapter. Child message wrappers add no outer vertical margin; the shared timeline alone owns spacing between adjacent visible blocks.

In the published timeline a complete activity-only process starts behind one turn button showing turn status and known totals. While folded, the active turn shows its current activity on a separate, noninteractive line below that button. Opening a sole sequence reveals its members directly. Mixed prose, incomplete reading windows and attention boundaries retain their chronological rows. Count approval-bearing tools only from a complete process page. On inspection, use the matching authorized Floret item and leaf for the approval decision. Unknown decisions remain explicit. Pending actions stay in the composer, whose permission selector applies to the next turn.

Start groups collapsed. A group button shows either the current activity preview or its group summary. Opening switches to the summary and displays the members below. Show running tools on one line with icons, descriptions and timing, even after draft eviction. Between activities show the latest finished tool in settled style, breaking ties by journal order. Page headings with their parent. Count scoped live/published IDs once per group and turn. Hide unresolved totals. Show proven nonzero failures in the summary. Opening shows ordered previews and loading status. Failed reads retain previews and offer retry. Check wide and narrow gaps, including before final prose.

Localize draft reads and edit-receipt lookups separately. Fold live failed canvas reads by identical recorded validation cause only. Other tools, causes and unclassified errors stay separate. Error prose and hidden bodies cannot prove repetition.

Mere visibility during paging does not expand a formerly standalone member. Retain actual focus, gesture, selection, inspected details, offsets and manual choices. Expansion exposes public members in order within one accessible controlled region before scroll correction. Omit inactive, uninspected interiors and empty wrappers. Retained collapsed details are hidden/inert. Preserve boundaries, previews, turn controls, anchors and title motion. Key choices by execution and occurrence, even when a provider reuses a call ID. An argument preview shares the first call's projected item ID; it cannot rename another occurrence.

## Progressive completion

Main, SubAgent and private transcripts use the same reading session and process projection. Apply the accepted runtime frame and its journal leaf in one presentation update. Server and client text coalescers only merge within one leaf and cannot consume a reading-change boundary. Releasing a page or navigation operation wakes the reader of a pending leaf, even on failure, without needing another stream event. A streamed reply stays visible once, in its published position, until its committed body is readable. Separate private authorization and read receipts do not imply a separate display lifecycle.

The published turn owns its calls through settlement, including while its final reply is visible. Join live and published rows by Floret's outer occurrence ID, not the provider call ID or the activity label. Group and turn headings read the same ordered occurrences: a confirmed outcome cannot revert to a ticking timer. A final reply does not settle a tool; background processes have their own lifetime. If sibling page reads cross a journal append, discard the mixed pages and read the newly witnessed leaf together, without waiting for navigation or polling on text updates.

Only explicit opening completes boundaries. If the first node changes, transfer anchor/focus/detail before paint. Preserve newer facts on immutable page arrival. Mutable members join the bounded tail. Fence thread, connection, navigation, document and collapse. An abort-ignoring transport retains its slot until settlement. Parent receipts reuse interval events.

## Geometry and input

Space adjacent visible turn blocks 0.75 rem apart in main and private conversations, including the final reply. An interaction still separates tool groups, but occupies a row only when it shows a receipt or a details control. Turn/reading rows own the gap; parent events and private messages add no outer margins. Keep members compact inside an expanded sequence.

In main and child timelines, a new live disclosure makes room over 220 ms, including its gap. When a folded heading changes or a published group replaces a live tool, retain its baseline and row height. Show the complete new label immediately, easing opacity from 0.82 to 1 over 180 ms. Do not translate the text, type over it, paint another copy or restart on clock ticks. Preserve the button, focus and final hit target. History, paging, manual reopening and reduced motion do not replay arrival. [Turn completion](flower-turn-process-disclosure.md#placement-and-motion)

Keep one baseline for parallel calls and localized statistics. Truncate within each field, retain the full accessible label and give failure counts priority. Ease elapsed and chevron offsets independently of the title. Settled and offscreen icons do not run decorative tracks.

Align the full-width keyboard button with tool and Goal rows. Use a transparent resting surface and regular secondary text for settled work. Place the chevron beside the count, timing or description. Opening emphasizes the total and indents once. One measured viewport reveals all members, including rows moved from other message owners. While waiting for members, retain a known preview at its normal height and announce loading without adding another line. On close release demand immediately, keep the outgoing rows inert until the edge reaches its target, then restore the preview or remove the body. Draw the guide from the summary icon center to the last elbow. Keep its 1.5 rem hit area (2.75 rem touch) clear of controls. Deep fold restores the button to view. Reduced motion is immediate.

Use 13 px/18 px labels and 2 rem rows (2.75 rem coarse). Expanded sequences use native transcript scrolling without size limits. Chain detail scrolling at edges. Support narrow, touch, focus and forced colors on both hosts.

# Boundaries

Grouping is presentation only. Canonical timeline, Activity and turn owners retain execution, context, outcomes and lifecycle.

# Evidence

`internal/flower_ui/src/flowerToolSequences.test.ts`, `internal/envapp/ui_src/src/ui/FlowerSurface.toolSequences.browser.test.tsx`, `FlowerSurface.readingSequence.browser.test.tsx`, `FlowerSurface.parentEvents.browser.test.tsx`, `FlowerToolSequenceNode.tsx`, `flowerToolSequenceLayout.ts`.
