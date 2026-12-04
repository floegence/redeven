---
type: UI Contract
title: Flower turn status and process disclosure
tags: [ui, flower, turns, disclosure, accessibility]
lifecycle: contract
reviewed_at: "2026-12-04"
---
# Summary

Floret owns exact TurnID/RunID, optional control kind, lifecycle/timing, intermediate/final IDs and complete-final boundary. Typed structure alone permits folding; prompts/summaries/time heuristics do not. Historical error details open only on demand in an accessible dialog without changing timeline geometry. Disclosure preserves canonical intermediate content and stable reading state as the active turn grows.

# Contract

## Facts and eligibility

[Published turn kinds](../ai/flower-upgrade-compatibility.md#turn-kind-consumer-contract) distinguish host-work completions. Read a completed turn in this order: opening user message, one disclosure for intermediate work, then every confirmed final reply. The disclosure contains subsequent user input, progress, tool groups and compactions. A direct question and answer with no intermediate work need no disclosure. Messages owned by the thread itself stay in journal order at the root. The elapsed time includes waiting and appears once. Its tooltip gives work and wait time with at most two nonzero units. [Tool sequences](flower-tool-sequences.md) and thinking retain their own disclosure controls.

After continuation the original outcome itself opens available historical details in the same quiet style as [active recovery](flower-failure-recovery.md#contract), without a second warning or stale retry. Open reads only the exact authorized execution without changing timeline geometry. Header carries availability only. Survives navigation/continuation/restart; Floret owns errors. A new running turn does not mean the failed turn completed.

## Ownership

On a fresh open, historical turns start collapsed. When the latest run stops, fails or is interrupted before delivering final text, open that turn and show its last readable progress. Floret's opening supplies the run's final-text status and last readable item key. Fetch bounded sibling pages by key even when the turn lies outside the initial root page. When progress consists solely of tools, show the direct-child titles. A returning client restores its reading anchor and manual choices. Publishing a final reply preserves the open turn and its visible answer. Each client owns disclosure, scroll and selection. The read receipt is global.

## Placement and motion

Opening or restoring a thread positions its reading anchor within the real content extent. Near the end, leave preceding content in view instead of adding empty scroll space below the last row. A manual disclosure can still retain the position of its trigger during layout changes.

Paged history uses the same disclosure geometry as the live timeline. A folded sequence shows the descriptions of its concurrently executing tools side by side on one line. Each heading comes from the process page. The historical count uses a subdued theme color. Opening the group reveals indented members and keeps the conclusion aligned. Check both narrow and wide layouts through expansion and collapse.

Publishing the first progress paragraph and its tools preserves the turn divider, the paragraph position and the gap to the tool row within one CSS pixel in every painted frame. Keep the displayed draft visible while its process page is in flight. Replacing a single search with concurrent fetch headings uses the same row spacing.

Each historical turn has one disclosure and one elapsed time. Its children retain journal order across tool sequences, individual stopped calls and compactions. A canceled turn shows the recorded reason for the corresponding run. When the source is missing, the label says so. Tool rows use the recorded label and description. A Goal review shows its recorded disposition in the collapsed row and reads the goal text and evidence on expansion.

Following Latest inside the current execution reads the newest page of its open process on publication. Match both the turn and the run. A paused reader keeps their page. Manual expansion of a historical process starts at its first page. Each client owns those choices. Presented, complete assistant prose advances the global read receipt.

Live reasoning uses the same turn inset as its published item. A trailing folded tool sequence shows its current thought in the heading. Opening the sequence reveals the thought with the individual calls. A single Stop click resolves the authorized execution scope and submits the frozen target. Changing selection or execution while resolving retires that click.

Place the published turn at its first member in journal order. Prepending pages preserves its identity, focus and disclosure. Floret owns supersession across runs. Goals belong to the turn and final text belongs to its run.

Use a single line for status, time and counts with tabular digits. A manual fold preserves the reader's anchor. Upward scrolling or a text selection pauses following. Returning to Latest restores the real tail and resumes following new content.

Fresh label fades 0.68→1 in 180 ms, later 0.88→1 in 160 ms. One readable JSX node/opacity animation through wrapper/button; fast completion joins it. No clipping/blank/overlap; controls/geometry immediate. Ticks never replay. History/reconnect/restoration/urgent/reduced motion immediate; hide/input settles.

## Elapsed time

Server samples anchor monotonic elapsed through waits/continuations and reanchor after sleep/reconnect; without sample status only. Terminal time wins. Cache bounded detail only. One existing 1 s clock for visible active headers, unsubscribed hidden/offscreen/disconnected/terminal. No projection/network/fold work on ticks; reconnect waits for confirmation.

## Outcome

Use 13 px/20 px labels and quiet color. A historical failure with readable details uses the outcome as its single disclosure control; standalone outcomes retain the decorative 16 px Floe glyph with first-line alignment. Localize accessibility; no duplicate outcome in diagnostics/recovery.

# Boundaries

Disclosure is local presentation state. Expanding a turn reads its direct children in pages. Expanding a tool group reads its members. Opening a tool reads that call's selected details. Pending controls keep their own action surface.

# Evidence

flower_current_projection_test.go verifies facts. FlowerSurface.turnProcess.browser.test.tsx covers pre-output/waits/reconnect/offscreen clock,320/390/1280px timing, real-tail/final visibility, folds/motion/growth/paging/focus/choices/continuations and header identity. Historical-copy checks retain one opening read, no idle traversal and complete explicit expansion. FlowerTurnHeader.tsx, flowerTurnClock.test.ts and FlowerTurnHeader.browser.test.tsx verify bounded geometry/subscriptions, the prior blank-text restart, one readable fast-completion node, cleanup and static history.
