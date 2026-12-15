---
type: UI Contract
title: Flower failure recovery
tags: [ai, flower, recovery, interaction]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floret owns outcomes/checkpoints/migration. Transport uncertainty must not create a new request; an explicit retry is safe only for the same frozen command when its contract provides durable idempotency. Readiness timeout offers refresh; deterministic migration failure remains administrative. Malformed model arguments use Floret's existing bounded correction before a question or Activity can appear.

# Contract

Correct within the running turn. On typed exhaustion, localized Retry/Configure explains that rejected calls did not execute. Retain confirmed results; keep internal validation out of the transcript.

Show one outcome at the end of each failed main or child reply. Match recovery by published thread, turn and run. Place permitted actions and a details button beside the status text. One dialog reads current or historical evidence on demand, keeps the reading position and restores focus on close. Offer read-only reload if the read fails. For service and generic request failures, put provider configuration in details. Classify typed transient failures in successful HTTP streams as service errors. Inspect uncertain effects without replay.

For first-send side-conversation admission, keep the exact frozen draft and request identity after an unknown receipt. Offer an explicit retry of that same durably idempotent command; never synthesize a replacement request. Use the shared inline failure and retry presentation used by the main conversation. A typed definitive rejection may unlock editing according to the admission contract. [Fork coordination](../ai/flower-thread-fork-coordination.md#fork) owns request identity and replay semantics. [Historical outcomes](flower-turn-process-disclosure.md#outcome) survive continuation.

Inline read and execution retries use status typography and one warm curved arrow. Keep its slot when busy and retain the full touch target. Each action requires authority.

Once the failed process is published, its row owns both current recovery actions and the retained outcome. During reply retry, following readers advance with new output and readers who scroll into history keep their paragraph at its screen position. The local history gate samples both through admission, page publication and first output.

Show only canonical stream attempts/deadlines. Stop confirmation is a separate notice and never changes live-observation health.

Before accepted detail, float one error/Retry for a rejected read, not during automatic repair. The shared [notice stack](flower-live-timeline.md#retention-and-recovery) keeps explanations and actions without shifting messages/composer or duplicating notices. Embedded views omit global navigation. Leaving a read fences completion and keeps Shell drafts without replay.

Full child reports bypass preview limits, not provider budget. Canonical Retry reuses confirmed complete reports without dispatch. [Compatibility](../ai/flower-upgrade-compatibility.md) owns migration evidence; UI pins no schema.

## Live reading recovery

Read while visible demand persists. On failure release slots and back off 200/600/1200/2500/5000/10000 ms. Keep authorization and incompatibility explicit. Scoped repair fences revisions and coalesces retries for the lifetime of interest; a local read failure cannot cancel or terminate a workspace retry. Preserve content, drafts, DOM, disclosure and anchor while siblings continue. One workspace owner reconnects on transport loss, 408/429/5xx, unscoped failure or sync invalidation. Respect a valid 429 `Retry-After` within a 60-second bound. Desktop SSE uses the 15-second comment heartbeat as byte activity and restarts a visible stream after 60 seconds without bytes; pause the watchdog while hidden and restart its grace period on visibility or focus return. Fresh clients may admit authorized HTTP pages and one independent selected-window read during a slow handshake. Navigation, disposal, terminal denial or new Ready fences old reads. Reinstall live interest on the new connection. Canonical admission settles late errors. Retain unknown commands for explicit recovery.

A reading can fail while Flowersec and workspace facts remain healthy. Floret rebuilds the affected projection from canonical records. Redeven retires only that root or child interest, discards its queued payloads and rechecks authorization on every read. An installed revision gets `history_invalidated`; a pending read gets `503 flower_history_rebuilding`. Retry the visible read, not the command. Keep the accepted transcript and draft. A cold reader may concurrently request one `reading_tail` with `committed_only`. It has no observer, revision, draft or live watermark. The live read neither waits for it nor accepts its late result.

An authorized history request with a lost observer returns `409 flower_history_observer_unavailable`. Only that conflict on the current reading revision invalidates the workspace observer. One detail loader owns both observed reads and independent snapshots, including cancellation, shared retries and revision ordering. A warm selection reads one bounded snapshot during reconnect or after a stream endpoint rejects the request (400/404/405). Preserve the requested window and retained content on failure. Detail Retry repeats the read; workspace Resync restores observation. Neither replays a command. A validated, converged read clears a detail failure even if the content did not change. Each retained conversation carries its own snapshot-only status until its root observation is admitted. Switching conversations, a Ready handshake or a child observation cannot clear it. A denied, locked or incompatible stream cannot authorize an independent read.

An accepted input response confirms consumption by prompt ID. Its bounded `current` is optional: failure to read the presentation after admission must not turn acceptance into a rejected or unknown command. Recover through observation or an authorized read, never by submitting the answer again.

# Boundaries

Floret validates retry checkpoints and confirmed tool results. The host never patches journal records, infers recovery from error prose, replays uncertain effects or starts queued work after failure. SSH access and remote runtime operations remain separate from conversation recovery.

# Evidence

- `server_flower_history_test.go` verifies typed observer loss and independent canonical selection over HTTP. `FlowerSurface.liveRecovery.browser.test.tsx` covers snapshot-first and Ready-first handoff, retained content and explicit retry, terminal access/version gates and no turn replay.
- `FlowerSurface.pagedInputResponse.browser.test.tsx` verifies accepted answers without a view. `check-flower-summary-isolation.mjs` checks a malformed peer, two failed reads, visible streaming on the original connection and editable drafts after observer replacement with no replay.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.providerRecovery.browser.test.tsx`: shared recovery controls and typed argument-correction exhaustion.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSideConversations.passages.browser.test.tsx`: first-send admission and frozen-request recovery.
- `redeven:internal/flower_ui/src/FlowerSurface.tsx` - Source.
- `redeven:internal/flower_ui/src/liveTransport.test.ts` - Retry-owner regression during reconnect backoff.
- `redeven:internal/flower_ui/src/FlowerSideConversations.tsx` - Side-admission presentation and retry.
