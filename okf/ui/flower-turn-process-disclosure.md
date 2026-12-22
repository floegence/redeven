---
type: UI Contract
title: Redi turn status and process disclosure
tags: [ui, flower, turns, disclosure, accessibility]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Floret supplies TurnID/RunID, optional control kind, lifecycle, timing, intermediate/final IDs and final completeness. Fold only from that structure. Preserve intermediate content and reading position as work grows. Inspect historical errors on demand in an accessible dialog outside timeline geometry.

# Contract

## Facts and eligibility

At first journal member show opening text, one optional disclosure for intervening input, progress, groups and compactions, then confirmed finals in root order. Turns own goals, runs finals and Floret supersession. [Turn kinds](../ai/flower-upgrade-compatibility.md#turn-kind-consumer-contract) · [Tool groups](flower-tool-sequences.md)

Keep authorized folded status and [recovery](flower-failure-recovery.md#contract) button through restart/continuation. Floret retains failures. Later runs settle independently.

## Ownership

Collapse fresh history except latest stopped/failed/interrupted run lacking final text. Open at last readable Floret key via bounded siblings. Show tool-only child titles. Restore bookmarks/choices on return. Preserve open work and visible answer through publication. [Read state](flower-read-state.md)

## Placement and motion

Anchor within real extent, retaining preceding rows near end and trigger focus on prepend. Share paged/live geometry. Align concurrent process headings side by side with quiet historical counts, indented children and aligned conclusions at every width. Preserve order through stops/compactions.

Hide empty automatic processes. When all siblings are known and only same-turn/run provisional prose remains, show it directly without header, fold or gap. Reserve tail actions without claiming finality. Disclose work, unknown edges, pending actions and errors. Honor choices including close reversal. Use quiet 13 px label and small chevron without rule. Target ≥32 px desktop, ≥44 px coarse.

Share live/published viewport. Auto-fold activity-only rows inert, fading the last heading before clipping. Start at the smaller of the displayed height and the remaining work extent, excluding the transferred answer and its actions. Shrink row/gap even mid-entry (≤1/30 s per frame). [Follow](flower-follow.md) keeps existing answer text still (≤1 CSS px drift), or moving up with unfinished growth, never bouncing down. Publication never restarts or reads members. Reverse on reopen. Settle reduced motion immediately.

Keep question and answer stationary through direct completion and delayed publication without trailing follow space. In mixed work limit per-frame publication drift of header, paragraph and tool gap to 1 CSS px. Preserve gaps from search to parallel fetch and preview to expanded first row. Show recorded labels, descriptions, cancellation reason and missing sources. Show Goal disposition before loading text/evidence on expansion.

Latest follows current turn/run only. Upward scroll or selection pauses. History opens at page one. [Thinking](flower-live-timeline.md) occupies space only beside visible tools, never creating a process alone. Stop freezes one authorized execution and retires on target change.

Key single-line status/time/counts by meaning. Use tabular digits and [reveal](flower-activity-interaction.md#thinking-and-motion) from first changed digit/status character. Tick in place. Keep one readable label through wrapper/button changes and fast completion. Settle urgent states/direct input immediately.

Update controls immediately. Hold geometry until first sample. Expand from current edge to measured height over 180–360 ms. Reverse in place. Animate late page handoff once. Preserve deadline during streaming and bound missed-frame compensation.

Transcript alone corrects scroll. Hold the manual trigger within 1 CSS px where possible. Clamp to shrinking range each frame on viewport contact even if interrupted. Never extend the end to animate a fold. Preserve prepend anchor and [follow intent](flower-streaming-stability.md#shared-conversation-presentation).

## Elapsed time

Count waits once. Split work/wait tooltip into ≤2 nonzero units. Anchor monotonic elapsed to server samples through waits/continuations. Reanchor on wake/reconnect. Show status alone before confirmation. Terminal time wins. Share one 1 s clock and bounded cache across visible active headers. Ticks never project, fetch or fold. Unsubscribe hidden, offscreen, disconnected and terminal owners.

## Outcome

Show one localized accessible outcome with quiet 13 px/20 px labels. Wrap status, recovery and detail together when narrow. Without diagnostics show standalone outcome and 16 px decorative Floe glyph aligned to first line.

# Boundaries

Keep disclosure/selection local. Process, group and tool fetch own descendants. Preserve pending action surfaces.

# Evidence

`FlowerSurface.readingSequence.browser.test.tsx` covers playback, dropped frames, early completion, reversal and delayed publication. Tool scroll tests exercise mid/end folds, interruption and later output across main, private and SubAgent.

`flower_current_projection_test.go` verifies facts. `FlowerSurface.turnProcess.browser.test.tsx` covers clock, 320/390/1280px timing, tail/final visibility, folds, growth, paging, focus, choices, continuations and header identity. Historical copies require one opening read, zero idle traversal and complete expansion. `FlowerTurnHeader.tsx`, `flowerTurnClock.test.ts` and `FlowerTurnHeader.browser.test.tsx` cover geometry, subscriptions, restart, one readable node, cleanup and static history.
