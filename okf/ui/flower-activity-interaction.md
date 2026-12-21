---
type: UI Contract
title: Redi activity disclosure interaction
tags: [ai, flower, activity, interaction, accessibility]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Desktop and Env display canonical Floret facts under one transcript viewport owner. Identity binds thread/run/turn/item; canceled gestures activate nothing and disposal releases gestures without losing inspectable content. Tool sequences own grouping, while selected details remain authorized, exact and accessible.

# Contract

## Content and identity

Align prose/Activity/progress/Goal with composer. Full-row Details retains intent/result; chevron follows `aria-expanded`. Read exact UTF-8/whitespace on demand, 16 KiB chunks/128 KiB windows with yields. Hide/close/navigation cancels demand.

Reserve space until the first result or confirmed emptiness. Key inspection by thread, execution, occurrence, renderer, parent and generation, not by timeline object. Read visible committed details once per revision and connection. Keep the accepted view until structure and values agree. Replace them together; each deferred row or text window follows its accepted source. Preserve unchanged DOM, selection, focus and inner scroll. Abort superseded reads and reject late results. Retry transient failures without clearing accepted data. Discard on owner change, lost authority or invalid published identity.

Use [measured disclosure motion](flower-turn-process-disclosure.md#placement-and-motion) even for async details. Terminal commands and local output change clipping height under the same anchor, preserving selection. Reduced motion and direct manipulation settle naturally. Give focused rows one visible outline.

Pair Thread Query/Read names with localized intent. Respect [query privacy and limits](../ai/flower-thread-queries.md). Show actual search results/errors even for URLs alone. Preserve ordered batch files, types, ranges and confirmed outcomes. Never invent ranges, code controls or authority. Keep exact names/paths/errors reachable on touch or truncation. Preserve model content and continuation.

Bounded redacted Floret edits survive restart/Fork. Both heading states lead with published filename and first known hunk line then call totals (green plus, red minus). Preview available input counts while running. Show Run command with supplied description and command in Details. Distinguish redaction, invalid UTF-8 and truncation. Observe inline size only. Preserve Computer failure/blank/unavailable types and frame/wait/index/read IDs. `completed_reads` describes scope only, granting neither retries nor continuing authority.

## Saved output and interruptions

Cards and Details share public file payloads. Navigate confirmed targets only. Show saved diagnostics/partial text on failure, zero lines only for confirmed empty. Retry transient detail failures only. Never reconstruct from current files. Expand local text offline. Details may request authorized metadata. More reads one canonical 8,000-byte page by thread/turn/run/call. Reuse preview diff grids, preserving hunk numbers and decoded code across pages. Mark known omissions only. Reauthorize contiguous next/back. Retain pages on transient failure, clear stale/unauthorized ones. Capture completeness implies neither outcome nor replay.

`TARGET_OBSERVATION_UNAVAILABLE` retains diagnosis/actions, not failure count. Report confirmed time/operation exhaustion neutrally, permission/unknown effects as attention, other errors as failures. Original diagnostics keyboard-accessible; never classify legacy prose.

## Viewport/input

One scroll owner. [Sequences](flower-tool-sequences.md#geometry-and-input), [child tasks](flower-subagent-detail.md#task-presentation) and [edits](flower-message-editing.md#interaction-and-reading-position) own controls. Tool, thinking and native Goal disclosure pause following at the trigger. Closing may resume the prior live follow only without intervening reading intent. Input/selection pauses follow; clearing selection, layout or runtime cannot resume. [Send/Latest](flower-turn-launcher.md#immediate-send-feedback) restores unless newer reading/navigation. Anchor before paint; autosize holds entry extent.

Main, child and side prose/tools share growth motion. Retarget without changing position or velocity. Critical damping settles 25 px in ~210 ms. Cap ordinary bursts at 0.96 px/ms. Above 624 px allow proportional catch-up, damping naturally as backlog shrinks. Settle 2,000 px within one second without jumping. Cap isolated missed frames at the prior interval and sustained slow cadence at 32 ms/step. Share one geometry frame, deferring scans during motion alone. Position initially, navigate, resize and shrink immediately. Latest takes 220 ms excluding temporary room. Respect reduced motion. Cancel on hide, rebind or disposal.

## Thinking and motion

First/last canonical receipt timing survives history, reconnect, restart and Fork. Redi glances during confirmed live thinking and settles on completion, cancellation or disconnect. Explain receipt timing on hover and in the accessible description.

Keep [thinking records](flower-live-timeline.md) collapsed. Window and reading projections replace committed thinking previews with a byte count. Without a readable source or in history-only shared workspaces, keep the static label. Click, Enter or Space opens a separate [plain-text panel](../../internal/flower_ui/src/FlowerThinkingRecord.tsx) without changing tool inspection. Use shared disclosure motion and respect reduced motion.

Keep the inner reading offset for the same mounted record. Restore it after loading and release the text when the close finishes. Reverse an unfinished close in place, rechecking access without resetting the reader's scroll. Changing source, version, thread or connection discards the offset.

Treat the provider's separate presentation text as a private detail. Never use embedded text, signatures, provider state or a preview as a substitute. [Reauthorize](../../internal/ai/flower_history.go) each Floret item text chunk, pin published parent, generation and revision, verify identity, field and UTF-8 extent, then show distinct sources in order. Cancel on close or owner change. Discard stale results and retry locally. Keep details out of message copies and transcript caches.

Turn, tool and [sequence headings](flower-tool-sequences.md#geometry-and-input) reserve accessible text and hit area immediately. Sharpen left to right, then fade in the chevron. Preserve common grapheme prefixes across edits and resume interrupted reveals at the visible edge. Skip on clock ticks, history, reconnect, manual disclosure or reduced motion.

Fresh activity entrances take at most 360 ms and reserve room over 220 ms. Keep one claim through promotion and settlement. Hidden, restored or late mounts beyond 450 ms consume the claim statically. Auto-fold waits for fresh title motion and reading protection. Only prose presentation waits for sequence close. Deliver failures, approvals and actions immediately. Release motion on hide, navigation and disposal.

# Boundaries

Presentation adds no canonical lifecycle, reconstructed input or file/process/approval authority. Transport stays live.

# Evidence

[Reading sequence tests](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx) check per-frame geometry, identity and read counts. [Publication qualification](../../scripts/check_flower_reply_publication.mjs) exercises a real file detail through streamed prose and completion over HTTP/SSE with an isolated provider.

flowerScrollTail.ts and streamingStability browser/frame tests cover layout, retargeting, displacement, selection and cancellation. tool_activity_details.go owns source projection; flowerActivityTitleReveal.ts/activityTyping browser tests cover provenance, geometry, navigation/preferences and cleanup.
