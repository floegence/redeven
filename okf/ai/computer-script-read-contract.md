---
type: Execution Contract
title: Computer script read and validation boundaries
tags: [ai, computer-use, scripts, validation]
lifecycle: contract
reviewed_at: "2026-11-05"
---
# Summary

Return promised read shapes or explicit failure. Preflight invalidation seals as not_dispatched before preparation/input without completed_actions. [Scripts](computer-use-scripts.md) governs namespace and failure. Verify privacy, grants and identity through publication.

# Contract

## Validation and identity

Validate operation, arity, types and options including empty/0/null before guest/image/download/focus/input. Extras return SCRIPT_ARGUMENT_ERROR with method/arity. Exclude secrets and page errors. Accept documented keys/modifiers except physical Equal. computer_wait defaults to 0 without settling. Legacy waitFor keeps state. Wait-only skips revision/focus. Mixed events bind initial revision across waits and release owned transitions on replacement. Delay alone stays valid. Malformed observations seal.

Keep source on semantic failure. Fence page/image revision through publication. Refs bind target, ancestors and main. Sample text/URL/title/frame/document/ref together. Fence routes only. Empty child URL requires exact isolated `document.URL` and unchanged lifecycle/origin/privacy. Never inherit or admit blank. Bad URLs retain connection. Stale inventory cannot revive frames. Retire failed images without ledger. Check privacy at entry and publication. Navigation checks destination/control. Timers check control alone. Preserve takeover and confirmed input.

## Conditions and navigation

One deadline spans preparation through cleanup/publication. Sample privacy without repeated URL/title. Return requested_state/timeout/elapsed/samples. Timeout is data. requireState throws and seals even caught, keeping prefix and closed method/state/time/index without text. Resample only typed document/candidate changes with exact frame/scope/event/protocol evidence under same latch/deadline. Revalidate original unique query/scope even for absence. Stop on invalid, ambiguous, stale, unknown, denied or canceled. Ordinary reads/input never retry candidate faults.

navigate/back/reload accept commit|domcontentloaded|load and 0..30000 ms (default load/20000). Return ACK/stage/wait reached|timeout and timing. Start root/loader deadline before dispatch including pre-ACK, same-document and download. Known timeout permits explicit same-namespace read. Unknown/network ACK, target loss, denial or cancellation stops. Never infer network idle or replay.

## Evaluation and delivery

One evaluator rejects exceptions/invalid shapes and preserves valid false/0/empty/null/void. Confirm same-document install. Explicit reads may reprepare without replay. Validate consumed DOMSnapshot fields, accept protocol-empty and omit missing offsets. Report phase/method/exception|invalid_result, typed transport code or internal_error. Exclude stacks/page values. Privacy may remove prior output. Help uses observed roles/refs.

Failed optional postcheck retains ACK without content. Private input pauses. Permission/cancel/connection/target/cleanup faults or uncertainty stop. Recheck edits/images at publication. action_executed confirms input. preparation_executed requires rereading without claiming click/scroll. Unknown delivery/release/mutation cannot confirm. Preserve failed_checks and prefix. Missing refs yield reference_not_retained without inferred change.

Report hit point, ancestry, embedding and intersection without text. Resolve pseudo origin before ancestors/shadow. Require known root/OOPIF ancestry. Use text Range or native element geometry. Reject unsupported hits and overlays without alternatives. Separate connected/rendered/visible/opacity_zero/enabled/editable/receives. Offscreen text may be visible. Transparent targets need hits. Hover skips enabled, click requires it and fill requires editable.

## Bounded reads

query returns loaded authorized AX attributes/count/loss/document/cursor (≤200 items/48 KiB). Content changes invalidate cursors. Keep returned refs only. Preserve relative href, query and fragment with redaction. Reject retired linkSummary predispatch with precise_attribute_read.

rows covers one table/grid excluding nested tables. Retain roles/refs. Limit 200 rows/48 KiB, 200 cells/44 KiB per row and 2000 code points/cell. Flag loss, bind cursors to full cells and count loaded matches only. Incomplete rows cannot prove totals. attribute returns string|null, getAttribute returns {attribute,value,redacted?}. Require nonempty DOM names ≤2000 chars and source() for longer values. Native rejects browser-only calls predispatch.

scroll_progress identifies scope/measured_ref only. before/after/offset_changed cannot establish receiver or scroll_effect. Unknown is null. Wheel once within clipped transformed visible intersection/viewport after ancestry/overlay checks. Exclude offscreen centers and enabled checks. Separate preparation. read_options lists target method_inventory only. Root/limit/cursor preserve scope. Separate node/subtree and expose child refs/loss. Collections use snapshot/rows/query/count.

# Boundaries

[Source reads](computer-source-reads.md) owns chunks, cursors and refs. No unseen-data inference, automatic advisor/diff, new lifecycle, retarget or input replay.

# Evidence

Browser read-contract/script Node and Runtime tests and [provider qualification](computer-use-qualification.md).
