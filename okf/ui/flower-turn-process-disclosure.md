---
type: UI Contract
title: Flower turn status and process disclosure
tags: [ui, flower, turns, disclosure, accessibility]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floret owns exact TurnID/RunID, optional control kind, lifecycle/timing, intermediate/final IDs and complete-final boundary. Typed structure alone permits folding; prompts/summaries/time heuristics do not. Historical error details open only on demand in an accessible dialog without changing timeline geometry. Disclosure preserves canonical intermediate content and stable reading state as the active turn grows.

# Contract

## Facts and eligibility

Render a completed turn at its first journal member. Show its opening user message, one disclosure for subsequent user input, progress, tool groups and compactions, then every confirmed final reply. Direct question/answer needs no intermediate disclosure. Thread-owned messages retain root order. Goals belong to turns, final text to runs. Floret owns supersession. [Published turn kinds](../ai/flower-upgrade-compatibility.md#turn-kind-consumer-contract) · [Tool groups](flower-tool-sequences.md)

After continuation or restart the original folded outcome retains its details button beside the status. Use the [recovery dialog](flower-failure-recovery.md#contract) to read that exact authorized execution on demand. Floret retains the failure. Later runs settle their own turns.

## Ownership

Fresh opens collapse history. If the latest run stopped, failed or was interrupted before final text, open that turn at Floret's last readable key, paging bounded siblings even outside the opening page. Tool-only progress shows direct-child titles. Returning clients restore their bookmark and manual choices. Publishing a final reply preserves the open process and visible answer. [Read state](flower-read-state.md)

## Placement and motion

Position anchors within real content extent, retaining preceding rows near the end. Manual disclosure preserves trigger position and focus across layout/prepend. Paged and live groups share geometry. Concurrent tool headings come with the process page, arranged side by side, with muted historical counts, indented members and aligned conclusions on narrow and wide layouts. Preserve canonical child order across sequences, stopped calls and compactions.

An automatically opened process with no work to inspect takes no space during a direct reply. The composer conveys generation status. Real work, waiting actions, failures and manual disclosure choices remain visible. Use a quiet 13 px label and a small chevron without a horizontal rule. The target is at least 32 px high on desktop and 44 px for coarse pointers.

The live preview and published process share one disclosure viewport. When automatic activity-only work folds, make it inert, retain its last visible heading and fade it before clipping the text. Contract the row and gap together from the displayed height, even mid-entrance. Limit each running close step to 1/30 s of animation time after missed frames. Follow the actual shrinking edge without a second scroll animation. Publication must not restart the fold or fetch sequence members. Reopening reverses the motion; reduced motion settles immediately. A direct reply with no activity never starts a fold.

Keep the question and live answer in place as a direct reply becomes final, including while the final reading page is in flight. While following the tail, completion must not move the text down or leave a large blank area below it. For mixed work, keep the header edge, paragraph position and tool gap within 1 CSS px on every painted publication frame. Replacing one search with concurrent fetches preserves spacing. A folded turn's current activity preview and its expanded first activity row each keep the same group gap below the turn header. Show recorded tool labels/descriptions and cancellation reason for that run, identifying missing sources. Goal review shows recorded disposition before fetching goal text and evidence on expansion.

Latest follows new process pages only for the current turn/run. Paused readers retain their page. Manually opening historical work starts at the first page. Upward scroll or text selection pauses following. Omit [private reasoning](flower-live-timeline.md) before deciding whether a process has visible members. Publishing reasoning alone creates no heading, inset or gap. Stop resolves and submits one frozen authorized execution, retiring the click on target change.

Keep status, time and counts on one line with tabular digits. Key fields by meaning. Apply the [shared heading reveal](flower-activity-interaction.md#thinking-and-motion) from the first changed digit or status character, preserving the preceding fields. Clock ticks update in place. Keep one readable label through wrapper and button changes and fast completion. Urgent states and direct interaction settle immediately.

Manual inspection updates the control immediately. Expand from the displayed edge to the measured content over 180–360 ms. Hold the starting geometry before the first active animation sample. Reverse from the current presentation, not a cached endpoint. A late member page can change the target after opening; animate that handoff once. Ordinary streaming does not renew the deadline. Compensate for isolated missed frames with a bounded time allowance.

The transcript owns the only scroll correction. Hold a stationary visible trigger within 1 CSS px while real content permits. When the closing edge reaches the viewport, constrain the reading position to the shrinking scroll range on every frame. Never create trailing space to keep a collapsing trigger still. This also applies when input interrupts the animation. Preserve independent history prepend anchoring and [live follow intent](flower-streaming-stability.md#shared-conversation-presentation).

## Elapsed time

Show elapsed including waits once. Tooltip splits work/wait into at most two nonzero units. Server samples anchor monotonic elapsed through waits/continuations. Reanchor after sleep/reconnect. Without a confirmed sample show status only. Terminal time wins. One 1 s clock serves visible active headers, with bounded detail cache and no projection/network/fold work on ticks. Hidden, offscreen, disconnected and terminal owners unsubscribe.

## Outcome

Use quiet 13 px/20 px labels. Wrap status, recovery actions and details together at narrow widths. Without diagnostic evidence show a standalone outcome with its 16 px decorative Floe glyph aligned to the first line. Localize accessibility and display one outcome.

# Boundaries

Disclosure and selection are client-local. Process, group and tool each fetch their own children or details. Pending controls retain their action surface.

# Evidence

`FlowerSurface.readingSequence.browser.test.tsx` checks fixed animation samples, playback, missed frames, early completion, reopening and delayed publication. The tool disclosure scroll continuity suite checks mid-range and near-end contraction, interruption and subsequent output across the main, private and SubAgent readers.

flower_current_projection_test.go verifies facts. FlowerSurface.turnProcess.browser.test.tsx covers pre-output/waits/reconnect/offscreen clock,320/390/1280px timing, real-tail/final visibility, folds/motion/growth/paging/focus/choices/continuations and header identity. Historical-copy checks retain one opening read, no idle traversal and complete explicit expansion. FlowerTurnHeader.tsx, flowerTurnClock.test.ts and FlowerTurnHeader.browser.test.tsx verify bounded geometry/subscriptions, the prior blank-text restart, one readable fast-completion node, cleanup and static history.
