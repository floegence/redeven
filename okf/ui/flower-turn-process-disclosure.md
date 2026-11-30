---
type: UI Contract
title: Flower turn status and process disclosure
tags: [ui, flower, turns, disclosure, accessibility]
lifecycle: contract
reviewed_at: "2026-11-29"
---
# Summary

Floret owns exact TurnID/RunID, optional control kind, lifecycle/timing, intermediate/final IDs and complete-final boundary. Typed structure alone permits folding; prompts/summaries/time heuristics do not. Historical error details open only on demand in an accessible dialog without changing timeline geometry. Disclosure preserves canonical intermediate content and stable reading state as the active turn grows.

# Contract

## Facts and eligibility

[Published turn kinds](../ai/flower-upgrade-compatibility.md#turn-kind-consumer-contract) distinguish host-work completions; retain answer, identity and timing through reads. Unknown prose stays visible. Total elapsed includes waiting; terminal tooltip gives work/wait with at most two nonzero units. Thinking-only work has its own toggle. Historical process starts folded, including turns with interleaved user responses. Paging and viewport visibility are not disclosure choices. The request and final output stay visible. Count only complete membership/events/boundaries; [sequences](flower-tool-sequences.md) fold independently.

After continuation the original outcome itself opens available historical details in the same quiet style as [active recovery](flower-failure-recovery.md#contract), without a second warning or stale retry. Open reads only the exact authorized execution without changing timeline geometry. Header carries availability only. Survives navigation/continuation/restart; Floret owns errors. A new running turn does not mean the failed turn completed.

## Ownership

Admission displays noninteractive preparing/running/retrying/finalizing/waiting header before output. Announce status, not ticks. Exact terminal end/outcome enables toggle and one automatic process/intermediate fold, including failure/cancel/interruption; preserve final/trailing output. Focus/selection/gesture/details/open thinking/away-tail inspection permanently protects automatic fold. Capture unaffected anchor. Explicit choices persist through paging/reconnect/regrouping; only disclosure/navigation reopens. Retain inert folded content/offsets. Hosts share rendering, not scroll owners.

## Placement and motion

Paged history uses the same disclosure geometry as the live timeline. Opening a turn rotates its chevron from right to down once. A closed tool sequence shows one heading row; opening it indents its members without indenting the conclusion. Check both narrow and wide layouts through expansion and collapse.

Each historical turn has one disclosure and one elapsed time. Its children retain journal order across tool sequences, individual stopped calls and compactions. A canceled turn shows the recorded reason for the corresponding run. When the source is missing, the label says so. Tool rows use the recorded label and description. A Goal review shows its recorded disposition in the collapsed row and reads the goal text and evidence on expansion.

Following Latest inside the current execution reads the newest page of its open process on publication. Match both the turn and the run. A paused reader keeps their page. Manual expansion of a historical process starts at its first page. Each client owns those choices. Presented, complete assistant prose advances the global read receipt.

Place after loaded request or before first response regardless of membership; prepend moves the same header with focus/choice. Engine owns cross-run supersession; Goals are turn-owned, finals run-owned. Preserve confirmed prefix and replace overlapping classification without history reads. Order by canonical Path, not timestamps.

Fixed one-line status/time/details with tabular digits. Followed 260 ms folds keep finals mounted and align real bottom before paint, no stale/synthetic offset; paused/manual folds preserve anchor/temporary room outside Latest distance. User input cancels follow. Outer fold adopts interrupted nested geometry/opacity and owns prose release; reversal preserves preferences.

Fresh label fades 0.68→1 in 180 ms, later 0.88→1 in 160 ms. One readable JSX node/opacity animation through wrapper/button; fast completion joins it. No clipping/blank/overlap; controls/geometry immediate. Ticks never replay. History/reconnect/restoration/urgent/reduced motion immediate; hide/input settles.

## Elapsed time

Server samples anchor monotonic elapsed through waits/continuations and reanchor after sleep/reconnect; without sample status only. Terminal time wins. Cache bounded detail only. One existing 1 s clock for visible active headers, unsubscribed hidden/offscreen/disconnected/terminal. No projection/network/fold work on ticks; reconnect waits for confirmation.

## Outcome

Use 13 px/20 px labels and quiet color. A historical failure with readable details uses the outcome as its single disclosure control; standalone outcomes retain the decorative 16 px Floe glyph with first-line alignment. Localize accessibility; no duplicate outcome in diagnostics/recovery.

# Boundaries

Disclosure is ephemeral. User/final rows keep order/mounts; settled answers retain ownership across runs and reopen fully. Summaries/events cannot hide pending controls.

# Evidence

flower_current_projection_test.go verifies facts. FlowerSurface.turnProcess.browser.test.tsx covers pre-output/waits/reconnect/offscreen clock,320/390/1280px timing, real-tail/final visibility, folds/motion/growth/paging/focus/choices/continuations and header identity. Historical-copy checks retain one opening read, no idle traversal and complete explicit expansion. FlowerTurnHeader.tsx, flowerTurnClock.test.ts and FlowerTurnHeader.browser.test.tsx verify bounded geometry/subscriptions, the prior blank-text restart, one readable fast-completion node, cleanup and static history.
