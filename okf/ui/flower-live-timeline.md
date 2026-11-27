---
type: UI Contract
title: Flower incremental live state
tags: [ui, flower, live, threads]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Floret owns canonical history/versions; Redeven authorizes one workspace stream into ThreadCache. UTF-8 growth changes only its item. Merge pages immediately,prune after completion,preserving creation/selection. [Startup](../architecture/flower-startup-presentation.md) accepts first page,confirmed empty or selected detail,never partial Ready.

# Contract

## Baseline and windows

Each workspace subscriber receives the first authorized active child status and subsequent lifecycle changes. The same rule applies to a root only while that subscriber has an established reading window for it: the window carries text and token progress; matching workspace status need not repeat it. Unobserved roots and pending root handoffs retain normal workspace delivery. Changed attention, attempts, cancellation and settlement remain observable. Reconnecting starts with a fresh baseline and fresh status delivery.

Body-free workspace/account/Computer facts await baseline; accepted reads bypass sidebar preparation. One worker coalesces up to 64 dirty parents. The [adapter](../ai/floret-redeven-adapter-and-projection.md) authorizes. Register before freezing ordered roots. Ready admits the transport; each page carries up to 25 shared summaries followed by the viewer's private read states. `baseline_complete` closes summary membership. `viewer_baseline_complete` marks the final private record, or the completing empty Ready/page when no records follow. Neither barrier delays sidebar paint. Broken observation invalidates rather than omitting pins. Cancel drains without Next. HTTP uses 25 rows/page and retains partial success. Desktop cancels history/item POSTs. Shared reads coalesce after baseline except command confirmation.

[Explicit sends](flower-turn-launcher.md#immediate-send-feedback) and Latest install bounded tail interest without reselection. Stale history cannot reinstall membership or confirm newer commands. Baseline/delta share the observer, connection epoch, root/child slot and reading revision. Other reads/receipts merge authorized metadata only, regardless of version. Keep old-interest updates until correlated HTTP/stream confirmation, then admit and drain only the new revision. Duplicate receipts reuse the document; compare equal-version coverage/membership, not bounds. Same-leaf handoff uses bounded observations, indexed owners and archived body/order/file targets.

Initial: up to 80 latest items, 1 KiB previews and Activity summaries under the byte cap. Anchored pages default to 50 items when no limit is requested. Pages: 150 items/512 KiB; POST: 64 KiB/150 IDs; locator: 8 KiB; exact membership: 448 KiB previews, excluding hydrated bodies. Viewer/current events prove no coverage. Charge greater of transmitted/window bytes. Refresh intervals without Latest; retain sealed bodies and visible/focused/selected islands; evict inactive documents whole. Prefetch gaps without scanning summaries.

[Selection](flower-thread-selection.md) owns continuous reading. One upward gesture may request older pages even at a stationary edge. Preserve the visible text or folded header before paint. A page may continue unspent wheel motion only if space returns within 160 ms of the last wheel input and the gesture has not ended. Otherwise keep the page but discard the motion. Reverse input, disclosure, navigation and Latest cancel it; reduced motion is immediate. Follow resumes only at the actual tail (1 px).

One observer installs navigation/collapsed rows. Exact same-turn/run proof skips intermediate prose only; active/unknown/trailing/approval/input/unsafe facts stop. Bound repeats by accepted IDs; scroll/expand reaches keyed gaps. [Sequence proofs](flower-tool-sequences.md#membership-and-counts) share HTTP/observer coverage without bodies or new observers. Disclosure retires demand; fresh input restarts it. Foreground pages may publish during baseline. Sealed-prefix reuse requires exact ID/kind/turn/run/both ordinals. Stale windows prove no ends. Receipts align to one preview page/displayed span. Activity/sequence preserve counts, unknowns, mutations, expanded files and authorized frozen fields.

## Bodies and transport

Only active facts for the same run retain progress. Terminal facts release composer before equal-version detail without another read. Keep accepted prose/media/anchors/follow through refresh. Stage sealed chunks behind preview/pending, then commit complete Markdown and restore anchors before paint. Disposed owners cannot correct viewport; horizontal table overflow does not own vertical reading. Defer clipped trailing text/empty margins only.

One observer admits within 160 px. Text/disclosure share two slots, prioritize live/interactive, visible, background, and age every eight admissions. Cancel offscreen/navigation without elapsed timeout. Reads bind item/turn/run/source, use up to 16 KiB at accepted UTF-8 offsets, coalesce/yield without polling/full-prefix reads, and detach parent cancellation on completion. Source/seal changes retire reads but retain content; same-source progress survives. `source_changed` frees slot and awaits authoritative ItemBody; `live:false` alone does not change source. Matching text/pending/locator publish atomically; overlap retains layout and accepted offset. Fail invalid identity/range/prefix/empty nonterminal explicitly. Retry reads, not execution.

Floret validates complete membership. Empty previews require exact source, optional run, matching UTF-8 prefix and safe unread extent; preserve `preview_bytes`, never proof of empty canonical content. Reject missing/duplicate/wrong-kind/execution/order atomically. Diagnostics retain only bounded structural IDs, epoch/scope/revision, versions/counts, mutation/failure references and observed/archive presence, never bodies, args, secrets, error prose or envelope. Repair affected interests only; archives cannot substitute missing observed items. Floret v7.116.0 budgets replacement before assigning membership, references, anchors, locators and deltas; consumption cannot evict members.

Schema 3 uses one decoder. Base64 chunks up to 32 KiB bind ID/index/count/total, scope/revision, contiguous version/offset. Immutable started frames, constant-storage coalescing and byte coverage preserve semantics. Limits: 16 pending batches, 32 MiB per subscriber and 32 MiB global refs. Separate summary/private/child mailboxes. Page pending controls 64 to user boundary, checking leaf/version; oversize individually, no full View/body. Broken sequence/authority invalidates.

## Retention and recovery

Preserve live/visible/focused/selected DOM, height and accessibility. Partition near 24 rows after prose without splitting groups. Dispose subscriptions with owners; replace only on thread identity change. Equal/empty updates keep membership; reproject matching tools. Thinking retains its block, presence tracks empty and empty coverage ignores leaf. [Streaming](flower-streaming-stability.md) owns reactive reuse; [Activity](flower-activity-interaction.md) owns inspection and prepaint placement, never inherited by Fork. Body readiness cannot change restoration provenance; reveal sealed Markdown at final geometry with no entrance. Suppress navigation motion until placed. Count once; current run/anchors guide compaction, paging restores decorations.

Inactive cache: 12 threads/32 MiB estimated; protect selected, retained, in-flight and summary owners. Count bytes only for eviction; baseline replacement/leaving retained documents invalidates estimates. No census for sole live document. Append log: 256 chunks/256 KiB, absolute cursors and exact-source catch-up. Active documents/selection uncapped. Delay catch-up notice 200 ms, not publication. [Composer](flower-turn-launcher.md) owns input.

Reads belong to visible demand, with no speculative intact-session deadline. Actual read failures retry at capped 200/600/1200/2500/5000/10000 ms; release slots during backoff. Auth/incompatible protocol stay explicit. Scoped repair fences revisions, coalesces and retries without lifetime ceiling. Keep content, draft, DOM, disclosure and anchor; healthy siblings continue. Transport loss, 408/429/5xx, unscoped application failure or sync invalidation reconnects through one workspace owner. Navigation/disposal cancels and fences. Never replay unknown commands; canonical admission trumps late errors.

After a recoverable disconnect, a fresh Desktop or browser can admit an authorized HTTP list page and independently read the selected bounded window without a live observer. Repeated handshakes do not restart that demand. Navigation, terminal access failure and a new Ready fence late reads. Independent history never installs live interest; reinstall the selected window on the new connection. Keep slow intact handshakes on the normal single-read path. Never replay commands.

An authorized unreadable summary carries `summary_unavailable` with `authority_corrupt` only for confirmed authority corruption, otherwise `summary_read_failed` for an individual summary read failure. Show read-only settings identity, zero timestamps and no invented runtime facts. Preserve cached canonical title/time/content. A healthy summary clears the marker. Cancellation and closed service are not per-thread failures. Accepted sends show localized “Received, syncing” until observed.

Floating recovery notices never shift content. Minimize retains center; shared controls/presence support inert hidden details, focus-preserving Escape/outside dismissal, 44 px targets and motion/color preferences. Coalesce busy recovery; empty explanation does not imply pause. Restore on current connection and authoritative selected detail only. Dismiss after 2.6 s unless focused/hovered/expanded. Cancellation owns Stopping; timed-out Stop restores Resync after read settlement. Initial exit may outlast readiness. See [decisions](flower-approval-surface.md), [read state](flower-read-state.md) and [turns](flower-turn-process-disclosure.md).

# Boundaries

Streams/queues/cache are ephemeral, never durable cursors/lifecycle. Preserve database kinds/migrations and complete accessible history; layout grants no authority or data omission.

# Evidence

Env App browser suites `plugins/PluginFlowerAdmission`, `FlowerSurface.continuousHistory`, `floatingNotices`, `syncStatus`, `boundedPreview` and `unavailableHistory` check early Send release, native reading and stable recovery/hydration. Finding earlier prose is not scroll acceptance. `internal/ai/flower_preview_contract_test.go` generates published v7.102.0 membership and locators; mapper tests cover atomic publication. Desktop `check-flower-startup.mjs` and `check-flower-navigation.mjs` verify one stream, no duplicate scan and cleanup.

[Cache membership](../../internal/flower_ui/src/flowerSyncDiagnostics.client.test.ts), [scoped repair and Goal](../../internal/envapp/ui_src/src/ui/FlowerSurface.historySyncRecovery.browser.test.tsx), [paced cancellation](../../internal/flower_ui/src/readingObservationRecovery.test.ts) and [transport recovery](../../internal/flower_ui/src/liveTransport.test.ts) cover ownership. A 66-member observation plus independent 50-item read accepts the next 66-member delta without repair/extra read.
