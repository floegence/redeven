---
type: UI Contract
title: Flower activity disclosure interaction
tags: [ai, flower, activity, interaction, accessibility]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Desktop and Env display canonical Floret facts under one transcript viewport owner. Identity binds thread/run/turn/item; canceled gestures activate nothing and disposal releases gestures without losing inspectable content. Tool sequences own grouping, while selected details remain authorized, exact and accessible.

# Contract

## Content and identity

Align prose/Activity/progress/Goal with composer. Full-row Details retains intent/result; chevron follows `aria-expanded`. Read exact UTF-8/whitespace on demand, 16 KiB chunks/128 KiB windows with yields. Hide/close/navigation cancels demand.

Reserve visible space from disclosure through the first result row. Replace the placeholder with the saved details or, once the canonical read confirms their absence, the appropriate empty state. A failed read retains its recovery action. Preserve the focused header and viewport when the published revision changes. Pin each detail read to one revision, cancel obsolete demand and never display a late result in its successor.

Apply the [measured disclosure motion](flower-turn-process-disclosure.md#placement-and-motion) to details, including asynchronous payloads. Expanding a terminal command or local output changes the clipping height without replacing the selected text. The same transcript anchor owns these secondary controls. Reduced motion and direct manipulation settle to natural layout.

Keep Thread Query/Read technical names + localized intent; [query contract](../ai/flower-thread-queries.md) owns privacy/limits. Search shows actual call result/error, even URL-only. Batch reads retain ordered files/types/ranges and confirmed outcome, no invented range/code control/authority. Exact name/path/error reachable on touch/truncation. Model retains content/continuation.

Floret's bounded redacted edits survive restart/Fork. Both folded and expanded headings show the published filename and first known hunk line before whole-call counts. Additions use a green plus and deletions a red minus. Running edits show available input counts as a preview. Run command + supplied description, command in Details. Distinguish redaction, invalid UTF-8 and truncation. Observe inline size only. Computer retains typed failure/blank/unavailable and frame/wait/index/read identities. `completed_reads` is scope, not retry safety or continuing authority.

## Saved output and interruptions

Cards/details share public file payload; only confirmed target refs navigate. Failed read shows saved diagnosis/partial text; zero lines needs confirmed empty. Reload transient detail failure only. Never fill history from today's file. Expand local text without fetch; Details may request authorized metadata. Explicit More reads one 8,000-byte canonical page for exact thread/turn/run/call. Saved edits use the same per-file diff grid as the preview. Keep hunk line numbers and decoded code across page boundaries. Only known omissions; reauthorize contiguous next/back. Keep page on transient failure, clear stale/unauthorized. Capture completeness ≠ execution outcome; no replay.

`TARGET_OBSERVATION_UNAVAILABLE` retains diagnosis/actions, not failure count. Report confirmed time/operation exhaustion neutrally, permission/unknown effects as attention, other errors as failures. Original diagnostics keyboard-accessible; never classify legacy prose.

## Viewport/input

One scroll owner. [Sequences](flower-tool-sequences.md#geometry-and-input), [child tasks](flower-subagent-detail.md#task-presentation) and [edits](flower-message-editing.md#interaction-and-reading-position) own controls. Input/selection pauses follow; clearing selection, layout or runtime cannot resume. [Send/Latest](flower-turn-launcher.md#immediate-send-feedback) restores unless newer reading/navigation. Anchor before paint; autosize holds entry extent.

Prose and tools in main, child and side conversations share one growth trajectory. A new bottom preserves position and velocity. Critical damping settles a 25 px line in about 210 ms. Ordinary bursts travel at most 0.96 px/ms. Above 624 px, allow proportional catch-up and let damping slow the motion instead of cutting velocity as the backlog shrinks. A 2,000 px burst settles within one second without a final jump. An isolated missed frame advances by at most the preceding frame interval; sustained slower displays retain their cadence up to 32 ms per step. Reuse one geometry frame and defer scans on motion-only frames. Initial positioning, navigation, resize and shrink are immediate. Latest takes 220 ms and excludes temporary room. Respect reduced motion and cancel on hide, rebind or disposal.

## Thinking and motion

First/last canonical receipt timing survives history/reconnect/restart/Fork; continuation reopens. The standalone disclosure component distinguishes receipt from compute, <1 ms and Not recorded; never infer totals. CSS petals clockwise/fade over 2.4 s, static on settlement/cancel/disconnect. Reversible open/close 180/140 ms; sequence handoff 260 ms. Ordinary transcripts [omit reasoning](flower-live-timeline.md).

Turn, tool and [sequence headings](flower-tool-sequences.md#geometry-and-input) share one reveal. Lay out the full accessible text and hit target immediately. Bring the text into focus from left to right. On edits, keep the common grapheme prefix sharp and continue from the current visible edge if a previous edit is still resolving. Fade in the chevron last, after the text is clear. Clock ticks, history, reconnect, manual disclosure and reduced motion skip the reveal.

Fresh activity entrances take at most 360 ms and reserve room over 220 ms. Keep one claim through promotion and settlement. Hidden, restored or late mounts beyond 450 ms consume the claim statically. Auto-fold waits for fresh title motion and reading protection. Only prose presentation waits for sequence close. Deliver failures, approvals and actions immediately. Release motion on hide, navigation and disposal.

# Boundaries

Presentation adds no canonical lifecycle, reconstructed input or file/process/approval authority. Transport stays live.

# Evidence

flowerScrollTail.ts and streamingStability browser/frame tests cover layout, retargeting, displacement, selection and cancellation. tool_activity_details.go owns source projection; flowerActivityTitleReveal.ts/activityTyping browser tests cover provenance, geometry, navigation/preferences and cleanup.
