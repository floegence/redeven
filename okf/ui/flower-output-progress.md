---
type: UI Contract
title: Flower progress and provisional edit presentation
tags: [flower, streaming, progress, tools]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Floret request facts drive output indicators; frozen tool schemas drive bounded provisional names/counts. Actual result names and counts replace previews on settlement. A failed patch shows only confirmed mutation diffs before its error, retaining the error status and stable disclosure row.

# Contract

## Output progress
### Model request

Measure start, first output, last semantic progress and estimated received tokens by logical request/attempt. Show waiting after 3s without first output, stalled after 15s without progress. Update tokens immediately; announce phase only. One timer per indicator wakes at next visible boundary, checks current request and retires on settlement/unmount. Never apply model clocks to tools, approvals or user input.

### Indicator geometry

Reserve stable track width: phase starts at fixed inset, token/clock ends at fixed inset, digits grow between. Reveal dots reserve space. [Subagent detail](flower-subagent-detail.md#detail-window) owns footer track.

### Progress symbol

Keep five-petal mark decorative beside localized status, without a second announcement or state.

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

- `redeven:internal/flower_ui/src/icons/FlowerIcon.tsx`
- `redeven:internal/flower_ui/src/styles/flower.css`

- No-edit validation and confirmed destination diffs remain readable with one error notice at desktop English/light and narrow Chinese/dark sizes.
