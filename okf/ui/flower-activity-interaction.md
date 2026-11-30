---
type: UI Contract
title: Flower activity disclosure interaction
tags: [ai, flower, activity, interaction, accessibility]
lifecycle: contract
reviewed_at: "2026-11-30"
---
# Summary

Desktop and Env display canonical Floret facts under one transcript viewport owner. Identity binds thread/run/turn/item; canceled gestures activate nothing and disposal releases gestures without losing inspectable content. Tool sequences own grouping, while selected details remain authorized, exact and accessible.

# Contract

## Content and identity

Align prose, Activity, progress and Goal with composer. Full-row Details keeps intent/result visible and chevron keyed to `aria-expanded`. Read exact UTF-8/whitespace on demand in 16 KiB chunks, 128 KiB windows, yielding between reads. Hide/close/navigation cancels demand.

Keep Thread Query/Read technical labels and localized intent; [query contract](../ai/flower-thread-queries.md) owns privacy/limits. Search shows actual per-call results/errors including URL-only. Batch reads preserve file/type/range order and confirmed outcome; no invented ranges, code controls or extra access. Keep exact name/path/error reachable, including truncation and touch. Model keeps complete content and continuation.

Use Floret's bounded redacted edit summaries/diffs across restart/Fork. Edit headings show the published file name, first known hunk line and whole-call change counts. During execution, show available input counts as a preview. Command headings pair the localized Run command action with the invocation description when supplied. Opening Details reveals the command. Distinguish redaction, invalid UTF-8 replacement and truncation. Observe inline size only, so row growth cannot trigger width measurement. Computer Activity retains typed failures, blank/unavailable and frame/wait/index/read identity. `completed_reads` records scope, not continuing authority or retry safety.

## Saved output and interruptions

Full cards and selected details use the same public file payload. Only confirmed target refs navigate. Failed read shows saved diagnosis and any partial text; zero lines requires confirmed empty window. Only transient detail-read failure offers reload. Never reread today's file to fill history.

Expand clipped local text without fetching. Opening Details may read authorized metadata only. Explicit More reads one 8,000-byte canonical page for the exact thread/turn/run/call. Present saved edit output with decoded line breaks and source characters across page boundaries. Offer only for known omissions, reauthorize each contiguous next/back. Keep current page on transient failure and clear stale/unauthorized pages. Capture completeness and command outcome are independent. No execution replay.

`TARGET_OBSERVATION_UNAVAILABLE` retains diagnostic/actions, not a failure count. Report confirmed time/operation exhaustion neutrally, permission/unknown effects as attention and other errors as failures. Keep keyboard-accessible original diagnostics; never classify from legacy prose.

## Viewport/input

One scroll owner; [sequences](flower-tool-sequences.md#geometry-and-input), [child tasks](flower-subagent-detail.md#task-presentation) and [edits](flower-message-editing.md#interaction-and-reading-position) own their controls. Native input/selection pauses follow immediately; clearing selection, layout or runtime cannot resume. [Send/Latest](flower-turn-launcher.md#immediate-send-feedback) can restore follow unless newer reading/navigation. Retain anchors before paint; autosize probes hold entry extent.

Prose retargets actual bottom without restart/overshoot (one line ~160 ms). Reuse one geometry frame; motion-only frames defer scans. Initial/navigation/resize/shrink immediate; explicit Latest 220 ms excluding temporary room. No polling/delivery delay/synthetic fold space. Reduce motion or cancel on hide/rebind/dispose.

## Thinking and motion

Canonical first/last receipt timing survives history/reconnect/restart/Fork; continuation reopens it. Tooltip distinguishes receipt/compute, <1 ms and Not recorded, no inferred totals. CSS petals fill clockwise and fade over 2.4 s; settled/canceled/disconnected static. Reversible disclosure 180 ms open/140 ms close; sequence owns 260 ms handoff.

Fresh titles reveal once over 168–360 ms, at most 32 width-adapted steps; full geometry, accessibility and actions immediate. Reserve placement room 220 ms without extension. Scroll interrupts, reduced motion skips; delivery never waits. Restore/history/reconnect/hidden/>450 ms mounts consume arrival statically. Track revision/live provenance and stable claim across promotion/remount/settlement; new tools in a final snapshot may qualify. Auto-fold waits for admitted title motion and reading protection; only prose presentation waits for sequence close. Keep title node/time across triggers. Urgent failure/approval immediate; hide/navigation/disposal clears clipping. No character timers or durable animation facts.

# Boundaries

Presentation creates no canonical lifecycle, reconstructed input or file/process/approval authority. Transport continues during interaction.

# Evidence

flowerScrollTail.ts and streamingStability browser/frame tests cover layout, retargeting, displacement, selection and cancellation. tool_activity_details.go owns source projection; flowerActivityTitleReveal.ts/activityTyping browser tests cover provenance, geometry, navigation/preferences and cleanup.
