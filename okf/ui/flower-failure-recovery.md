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

On typed exhaustion localize Retry/Configure, explain nonexecution and preserve confirmed results. Hide internal validation.

End failed main/child replies with one outcome by published thread/turn/run. Process row owns status, permitted actions and Details. Load current/historical evidence on demand in one dialog with position retention, focus return and read-only reload. Offer provider configuration for service and generic request failures. Classify typed transients within successful HTTP streams as service errors. Inspect uncertain effects without replay.

Freeze uncertain side admission draft and request. Allow only explicit same-command retry until definitive typed rejection permits editing. Reuse main inline feedback. [Fork coordination](../ai/flower-thread-fork-coordination.md#fork) governs identity/replay. Preserve [historical outcomes](flower-turn-process-disclosure.md#outcome) through continuation.

Authorized read/execution retries use typed status, one warm curved arrow, busy space and full touch targets. Check tail follow and paragraph position through retry admission, publication and first output. Show canonical attempts/deadlines only. Separate stop confirmation from observation health.

Before accepted detail, float one rejection/Retry outside automatic repair. [Notices](flower-live-timeline.md#retention-and-recovery) deduplicate explanations/actions without reflow. Omit embedded global navigation. Fence completion on leave, preserving Shell drafts.

Full child reports bypass previews within provider budget. Retry reuses confirmations without dispatch. [Compatibility](../ai/flower-upgrade-compatibility.md) owns migration evidence. UI pins no schema.

## Live reading recovery

Use one floating notice stack per transcript, including private children, SubAgent windows and embedded hosts. Register pending and failed reads outside message flow. Combine simultaneous history failures. Retry only the failed, still-mounted reads, preserving accepted ranges, focus and scroll. Release obsolete actions on recovery, collapse, selection or source change. Keep turn outcomes and command delivery separate. [Publication](flower-streaming-stability.md#incremental-owners)

Release slots before visible read retries at 200/600/1200/2500/5000/10000 ms. Surface denial/incompatibility. Coalesce interested retries per scope/revision independently of siblings/workspace. Preserve content, drafts, DOM, disclosure and anchor.

One workspace owner reconnects on transport loss, 408/429/5xx, unscoped failures or sync invalidation. Reject malformed unscoped turn deltas, retaining accepted view until fresh observation. Log code, field and reason only once on reconnect. Respect 429 `Retry-After` up to 60s. Desktop counts 15s SSE heartbeats. Restart visible streams after 60s silence. Pause hidden timers, resetting grace on visibility/focus.

Slow handshake permits authorized HTTP pages and one independent selected-window read. Fence on navigation, disposal, terminal denial or Ready. Restore interest on reconnect. Admission overrides late errors. Retain unknown commands for explicit recovery.

Rebind a failed shared facts subscription internally. Refresh authorized summary pages and read receipts on existing observers without a second Ready or baseline boundary. Preserve reading queues and isolate side observers to their child. Retry transient refresh failures with bounded backoff. Fail closed on denied access.

Floret rebuilds from canonical records independently of Flowersec/workspace health, retiring only affected root/child interest and payloads. Reauthorize reads. Signal `history_invalidated` for installed revisions and `503 flower_history_rebuilding` for pending reads. Permit cold readers one concurrent `reading_tail` with `committed_only`, excluding observer, revision, draft and live watermark. Prioritize live reads and discard late tails.

On side conversation invalidation reread that child on the same observer. Advance the reading revision for each attempt, ignore superseded frames and preserve the draft. Never repeat the start or send command.

Invalidate workspace observer only on authorized current-revision `409 flower_history_observer_unavailable`. One loader orders revisions, cancellation and retries for observations/snapshots. Warm selections may take one bounded snapshot on reconnect or 400/404/405 stream rejection, excluding denied, locked or incompatible streams. Keep window/content on failure. Retry rereads detail. Resync restores observation. Neither replays. Clear failure on validated convergence even without changes. Only admitted root observation clears retained snapshot-only status, independently of navigation, Ready or children.

Prompt ID confirms input without `current`. Recover display via observation or authorized read without resubmitting.

# Boundaries

Floret validates checkpoints and confirmed results. Never patch journals, infer retry from prose, replay uncertainty or start queued work after failure. SSH and remote runtime operations remain separate.

# Evidence

- `redeven:internal/codeapp/appserver/server_flower_history_test.go` - HTTP observer loss and canonical selection.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.liveRecovery.browser.test.tsx` - Both handoff orders, retention, retry and terminal gates without replay.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.pagedInputResponse.browser.test.tsx` - Acceptance without a view.
- `redeven:desktop/scripts/check-flower-summary-isolation.mjs` - Malformed peer, two read failures and observer replacement preserving stream and drafts without replay.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.providerRecovery.browser.test.tsx` - Shared controls and typed exhaustion.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSideConversations.passages.browser.test.tsx` - First send and frozen recovery.
- `redeven:internal/flower_ui/src/FlowerSurface.tsx`
- `redeven:internal/flower_ui/src/liveTransport.test.ts` - Reconnect retry ownership.
- `redeven:internal/flower_ui/src/FlowerSideConversations.tsx` - Side admission and retry.
