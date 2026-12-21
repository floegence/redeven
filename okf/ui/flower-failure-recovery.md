---
type: UI Contract
title: Redi failure recovery
tags: [ai, flower, recovery, interaction]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Floret owns outcomes, checkpoints and migration. It corrects malformed arguments within the turn before presenting questions or Activity. Freeze uncertain requests. Require durable idempotency for explicit retry. Refresh readiness timeouts and escalate deterministic migration failures.

# Contract

On typed exhaustion localize Retry/Configure and explain nonexecution. Keep confirmed results. Hide validation internals.

End failed main/child replies with one outcome per published thread/turn/run. Process row owns status, authorized actions and Details. One dialog loads live/history evidence on demand, preserving position, focus return and read-only reload. Offer provider configuration on service or generic request failures. Typed transients in successful streams remain service errors. Inspect uncertainty without replay.

Freeze uncertain side draft/request until explicit identical retry or typed rejection allows editing. Reuse main inline feedback. [Fork coordination](../ai/flower-thread-fork-coordination.md#fork) owns replay identity. Preserve [historical outcomes](flower-turn-process-disclosure.md#outcome) across continuation.

Authorized read/execution retries use typed status, one warm curved arrow, busy space and full touch targets. Check follow and paragraph position through admission, publication and first output. Show canonical attempts/deadlines. Distinguish Stop confirmation from observation health.

Before detail acceptance float one rejection/Retry outside automatic repair. [Notices](flower-live-timeline.md#retention-and-recovery) deduplicate without reflow. Embedded hosts omit global navigation. Fence departure, retaining Shell drafts.

Full child reports bypass previews within provider budget. Retry reuses confirmations without dispatch. [Compatibility](../ai/flower-upgrade-compatibility.md) owns migration evidence. UI pins no schema.

## Live reading recovery

Float pending/failed reads in one stack per transcript including private, SubAgent and embedded. Combine history failures. Retry only mounted failures, retaining accepted ranges, focus and scroll. Drop actions on recovery, collapse, selection or source change. Separate outcomes and delivery. [Publication](flower-streaming-stability.md#incremental-owners)

Release slots before visible retries at 200/600/1200/2500/5000/10000 ms. Surface denial/incompatibility. Coalesce per scope/revision independently of siblings/workspace. Preserve content, drafts, DOM, disclosure and anchor.

One workspace owner reconnects after transport loss, 408/429/5xx, unscoped failure or sync invalidation. Reject malformed unscoped turn deltas. Keep view until reobserved. Log code/field/reason once on reconnect. Honor 429 `Retry-After` ≤60s. Count Desktop 15s SSE heartbeats. Restart visible streams after 60s silence. Pause hidden timers. Reset grace on visibility/focus.

Slow handshake allows authorized HTTP pages and one independent selected-window read. Fence on navigation, disposal, terminal denial or Ready. Restore reconnect interest. Admission beats late errors. Keep unknown commands for explicit recovery.

Rebind failed shared facts internally. Refresh authorized summaries/receipts on existing observers without repeating Ready/baseline. Retain reading queues and isolate child observers. Bound transient backoff. Fail closed on denial.

Floret rebuilds canonical records independently of Flowersec/workspace health. Retire only affected root/child interests and payloads. Reauthorize reads. Signal `history_invalidated` on installed revisions, `503 flower_history_rebuilding` on pending reads. Allow one concurrent cold `reading_tail` with `committed_only` and no observer/revision/draft/live watermark. Favor live reads and reject late tails.

On side invalidation reread that child on its observer, advancing revision per attempt. Reject stale frames. Preserve draft. Never repeat start/send.

Invalidate workspace observer only on authorized current-revision `409 flower_history_observer_unavailable`. One loader sequences revisions, cancellation and retries. Warm selections allow one bounded snapshot on reconnect or 400/404/405 stream rejection unless denied, locked or incompatible. Retain content on failure. Retry rereads detail. Resync restores observation without replay. Clear errors on validated convergence even unchanged. Only admitted root observation clears snapshot-only status, regardless of navigation, Ready or children.

Prompt ID confirms input without `current`. Restore via observation or authorized read, never resubmit.

# Boundaries

Floret validates checkpoints and results. No journal patches, prose-based retries, uncertain replay or queued starts after failure. Separate SSH and remote runtime operations.

# Evidence

- `redeven:internal/codeapp/appserver/server_flower_history_test.go` - HTTP observer loss and selection.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.liveRecovery.browser.test.tsx` - Both handoff orders, retention, retry and terminal gates.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.pagedInputResponse.browser.test.tsx` - Viewless acceptance.
- `redeven:desktop/scripts/check-flower-summary-isolation.mjs` - Peer isolation and observer replacement.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.providerRecovery.browser.test.tsx` - Exhaustion.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSideConversations.passages.browser.test.tsx` - Frozen retry.
- `redeven:internal/flower_ui/src/FlowerSurface.tsx`
- `redeven:internal/flower_ui/src/liveTransport.test.ts` - Reconnect.
- `redeven:internal/flower_ui/src/FlowerSideConversations.tsx` - Admission.
