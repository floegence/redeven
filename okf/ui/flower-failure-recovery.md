---
type: UI Contract
title: Flower failure recovery
tags: [ai, flower, recovery, interaction]
lifecycle: contract
reviewed_at: "2026-12-09"
---
# Summary

Floret owns outcomes/checkpoints/migration. Transport uncertainty must not create a new request; an explicit retry is safe only for the same frozen command when its contract provides durable idempotency. Readiness timeout offers refresh; deterministic migration failure remains administrative. Malformed model arguments use Floret's existing bounded correction before a question or Activity can appear.

# Contract

Correct within the running turn. On typed exhaustion, localized Retry/Configure explains that rejected calls did not execute. Retain confirmed results; keep internal validation out of the transcript.

Show one outcome at the end of each failed main or child reply. Match recovery by published thread, turn and run. Place permitted actions and a details button beside the status text. One dialog reads current or historical evidence on demand, keeps the reading position and restores focus on close. Offer read-only reload if the read fails. For service and generic request failures, put provider configuration in details. Classify typed transient failures in successful HTTP streams as service errors. Inspect uncertain effects without replay.

For first-send side-conversation admission, keep the exact frozen draft and request identity after an unknown receipt. Offer an explicit retry of that same durably idempotent command; never synthesize a replacement request. Use the shared inline failure and retry presentation used by the main conversation. A typed definitive rejection may unlock editing according to the admission contract. [Fork coordination](../ai/flower-thread-fork-coordination.md#fork) owns request identity and replay semantics. [Historical outcomes](flower-turn-process-disclosure.md#outcome) survive continuation.

Inline read and execution retries use status typography and one warm curved arrow. Keep its slot when busy and retain the full touch target. Each action requires authority.

Once the failed process is published, its row owns both current recovery actions and the retained outcome. During reply retry, following readers advance with new output and readers who scroll into history keep their paragraph at its screen position. The local history gate samples both through admission, page publication and first output.

Show only canonical stream attempts/deadlines. [Live delivery](flower-live-timeline.md#retention-and-recovery) owns local read failure, revision fences, one bounded window refresh and connection recovery. Reader failure cannot restart or terminate the workspace stream; a recoverable failure reported during an already scheduled reconnect must not cancel that retry. A 429 retry respects bounded `Retry-After`. Stop confirmation is a separate notice and never changes live-observation health.

Before accepted detail, float one error/Retry above the transcript. The shared [notice stack](flower-live-timeline.md#retention-and-recovery) keeps explanations and actions without shifting messages/composer or duplicating notices. Unconfirmed Stop stays separate. Loaded conversations retain live recovery; embedded views omit global navigation. Leaving a read fences completion and keeps Shell drafts without replay.

Full child reports bypass preview limits, not provider budget. Canonical Retry reuses confirmed complete reports without dispatch. [Compatibility](../ai/flower-upgrade-compatibility.md) owns migration evidence; UI pins no schema.

# Boundaries

Floret validates retry checkpoints and confirmed tool results. The host never patches journal records, infers recovery from error prose, replays uncertain effects or starts queued work after failure. SSH access and remote runtime operations remain separate from conversation recovery.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.providerRecovery.browser.test.tsx`: shared recovery controls and typed argument-correction exhaustion.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSideConversations.passages.browser.test.tsx`: first-send admission and frozen-request recovery.
- `redeven:internal/flower_ui/src/FlowerSurface.tsx` - Source.
- `redeven:internal/flower_ui/src/liveTransport.test.ts` - Retry-owner regression during reconnect backoff.
- `redeven:internal/flower_ui/src/FlowerSideConversations.tsx` - Side-admission presentation and retry.
