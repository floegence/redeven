---
type: UI Contract
title: Redi progress and provisional edit presentation
tags: [flower, streaming, progress, tools]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Floret request facts drive output indicators; frozen tool schemas drive bounded provisional names/counts. Actual result names and counts replace previews on settlement. A failed patch shows only confirmed mutation diffs before its error, retaining the error status and stable disclosure row.

# Contract

## Output progress
### Model request

Measure start, first output, last semantic progress and estimated received tokens by logical request/attempt. Show waiting after 3s without first output, stalled after 15s without progress. Update tokens immediately; announce phase only. One timer per indicator wakes at next visible boundary, checks current request and retires on settlement/unmount. Never apply model clocks to tools, approvals or user input.

During streaming, show “Thinking” with Redi’s thinking motion only while the last live assistant block is reasoning for the active turn and run. Keep one indicator, token count and stall clock across changes to and from prose. [Settled records](flower-live-timeline.md) never tick or shimmer. Inspection is independent of live progress.

### Indicator geometry

Reserve stable track width: phase starts at fixed inset, token/clock ends at fixed inset, digits grow between. [Subagent detail](flower-subagent-detail.md#detail-window) owns footer track.

### Progress symbol

The decorative 16 px Redi keeps a fixed ledge and footprint. Waiting uses a tilted glance and an antenna twitch. Thinking, searching, writing and tool execution use distinct head, eye and paw movements. Follow the reported summary phase, gathering the paws during generation. Blend from the visible pose. Keep tool and search gestures through interruptions shorter than 240 ms during live work. Summary phases, retries and confirmation take priority. Never infer progress or success from animation timing.

Keep Floe text shimmer on the localized status across phase changes. Reveal three decorative dots in a fixed space until a metric appears. Omit dots for completion confirmation. Keep metrics steady and announce only the status. Pause motion during drag or resize. Use a static icon, text and dots for reduced motion and forced colors.

The portrait uses short antennae and five poses. Greet on setup, peek on a new chat and listen while editing. Derive the live pose from the admitted run. Use a terminal for tool work, sync, compaction and confirmation, a side peek for search and retry, and a distinct request for input or approval. Reserve a smile for observed success. Do not replay completion on history open, after a gap in live coverage or when switching threads. Unknown delivery never implies success.

Keep one portrait per surface. On a phase change, blend from the visible frame, including unfinished gestures. The eyes respond in 110 ms. During live work, a new phase must last 100 ms before replacing the current body loop. The head, paws and antennae settle over 200–250 ms. Input, approval, confirmation and outcomes take priority. Never delay status text or announcements. Pause during drag or resize and show the target directly for still, reduced motion and forced colors.

### Edit arguments
The frozen tool definition supplies one optional argument preview parser per call. Their input budget is 1 MiB per call, with bounded JSON depth and field counts.

[Confirmed file Activity](#confirmed-file-activity) remains the durable outcome.

## Edit preparation

Parse actual args under frozen schema, independent of field order. Until complete filename, show only model progress. Provisional row is inert; show basename(s), first target plus remaining count. For patches use complete operation or Git unified headers, never hunks. Replace in place with canonical Activity. Show only confirmed changes: failed validation has no edit; partial Move may be a destination write, not rename. Only confirmed targets have file actions.

## Confirmed file activity
[Task files](../ai/flower-task-files.md) add explicit verified delivery results and a
shared Files panel. The structured result links to the confirmed user destination;
intermediates remain in a separate expandable working-file section.

Published Floret v7.30.0 owns the product-neutral file Activity payload. A read carries bounded content and line metadata.

[Preview recovery](file-preview-window-actions.md#window-actions) keeps unavailable targets actionable without changing historical content.

# Boundaries

Floret owns request accounting, ephemeral snapshots and durable results. [Live timeline](flower-live-timeline.md) publishes Activity. Candidate names/counts cannot authorize paths, prove workspace state or survive as a separate mutation record. Never open a current file or reconstruct a diff to render history.

# Evidence

- `redeven:internal/flower_ui/src/icons/RediIcon.tsx`
- `redeven:internal/flower_ui/src/icons/redi-progress.css`
- `redeven:internal/flower_ui/src/icons/rediScene.ts`
- `redeven:internal/flower_ui/src/styles/flower.css`

- No-edit validation and confirmed destination diffs remain readable with one error notice at desktop English/light and narrow Chinese/dark sizes.
