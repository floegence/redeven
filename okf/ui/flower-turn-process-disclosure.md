---
type: UI Contract
title: Redi turn status and process disclosure
tags: [ui, flower, turns, disclosure, accessibility]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Floret supplies TurnID/RunID, optional control kind, lifecycle, timing, intermediate/final IDs and final completeness. Fold only from that structure. Preserve intermediate content and reading position as work grows. Inspect historical errors on demand in an accessible dialog outside timeline geometry.

# Contract

## Facts and eligibility

At the first journal member show opening user text, one disclosure for intervening input, progress, groups and compactions if present, then all confirmed finals. Retain thread root order. Turns own goals, runs own finals and Floret owns supersession. [Published turn kinds](../ai/flower-upgrade-compatibility.md#turn-kind-consumer-contract) · [Tool groups](flower-tool-sequences.md)

Across restart/continuation keep the original folded status and [recovery dialog](flower-failure-recovery.md#contract) button for that authorized execution. Floret retains failures. Later runs settle independently.

## Ownership

Collapse history on fresh open except latest stopped/failed/interrupted run without final text. Open it at Floret’s last readable key, paging bounded siblings as needed. Tool-only work shows child titles. Restore bookmarks and choices on return. Final publication preserves open work and visible answer. [Read state](flower-read-state.md)

## Placement and motion

Anchor within real extent, keeping preceding rows near end and trigger focus through prepend. Paged/live groups share geometry. Lay concurrent headings from process page side by side with quiet historical counts, indented children and aligned conclusions at all widths. Preserve canonical order through stops and compactions.

Hide an empty automatic process. When all siblings are known and only provisional assistant prose from this turn and run remains, show the prose directly. Do not mount a header, animate a fold or add its gap. Keep the action space at the answer tail without claiming finality. Disclose real work, unknown page edges, pending actions and errors. Preserve explicit choices, including reversal during close. Use a quiet 13 px label and small chevron without rule. Target ≥32 px desktop, ≥44 px coarse.

Share one live/published viewport. Auto-fold activity-only rows inert, fading last heading before clipping. Shrink row and gap from displayed height even during entry, advancing ≤1/30 s per frame. Follow shrinking edge directly. Publication neither restarts nor reads members. Reverse on reopen. Settle reduced motion immediately. Skip folds for direct replies.

Keep question and answer fixed through direct completion and delayed publication, avoiding trailing space during follow. For mixed work hold header, paragraph and tool gap within 1 CSS px each painted publication frame. Preserve gaps across search→parallel fetch and preview→expanded first row. Show recorded run labels, descriptions, cancellation reason and missing sources. Show Goal disposition before loading text/evidence on expansion.

Latest follows current turn/run pages only. Upward scroll or selection pauses in place. Open history at page one. [Thinking records](flower-live-timeline.md) occupy space only beside visible tools. A direct answer creates no process for reasoning alone. Stop freezes one authorized execution and retires on target change.

Key single-line status, time and counts by meaning with tabular digits. Start [shared heading reveal](flower-activity-interaction.md#thinking-and-motion) at first changed digit/status character. Tick in place. Preserve one readable label through wrapper/button changes and fast completion. Settle urgent states and direct input immediately.

Update controls immediately. Hold start geometry until first sample, then expand from current edge to measured height over 180–360 ms. Reverse from current position. Animate late page handoff once. Streaming preserves deadline. Bound missed-frame compensation.

Transcript alone corrects scroll. Hold visible trigger within 1 CSS px where real extent permits. Clamp to shrinking range each frame at viewport contact, even on interruption. Never invent space. Preserve prepend anchor and [live follow intent](flower-streaming-stability.md#shared-conversation-presentation).

## Elapsed time

Show elapsed including waits once. Tooltip splits work/wait into at most two nonzero units. Server samples anchor monotonic elapsed through waits/continuations. Reanchor after sleep/reconnect. Without a confirmed sample show status only. Terminal time wins. One 1 s clock serves visible active headers, with bounded detail cache and no projection/network/fold work on ticks. Hidden, offscreen, disconnected and terminal owners unsubscribe.

## Outcome

Use quiet 13 px/20 px labels. Wrap status, recovery actions and details together at narrow widths. Without diagnostic evidence show a standalone outcome with its 16 px decorative Floe glyph aligned to the first line. Localize accessibility and display one outcome.

# Boundaries

Disclosure and selection are client-local. Process, group and tool each fetch their own children or details. Pending controls retain their action surface.

# Evidence

`FlowerSurface.readingSequence.browser.test.tsx` checks animation samples, playback, dropped frames, early completion, reversal and delayed publication. Tool disclosure scroll tests cover mid/end folds, interruption and later output in main, private and SubAgent views.

flower_current_projection_test.go verifies facts. FlowerSurface.turnProcess.browser.test.tsx covers pre-output/waits/reconnect/offscreen clock,320/390/1280px timing, real-tail/final visibility, folds/motion/growth/paging/focus/choices/continuations and header identity. Historical-copy checks retain one opening read, no idle traversal and complete explicit expansion. FlowerTurnHeader.tsx, flowerTurnClock.test.ts and FlowerTurnHeader.browser.test.tsx verify bounded geometry/subscriptions, the prior blank-text restart, one readable fast-completion node, cleanup and static history.
