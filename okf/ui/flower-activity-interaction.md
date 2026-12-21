---
type: UI Contract
title: Redi activity disclosure interaction
tags: [ai, flower, activity, interaction, accessibility]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Desktop and Env share one transcript viewport for canonical Floret facts. Bind thread/run/turn/item identity. Sequences group tools. Keep authorized details exact and accessible. Canceled gestures do nothing. Disposal releases gestures without losing inspectable content.

# Contract

## Content and identity

Align prose/Activity/progress/Goal to composer. Full-row Details retains intent/result. Match chevron to `aria-expanded`. Read exact UTF-8/whitespace on demand in 16 KiB chunks/128 KiB windows with yields. Cancel on hide/close/navigation.

Reserve space until first result or confirmed empty. Key inspection by thread, execution, occurrence, renderer, parent and generation. Read visible committed details once per revision/connection. Replace accepted structure and values atomically. Bind deferred rows/windows to that source. Preserve unchanged DOM, selection, focus and inner scroll. Abort superseded reads, reject late results and retain data through transient retries. Discard on owner change, lost authority or invalid identity.

Use [measured disclosure motion](flower-turn-process-disclosure.md#placement-and-motion) for async details too. Clip terminal commands and output under one anchor, preserving selection. Settle reduced motion and direct manipulation naturally. Give focus one outline.

Pair Thread Query/Read with localized intent. Respect [query privacy and limits](../ai/flower-thread-queries.md). Show actual results/errors even for bare URLs. Preserve batch order, types, ranges and confirmed outcomes. Never invent ranges, code controls or authority. Keep exact names/paths/errors reachable on touch or truncation. Preserve model content and continuation.

Bounded redacted Floret edits survive restart/Fork. Both headings show published filename, first known hunk line and totals (green plus, red minus). Preview available counts during runs. Run command Details show supplied description and command. Distinguish redaction, invalid UTF-8 and truncation. Observe inline size only. Keep Computer failure/blank/unavailable types and frame/wait/index/read IDs. `completed_reads` describes scope without retry or ongoing rights.

## Saved output and interruptions

Cards and Details share public payloads. Navigate confirmed targets only. On failure show saved diagnostics/partial text. Zero lines requires confirmed emptiness. Retry only transient detail failures. Never reconstruct from current files. Expand local text offline. Details may request authorized metadata. More reads one canonical 8,000-byte page per thread/turn/run/call. Preserve hunk numbers and decoded code across diff grids. Mark known omissions only. Reauthorize contiguous next/back. Retain pages on transient failure, clear stale/unauthorized ones. Completeness implies neither outcome nor replay.

Keep `TARGET_OBSERVATION_UNAVAILABLE` diagnosis/actions outside failure counts. Treat confirmed time/operation exhaustion neutrally, permission/unknown effects as attention and others as failures. Keep diagnostics keyboard-accessible. Never classify prose.

## Viewport/input

[Sequences](flower-tool-sequences.md#geometry-and-input), [child tasks](flower-subagent-detail.md#task-presentation) and [edits](flower-message-editing.md#interaction-and-reading-position) own controls. Tool, thinking and native Goal disclosures hold their trigger through the click. Keep focus, inner offsets and the expanded detail when new output resumes [live follow](flower-follow.md). Actual upward transcript travel or selection protects the reading position until a deliberate return to the bottom or [Send/Latest](flower-turn-launcher.md#immediate-send-feedback). Anchor before paint. Autosize holds extent.

Main, child and side prose/tools share growth motion. Retarget continuously in position and velocity. Critical damping settles 25 px in ~210 ms. Cap bursts at 0.96 px/ms. Above 624 px allow proportional catch-up, damping as backlog shrinks. Settle 2,000 px within one second without jumps. Cap isolated missed frames at prior interval, sustained slow cadence at 32 ms/step. Share one geometry frame, deferring scans during motion alone. Position, navigate, resize and shrink immediately. Latest takes 220 ms excluding temporary room. Respect reduced motion. Cancel on hide, rebind or disposal.

## Thinking and motion

First/last canonical receipt timing survives history, reconnect, restart and Fork. Redi glances during live thinking, settling on completion, cancellation or disconnect. Explain timing on hover and accessibly.

Collapse [thinking records](flower-live-timeline.md). Replace committed previews with byte counts in window/reading projections. Keep static labels for unreadable or history-only shared sources. Click, Enter or Space opens a separate [plain-text panel](../../internal/flower_ui/src/FlowerThinkingRecord.tsx) with shared disclosure and reduced motion, preserving tool inspection.

Restore the mounted record’s inner offset after loading. Release text after close. Reverse unfinished closes in place, rechecking access without resetting scroll. Discard offset on source, version, thread or connection change.

Use only private provider presentation text. Never substitute embedded text, signatures, state or previews. [Reauthorize](../../internal/ai/flower_history.go) each Floret chunk, pin published parent/generation/revision, verify identity, field and UTF-8 extent and order distinct sources. Cancel on close or owner change. Reject stale results. Retry locally. Exclude details from copies and transcript caches.

Turn, tool and [sequence headings](flower-tool-sequences.md#geometry-and-input) reserve accessible text and hit area immediately. Sharpen left to right, then fade in chevron. Preserve shared grapheme prefixes and resume at visible edge. Skip ticks, history, reconnect, manual disclosure and reduced motion.

Fresh activity enters within 360 ms, reserving room over 220 ms. Claim once through promotion and settlement. Hidden, restored or late mounts beyond 450 ms consume statically. Auto-fold respects title motion and reading protection. Only prose waits for sequence close. Show failures, approvals and actions immediately. Release on hide, navigation and disposal.

# Boundaries

Presentation adds no canonical lifecycle, reconstructed input or file/process/approval authority. Transport stays live.

# Evidence

[Reading sequence tests](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx) cover frame geometry, identity and reads. [Publication qualification](../../scripts/check_flower_reply_publication.mjs) checks real file detail through HTTP/SSE prose and completion with an isolated provider.

flowerScrollTail.ts and streamingStability tests cover frames, retargeting, selection and cancellation. tool_activity_details.go projects sources. flowerActivityTitleReveal.ts/activityTyping tests cover provenance, geometry, preferences, navigation and cleanup.
