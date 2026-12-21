---
type: UI Contract
title: Redi progress and provisional edit presentation
tags: [flower, streaming, progress, tools]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Floret request facts drive indicators. Frozen schemas constrain provisional names and counts. Actual results replace previews on settlement. A failed patch shows only confirmed diffs before its error, retaining failure status and a stable disclosure row.

# Contract

## Output progress
### Model request

Track start, first output, last semantic progress and estimated tokens per logical model request/attempt. Show waiting at 3s without output and stalled at 15s without progress. Update tokens immediately. Schedule one timer at the next visible boundary, recheck identity and retire on settlement/unmount. Exclude tools, approvals and user input.

Animate “Thinking” only for a live reasoning block last in the active turn/run. Retain indicator, tokens and stall clock across prose transitions. [Settled records](flower-live-timeline.md) stay still and independently inspectable.

### Indicator geometry

Fix phase and token/clock insets. Digits grow inward. [Subagent detail](flower-subagent-detail.md#detail-window) owns footer geometry.

### Progress symbol

Keep decorative Redi on a fixed 16 px ledge. Tilt and twitch the antenna while waiting. Distinguish thinking, search, writing and tools by head, eye and paw motion. Gather paws during generation. Blend poses, retaining tool/search gestures across live gaps <240 ms. Summary phases, retries and confirmation override motion. Animation proves no progress or outcome.

Keep localized Floe shimmer across phases. Reserve three decorative dots until a metric appears, omitting them for confirmation. Keep metrics steady. Announce status only. Pause on drag/resize. Use static icon, text and dots for reduced motion or forced colors.

One short-antenna portrait per surface uses five poses. Greet at setup, peek on new chat, listen during edits. Follow the admitted run. Show a terminal for tools, sync, compaction and confirmation, side peek for search/retry and a distinct request for input/approval. Smile only on observed success. Never replay across history, live gaps or threads.

Blend from the visible frame. Eyes respond in 110 ms. Require 100 ms of live phase before switching body loops. Settle head, paws and antennae in 200–250 ms. Prioritize input, approval, confirmation and outcomes. Announce immediately. Pause on drag/resize. Show target directly for still, reduced motion or forced colors.

### Edit arguments
Each call allows one frozen-schema preview parser with 1 MiB input and bounded JSON depth/fields.

[Confirmed file Activity](#confirmed-file-activity) owns durable outcomes.

## Edit preparation

Parse actual arguments in any order. Until a complete filename, show only model progress. Use an inert basename row with first target and remaining count. Patches require complete operation or Git unified headers, never hunks. Replace with canonical Activity in place. Validation failure proves no edit. Partial Move may confirm only destination write. Act only on confirmed targets.

## Confirmed file activity
[Task files](../ai/flower-task-files.md) link verified deliveries to user destinations.
Keep intermediates expandable and separate in the shared Files panel.

Floret v7.30.0 owns file Activity, including bounded read content and line metadata.

[Preview recovery](file-preview-window-actions.md#window-actions) preserves history and actions for unavailable targets.

# Boundaries

Floret owns accounting, snapshots and results. [Live timeline](flower-live-timeline.md) publishes Activity. Candidate names/counts confer no authority, workspace proof or mutation record. Render history without opening current files or reconstructing diffs.

# Evidence

- `redeven:internal/flower_ui/src/icons/RediIcon.tsx`
- `redeven:internal/flower_ui/src/icons/redi-progress.css`
- `redeven:internal/flower_ui/src/icons/rediScene.ts`
- `redeven:internal/flower_ui/src/styles/flower.css`

- Desktop English/light and narrow Chinese/dark show one error alongside validation or confirmed destination diffs.
