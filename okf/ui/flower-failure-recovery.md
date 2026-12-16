---
type: UI Contract
title: Flower failure recovery
tags: [ai, flower, recovery, interaction]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floret owns outcomes, checkpoints and migration. Uncertain transport preserves the frozen request. Explicit retry requires durable idempotency. Refresh readiness timeouts and escalate deterministic migration failures. Floret corrects malformed arguments within the turn before presenting questions or Activity.

# Contract

On typed exhaustion, localized Retry/Configure explains that rejected calls never executed. Preserve confirmed results and omit internal validation.

End each failed main or child reply with one outcome keyed by published thread, turn and run. The published process row owns status, permitted actions and Details. Fetch current or historical evidence on demand in one dialog. Preserve position, restore focus and offer read-only reload on failure. Include provider configuration for service and generic request failures. Typed transient failures inside successful HTTP streams are service errors. Inspect uncertain effects without replay.

For unknown side-conversation admission, freeze the initial draft and request identity. Offer only explicit retry of the same idempotent command. A definitive typed rejection may unlock editing. Share main inline feedback. [Fork coordination](../ai/flower-thread-fork-coordination.md#fork) owns identity and replay. Preserve [historical outcomes](flower-turn-process-disclosure.md#outcome) across continuation.

Authorized read and execution retries use status type, one warm curved arrow, reserved busy space and full touch targets. During reply retry the local history gate checks latest following and existing paragraph position through admission, page publication and first output. Show canonical stream attempts/deadlines only. Separate stop confirmation from observation health.

Before accepted detail, float one error/Retry on rejection outside automatic repair. The [notice stack](flower-live-timeline.md#retention-and-recovery) deduplicates explanations and actions without moving messages or composer. Embedded views omit global navigation. Leaving fences completion and preserves Shell drafts.

Complete child reports bypass preview limits within provider budget. Canonical Retry reuses confirmed reports without dispatch. [Compatibility](../ai/flower-upgrade-compatibility.md) owns migration evidence. UI pins no schema.

## Live reading recovery

Retry visible reads after 200/600/1200/2500/5000/10000 ms, releasing slots first. Keep denial and incompatibility explicit. Coalesce scoped retries by revision while interested, independently of siblings and workspace retries. Preserve content, drafts, DOM, disclosure and anchor.

One workspace owner reconnects on transport loss, 408/429/5xx, unscoped failures or sync invalidation. On an invalid unscoped turn delta retain the accepted view. Log only code, field and reason once on reconnect, excluding IDs and payloads. Fresh observation may replace the rejected version. Honor 429 `Retry-After` up to 60s. Desktop counts SSE heartbeats (15s) as activity. Restart visible streams after 60s without bytes. Pause while hidden and reset grace on visibility or focus return.

Slow initial handshake permits authorized HTTP pages and one independent selected-window read. Fence stale reads on navigation, disposal, terminal denial or Ready. Reinstall live interest after reconnect. Canonical admission settles late errors. Keep unknown commands for explicit recovery.

Floret rebuilds a failed reading from canonical records independently of Flowersec/workspace health. Retire only affected root or child interest and queued payloads. Reauthorize every read. Installed revisions get `history_invalidated`, pending reads get `503 flower_history_rebuilding`. Cold readers may request one concurrent `reading_tail` with `committed_only` and no observer, revision, draft or live watermark. Never block live reading or accept late tails.

Only authorized `409 flower_history_observer_unavailable` on the current revision invalidates the workspace observer. One detail loader orders revisions and shares cancellation/retries across observed reads and snapshots. Warm selection may read one bounded snapshot during reconnect or stream rejection (400/404/405). Denied, locked or incompatible streams confer no such access. Preserve window and content on failure. Detail Retry rereads. Resync restores observation. Neither replays commands. Validated convergence clears failure even without content changes. Only root observation admission clears each retained conversation’s snapshot-only status, independent of navigation, Ready and child observation.

Prompt ID confirms accepted input even without optional `current`. Recover missing presentation by observation or authorized read without resubmitting.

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
